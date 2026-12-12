/**
 * Run-record schema and validation.
 *
 * Evidence is recorded in two separate places: `confirmed` holds only values a
 * provider/bridge actually returned, and `unknown` lists what was not observed.
 * An offline plan therefore never claims a served model or transport. Scores,
 * costs and preferences are null until their own evidence exists.
 */
import { EXPERIMENT_ID } from './config.mjs';

export const RECORD_SCHEMA = 'voo.design-bench.experiment.run-record.v1';

const STATUSES = ['not-run', 'succeeded', 'failed'];
const EVIDENCE_STATUSES = ['unknown', 'confirmed', 'mismatch'];
const PREFERENCE_OUTCOMES = [null, 'tie', 'winner'];

const allowedTopLevel = new Set([
  'schema', 'kind', 'experimentId', 'runId', 'blindId', 'pairId', 'briefId',
  'arm', 'path', 'modelEvidence', 'transportEvidence', 'execution',
  'editability', 'preference', 'score', 'scoreEvidence', 'notes',
]);

const HIDDEN_REASONING_KEY = /^(reasoning|thoughts?|thinking|chainOfThought|chain_of_thought|cot|scratchpad|internalMonologue|hiddenReasoning)$/i;

export function assertNoHiddenReasoning(value, where = 'record') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoHiddenReasoning(item, `${where}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (HIDDEN_REASONING_KEY.test(key)) throw new Error(`${where}.${key}: hidden reasoning must not be logged`);
    assertNoHiddenReasoning(child, `${where}.${key}`);
  }
}

export function unknownEvidence(requested, detail = 'not observed in an offline plan') {
  return {
    requested,
    status: 'unknown',
    confirmed: null,
    unknown: ['served', 'source', 'receipt'],
    counts: false,
    detail,
  };
}

export function confirmedEvidence(requested, { served, source, receiptId = null, observedAt = null } = {}) {
  if (!served) throw new Error('confirmed evidence requires a served value');
  if (!source) throw new Error('confirmed evidence requires a source');
  const counts = served === requested;
  return {
    requested,
    status: counts ? 'confirmed' : 'mismatch',
    confirmed: { served, source, receiptId, observedAt },
    unknown: [],
    counts,
    detail: counts ? 'served value matches the request' : 'served value differs from the request',
  };
}

function emptyEditability() {
  return {
    applied: null,
    expectedChangeMet: null,
    unrelatedChanges: null,
    undoRestored: null,
    undoSteps: null,
  };
}

export function plannedRecord(run, kind = 'model-run') {
  const isPath = kind === 'path-run';
  return {
    schema: RECORD_SCHEMA,
    kind,
    experimentId: isPath ? run.experimentId : EXPERIMENT_ID,
    runId: run.runId,
    blindId: run.blindId,
    pairId: run.pairId,
    briefId: run.briefId,
    arm: isPath ? null : run.arm,
    path: isPath ? run.path : null,
    modelEvidence: unknownEvidence(run.model.requested, 'planned only; no inference was made'),
    transportEvidence: unknownEvidence(run.transport.requested, 'planned only; no transport was contacted'),
    execution: {
      status: 'not-run',
      startedAt: null,
      finishedAt: null,
      durationMs: null,
      attempts: null,
      firstPass: { completed: null, toolErrors: null, repairTurns: null },
      toolCalls: null,
      costUsd: null,
      costEvidence: null,
      failure: null,
    },
    editability: emptyEditability(),
    preference: { outcome: null, blindId: null, evidence: null, tieReason: null },
    score: null,
    scoreEvidence: null,
    notes: null,
  };
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateEvidence(name, evidence, expectedRequested, errors) {
  if (!evidence || typeof evidence !== 'object') {
    errors.push(`${name} missing`);
    return;
  }
  if (expectedRequested !== undefined && evidence.requested !== expectedRequested) {
    errors.push(`${name}.requested ${JSON.stringify(evidence.requested)} does not match ${JSON.stringify(expectedRequested)}`);
  }
  if (!EVIDENCE_STATUSES.includes(evidence.status)) {
    errors.push(`${name}.status must be one of ${EVIDENCE_STATUSES.join(', ')}`);
    return;
  }
  if (evidence.status === 'unknown') {
    if (evidence.confirmed !== null) errors.push(`${name}: unknown evidence must keep confirmed=null`);
    if (!Array.isArray(evidence.unknown) || evidence.unknown.length === 0) {
      errors.push(`${name}: unknown evidence must list the unknown fields`);
    }
    if (evidence.counts !== false) errors.push(`${name}: unknown evidence cannot count as a confirmed run`);
    return;
  }
  const confirmed = evidence.confirmed;
  if (!confirmed || typeof confirmed !== 'object') {
    errors.push(`${name}: ${evidence.status} evidence requires a confirmed object`);
    return;
  }
  if (!confirmed.served) errors.push(`${name}: confirmed evidence requires served`);
  if (!confirmed.source) errors.push(`${name}: confirmed evidence requires source`);
  const counts = confirmed.served === evidence.requested;
  if (evidence.counts !== counts) errors.push(`${name}.counts must equal served===requested`);
  if (evidence.status === 'confirmed' && !counts) errors.push(`${name}: confirmed status but served differs`);
  if (evidence.status === 'mismatch' && counts) errors.push(`${name}: mismatch status but served matches`);
  if (Array.isArray(evidence.unknown) && evidence.unknown.length) errors.push(`${name}: confirmed evidence must not keep unknown fields`);
}

function validateExecution(execution, errors) {
  if (!execution || typeof execution !== 'object') {
    errors.push('execution missing');
    return;
  }
  if (!STATUSES.includes(execution.status)) {
    errors.push(`execution.status must be one of ${STATUSES.join(', ')}`);
    return;
  }
  if (execution.status === 'not-run') {
    for (const key of ['startedAt', 'finishedAt', 'durationMs', 'attempts', 'toolCalls', 'costUsd', 'costEvidence', 'failure']) {
      if (execution[key] !== null) errors.push(`execution.${key} must be null for a not-run record`);
    }
    for (const key of ['completed', 'toolErrors', 'repairTurns']) {
      if (execution.firstPass?.[key] !== null) errors.push(`execution.firstPass.${key} must be null for a not-run record`);
    }
    return;
  }
  if (!isFiniteNumber(execution.durationMs) || execution.durationMs < 0) errors.push('execution.durationMs must be a non-negative number');
  if (!Number.isInteger(execution.attempts) || execution.attempts < 1) errors.push('execution.attempts must be an integer >= 1');
  if (execution.status === 'succeeded') {
    if (execution.failure !== null) errors.push('a succeeded record must not carry a failure');
    if (execution.firstPass?.completed !== true) errors.push('a succeeded record must have firstPass.completed=true');
  }
  if (execution.status === 'failed') {
    if (!execution.failure || typeof execution.failure !== 'object' || !execution.failure.stage || !execution.failure.message) {
      errors.push('a failed record must carry failure.stage and failure.message');
    }
  }
  if (execution.costUsd !== null) {
    if (!isFiniteNumber(execution.costUsd) || execution.costUsd < 0) errors.push('execution.costUsd must be a non-negative number or null');
    if (!execution.costEvidence || !execution.costEvidence.source || !execution.costEvidence.receiptId) {
      errors.push('execution.costUsd requires costEvidence.source and costEvidence.receiptId');
    }
  }
}

function validateEditability(editability, executionStatus, errors) {
  if (!editability || typeof editability !== 'object') {
    errors.push('editability missing');
    return;
  }
  if (executionStatus === 'not-run') {
    for (const [key, value] of Object.entries(editability)) {
      if (value !== null) errors.push(`editability.${key} must be null for a not-run record`);
    }
    return;
  }
  if (editability.applied === true) {
    if (typeof editability.expectedChangeMet !== 'boolean') errors.push('editability.expectedChangeMet must be recorded when applied');
    if (!Array.isArray(editability.unrelatedChanges)) errors.push('editability.unrelatedChanges must be an array when applied');
    if (!Number.isInteger(editability.undoSteps) || editability.undoSteps < 0) errors.push('editability.undoSteps must be an integer when applied');
    if (typeof editability.undoRestored !== 'boolean') errors.push('editability.undoRestored must be recorded when applied');
  }
}

function validatePreference(preference, errors) {
  if (!preference || typeof preference !== 'object') {
    errors.push('preference missing');
    return;
  }
  if (!PREFERENCE_OUTCOMES.includes(preference.outcome)) {
    errors.push('preference.outcome must be null, tie or winner');
    return;
  }
  if (preference.outcome === 'winner') {
    if (!preference.blindId) errors.push('a preference winner requires a blindId');
    if (!preference.evidence || !preference.evidence.source || !preference.evidence.evaluatorId) {
      errors.push('a preference winner requires evidence.source and evidence.evaluatorId');
    }
  }
  if (preference.outcome === 'tie' && !preference.tieReason) errors.push('a preference tie requires tieReason');
  if (preference.outcome === null && (preference.blindId !== null || preference.evidence !== null || preference.tieReason !== null)) {
    errors.push('an unrecorded preference must keep blindId, evidence and tieReason null');
  }
}

export function validateRecord(record, context = {}) {
  const errors = [];
  if (!record || typeof record !== 'object') return ['record must be an object'];
  try {
    assertNoHiddenReasoning(record);
  } catch (error) {
    errors.push(error.message);
  }
  if (record.schema !== RECORD_SCHEMA) errors.push(`schema must be ${RECORD_SCHEMA}`);
  for (const key of Object.keys(record)) {
    if (!allowedTopLevel.has(key)) errors.push(`unexpected top-level field: ${key}`);
  }
  const run = context.run;
  if (run) {
    if (record.runId !== run.runId) errors.push('runId does not match the planned run');
    if (record.blindId !== run.blindId) errors.push('blindId does not match the planned run');
    if (record.briefId !== run.briefId) errors.push('briefId does not match the planned run');
    if (record.pairId !== run.pairId) errors.push('pairId does not match the planned run');
    if (record.kind === 'path-run' && record.path !== run.path) errors.push('path does not match the planned run');
    if (record.kind === 'model-run' && record.arm !== run.arm) errors.push('arm does not match the planned run');
  }
  const requestedModel = run?.model?.requested;
  const requestedTransport = run?.transport?.requested;
  validateEvidence('modelEvidence', record.modelEvidence, requestedModel, errors);
  validateEvidence('transportEvidence', record.transportEvidence, requestedTransport, errors);
  validateExecution(record.execution, errors);
  validateEditability(record.editability, record.execution?.status, errors);
  validatePreference(record.preference, errors);

  if (record.execution?.status === 'succeeded') {
    if (!record.modelEvidence?.counts) errors.push('a succeeded run requires confirmed model evidence');
    if (!record.transportEvidence?.counts) errors.push('a succeeded run requires confirmed transport evidence');
  }

  if (record.score === null) {
    if (record.scoreEvidence !== null) errors.push('scoreEvidence requires a score');
  } else {
    if (!isFiniteNumber(record.score) || record.score < 0 || record.score > 5) errors.push('score must be a number in 0..5 or null');
    if (!record.scoreEvidence || !record.scoreEvidence.judgeId || !record.scoreEvidence.rubricVersion
      || !record.scoreEvidence.artifactSha256 || !record.scoreEvidence.source) {
      errors.push('a score requires scoreEvidence with judgeId, rubricVersion, artifactSha256 and source');
    }
  }
  return errors;
}

/** A summary never invents a mean from missing values. */
export function summarizeRecords(records) {
  const scores = records.map(record => record.score).filter(isFiniteNumber);
  const costs = records.map(record => record.execution?.costUsd).filter(isFiniteNumber);
  const durations = records.map(record => record.execution?.durationMs).filter(isFiniteNumber);
  const preferenceTies = records.filter(record => record.preference?.outcome === 'tie').length;
  const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  return {
    runs: records.length,
    availableScores: scores.length,
    meanScore: mean(scores),
    availableCosts: costs.length,
    meanCostUsd: mean(costs),
    availableDurations: durations.length,
    meanDurationMs: mean(durations),
    preferenceTies,
    unavailable: {
      scores: records.length - scores.length,
      costs: records.length - costs.length,
      durations: records.length - durations.length,
    },
  };
}
