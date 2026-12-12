/**
 * Checkpoint artifact contract for coordination with the fidelity worker.
 *
 * A checkpoint is one run stage plus hashed artifacts. Merging is idempotent
 * for identical checkpoints and refuses to overwrite a different artifact with
 * the same run/stage key. Nothing is merged from another workspace unless its
 * artifacts are hashed and its run id is known.
 */
import { canonicalJson, sha256 } from './canon.mjs';

export const CHECKPOINT_SCHEMA = 'voo.design-bench.experiment.checkpoint.v1';
export const CHECKPOINT_STAGES = Object.freeze(['plan', 'prompt', 'first-pass', 'second-edit', 'render', 'blinded-review']);
export const CHECKPOINT_STATUSES = Object.freeze(['pending', 'complete', 'failed', 'unavailable']);
export const CHECKPOINT_SOURCE_KINDS = Object.freeze([
  'fidelity-stage', 'pilot-replay', 'pilot-diagnosis', 'keyboard-control', 'manual',
]);

/** A pilot reply is never a benchmark success, even when it produced files. */
export function isPilotSource(source) {
  const kind = typeof source === 'string' ? source : source?.kind;
  return kind === 'pilot-replay' || kind === 'pilot-diagnosis' || kind === 'pilot';
}

const isViewport = value => value && typeof value === 'object'
  && Number.isInteger(value.w) && value.w > 0 && Number.isInteger(value.h) && value.h > 0;

const isHex64 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const safeRelativePath = value => typeof value === 'string' && value.length > 0
  && !value.startsWith('/') && !value.startsWith('\\') && !/^[a-zA-Z]:/.test(value)
  && !value.split(/[\\/]/).includes('..');

export function checkpointId({ runId, stage, artifacts = [] }) {
  return `cp-${sha256(canonicalJson({ runId, stage, artifacts: artifacts.map(item => item.sha256).sort() })).slice(0, 16)}`;
}

export function createCheckpoint({
  runId, stage, status = 'pending', artifacts = [], evidence = {}, producer = {},
  createdAt = null, notes = null, viewport = null, source = null, model = null, claimsSuccess = false,
}) {
  return {
    schema: CHECKPOINT_SCHEMA,
    checkpointId: checkpointId({ runId, stage, artifacts }),
    runId,
    stage,
    status,
    viewport,
    source,
    model,
    claimsSuccess,
    artifacts,
    evidence,
    producer,
    createdAt,
    notes,
  };
}

export function validateCheckpoint(checkpoint, context = {}) {
  const errors = [];
  if (!checkpoint || typeof checkpoint !== 'object') return ['checkpoint must be an object'];
  if (checkpoint.schema !== CHECKPOINT_SCHEMA) errors.push(`schema must be ${CHECKPOINT_SCHEMA}`);
  if (!checkpoint.runId) errors.push('runId missing');
  if (context.knownRunIds && !context.knownRunIds.has(checkpoint.runId)) errors.push(`unknown runId: ${checkpoint.runId}`);
  if (!CHECKPOINT_STAGES.includes(checkpoint.stage)) errors.push(`invalid stage: ${checkpoint.stage}`);
  if (!CHECKPOINT_STATUSES.includes(checkpoint.status)) errors.push(`invalid status: ${checkpoint.status}`);
  if (!Array.isArray(checkpoint.artifacts)) errors.push('artifacts must be an array');
  for (const [index, artifact] of (checkpoint.artifacts || []).entries()) {
    if (!artifact || typeof artifact !== 'object') { errors.push(`artifacts[${index}] must be an object`); continue; }
    if (!artifact.kind) errors.push(`artifacts[${index}].kind missing`);
    if (!safeRelativePath(artifact.path)) errors.push(`artifacts[${index}].path must be a safe relative path`);
    if (!isHex64(artifact.sha256)) errors.push(`artifacts[${index}].sha256 must be a 64-char lowercase hex hash`);
    if (!Number.isInteger(artifact.bytes) || artifact.bytes < 0) errors.push(`artifacts[${index}].bytes must be a non-negative integer`);
  }
  if (checkpoint.status === 'complete' && (!checkpoint.artifacts || checkpoint.artifacts.length === 0)) {
    errors.push('a complete checkpoint requires at least one hashed artifact');
  }
  if (checkpoint.status === 'unavailable' && !checkpoint.notes) errors.push('an unavailable checkpoint requires a reason in notes');
  if (checkpoint.status === 'failed' && !checkpoint.notes) errors.push('a failed checkpoint requires a reason in notes');
  if (checkpoint.viewport !== null && checkpoint.viewport !== undefined && !isViewport(checkpoint.viewport)) {
    errors.push('viewport must be { w, h } with positive integers');
  }
  if (checkpoint.source !== null && checkpoint.source !== undefined) {
    if (!checkpoint.source || typeof checkpoint.source !== 'object') errors.push('source must be an object');
    else {
      if (typeof checkpoint.source.kind !== 'string' || !checkpoint.source.kind) errors.push('source.kind missing');
      if (checkpoint.source.path !== undefined && !safeRelativePath(checkpoint.source.path)) {
        errors.push('source.path must be a safe relative path');
      }
    }
  }
  if (checkpoint.model !== null && checkpoint.model !== undefined) {
    if (!checkpoint.model || typeof checkpoint.model !== 'object') errors.push('model must be an object');
    else {
      for (const key of ['requested', 'served']) {
        const value = checkpoint.model[key];
        if (value !== null && value !== undefined && typeof value !== 'string') errors.push(`model.${key} must be a string or null`);
      }
      const confirmed = checkpoint.model.confirmed;
      if (confirmed !== null && confirmed !== undefined && typeof confirmed !== 'boolean') {
        errors.push('model.confirmed must be a boolean or null');
      }
    }
  }
  if (checkpoint.claimsSuccess !== undefined && typeof checkpoint.claimsSuccess !== 'boolean') {
    errors.push('claimsSuccess must be a boolean');
  }
  if (isPilotSource(checkpoint.source) && checkpoint.status === 'complete') {
    errors.push('a pilot checkpoint cannot be counted as success');
  }
  if (isPilotSource(checkpoint.source) && checkpoint.claimsSuccess === true) {
    errors.push('a pilot checkpoint cannot claim success');
  }
  if (checkpoint.checkpointId !== checkpointId(checkpoint)) errors.push('checkpointId does not match the checkpoint content');
  if (!checkpoint.evidence || typeof checkpoint.evidence !== 'object') errors.push('evidence must be an object');
  if (!checkpoint.producer || !checkpoint.producer.agent) errors.push('producer.agent missing');
  if (checkpoint.createdAt !== null && typeof checkpoint.createdAt !== 'string') errors.push('createdAt must be a string or null');
  return errors;
}

const keyOf = checkpoint => `${checkpoint.runId}:${checkpoint.stage}`;

export function mergeCheckpoints(bundles, context = {}) {
  const merged = new Map();
  const duplicates = [];
  const conflicts = [];
  const rejected = [];
  for (const checkpoint of bundles.flat()) {
    const errors = validateCheckpoint(checkpoint, context);
    if (errors.length) {
      rejected.push({ checkpointId: checkpoint?.checkpointId ?? null, errors });
      continue;
    }
    const key = keyOf(checkpoint);
    if (!merged.has(key)) {
      merged.set(key, checkpoint);
      continue;
    }
    const existing = merged.get(key);
    if (canonicalJson(existing) === canonicalJson(checkpoint)) {
      duplicates.push({ key, checkpointId: checkpoint.checkpointId });
      continue;
    }
    conflicts.push({
      key,
      kept: existing.checkpointId,
      rejected: checkpoint.checkpointId,
      reason: 'same run and stage with different artifacts or evidence',
    });
  }
  return {
    checkpoints: [...merged.values()].sort((left, right) => keyOf(left).localeCompare(keyOf(right))),
    duplicates,
    conflicts,
    rejected,
  };
}
