/**
 * Classification of an existing pilot scores.json.
 *
 * A bridge timeout with a partial reply is failed delivery. It is never a
 * quality score and never confirms the served model or transport: the reported
 * model label stays a label, and a lint number stays a diagnostic.
 */
import { assertNoHiddenReasoning } from './evidence.mjs';

export const PILOT_SCHEMA = 'voo.design-bench.experiment.pilot-evidence.v1';

const firstLine = value => (typeof value === 'string' ? value.split('\n')[0].trim() : null);

export function classifyPilotScores(scores, { source = null } = {}) {
  if (!scores || typeof scores !== 'object') throw new Error('pilot scores must be an object');
  if (!Array.isArray(scores.tasks) || scores.tasks.length === 0) throw new Error('pilot scores need at least one task');
  const task = scores.tasks[0];
  const errorText = typeof task.error === 'string' ? task.error : '';
  const timedOut = /timeout|timed out/i.test(errorText) || task.partial === true;
  const failure = timedOut
    ? { stage: 'delivery', kind: 'timeout', message: firstLine(errorText) || 'partial reply without completion' }
    : null;
  const requested = task.requiredModel || task.model || scores.model || null;
  const reported = scores.servedModel ?? task.model ?? null;
  return {
    schema: PILOT_SCHEMA,
    source,
    label: scores.label ?? null,
    taskId: task.id ?? null,
    delivery: {
      status: timedOut ? 'failed' : 'unknown',
      failure,
      partial: task.partial === true,
      reportedFailedFlag: task.failed === true,
    },
    model: {
      requested,
      reported,
      confirmed: null,
      status: 'unknown',
      counts: false,
      reason: task.countsReason || 'served model not confirmed; a reported label is not a confirmation',
    },
    transport: {
      status: 'unknown',
      confirmed: null,
      counts: false,
      reason: 'transport was not observed',
    },
    durationMs: Number.isFinite(task.durationMs) ? task.durationMs : null,
    cost: {
      usd: null,
      status: 'unavailable',
      reason: 'scores.json contains no cost receipt',
    },
    artifacts: [
      task.document ? { kind: 'document', path: task.document, complete: false, hashed: false } : null,
      task.screenshot ? { kind: 'screenshot', path: task.screenshot, complete: false, hashed: false } : null,
    ].filter(Boolean),
    quality: {
      score: null,
      reason: timedOut ? 'timeout is a failed delivery, not a quality score' : 'no quality evidence was produced',
      diagnostics: {
        lintScore: task.lint?.score ?? null,
        usedAsQualityScore: false,
      },
    },
    notes: null,
  };
}

export function validatePilotEvidence(record) {
  const errors = [];
  if (!record || typeof record !== 'object') return ['pilot record must be an object'];
  try {
    assertNoHiddenReasoning(record, 'pilot');
  } catch (error) {
    errors.push(error.message);
  }
  if (record.schema !== PILOT_SCHEMA) errors.push(`schema must be ${PILOT_SCHEMA}`);
  if (!record.source) errors.push('source is required');
  if (!record.taskId) errors.push('taskId is required');
  if (!['failed', 'unknown'].includes(record.delivery?.status)) {
    errors.push('pilot delivery status must be failed or unknown; a scores.json cannot prove success');
  }
  if (record.delivery?.status === 'failed') {
    if (!record.delivery.failure?.stage || !record.delivery.failure?.message) {
      errors.push('a failed delivery requires failure.stage and failure.message');
    }
  }
  if (record.delivery?.failure?.kind === 'timeout' && record.quality?.score !== null) {
    errors.push('a timeout must not carry a quality score');
  }
  if (record.quality?.score !== null) {
    errors.push('pilot classification must not assign a quality score');
  }
  if (record.model?.confirmed !== null || record.model?.counts !== false) {
    errors.push('pilot evidence must not confirm model success');
  }
  if (record.transport?.confirmed !== null || record.transport?.counts !== false) {
    errors.push('pilot evidence must not confirm transport success');
  }
  if (record.cost?.usd !== null) {
    errors.push('pilot cost must stay null without a cost receipt');
  }
  if (!record.cost?.status || !record.cost?.reason) {
    errors.push('pilot cost must record its unavailable status and reason');
  }
  for (const artifact of record.artifacts || []) {
    if (artifact.complete !== false) errors.push('partial pilot artifacts must not be marked complete');
    if (artifact.hashed !== false) errors.push('unhashed pilot artifacts must record hashed=false');
  }
  return errors;
}
