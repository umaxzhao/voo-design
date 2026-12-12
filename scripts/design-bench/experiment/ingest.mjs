/**
 * Offline checkpoint ingestion.
 *
 * A checkpoint is only accepted when its declared viewport, source, status and
 * model match the expectation, and every artifact hash and byte count matches
 * a real file under the artifact root. Missing evidence and pilot replies never
 * become a success.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { isPilotSource, validateCheckpoint } from './checkpoint.mjs';

export const INGEST_SCHEMA = 'voo.design-bench.experiment.checkpoint-ingest.v1';
export const INGEST_REQUEST_SCHEMA = 'voo.design-bench.experiment.checkpoint-ingest-request.v1';

export function sha256Bytes(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function formatViewport(viewport) {
  return viewport ? `${viewport.w}x${viewport.h}` : 'missing';
}

export function verifyArtifact(artifact, artifactRoot = '.') {
  const root = resolve(artifactRoot);
  const target = resolve(root, artifact.path);
  const rel = relative(root, target);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    return { ...artifact, verified: false, errors: ['artifact path escapes the artifact root'] };
  }
  if (!existsSync(target)) {
    return { ...artifact, verified: false, errors: ['artifact file is missing'] };
  }
  const data = readFileSync(target);
  const actualSha256 = sha256Bytes(data);
  const actualBytes = data.length;
  const errors = [];
  if (actualSha256 !== artifact.sha256) errors.push(`sha256 mismatch: expected ${artifact.sha256}, got ${actualSha256}`);
  if (actualBytes !== artifact.bytes) errors.push(`byte count mismatch: expected ${artifact.bytes}, got ${actualBytes}`);
  return {
    kind: artifact.kind,
    path: artifact.path,
    expectedSha256: artifact.sha256,
    actualSha256,
    expectedBytes: artifact.bytes,
    actualBytes,
    verified: errors.length === 0,
    errors,
  };
}

export function ingestCheckpoint(checkpoint, {
  artifactRoot = '.',
  expectedViewport = null,
  expectedSourceKind = null,
  expectedStatus = null,
  expectedModel = null,
  diagnosticOnly = false,
  knownRunIds = null,
} = {}) {
  const errors = validateCheckpoint(checkpoint, { knownRunIds });

  if (expectedViewport) {
    if (!checkpoint.viewport) errors.push(`viewport missing: expected ${formatViewport(expectedViewport)}`);
    else if (checkpoint.viewport.w !== expectedViewport.w || checkpoint.viewport.h !== expectedViewport.h) {
      errors.push(`viewport mismatch: ${formatViewport(checkpoint.viewport)} != expected ${formatViewport(expectedViewport)}`);
    }
  }

  if (expectedSourceKind) {
    const actual = checkpoint.source?.kind ?? null;
    if (!actual) errors.push(`source missing: expected ${expectedSourceKind}`);
    else if (actual !== expectedSourceKind) errors.push(`source mismatch: ${actual} != expected ${expectedSourceKind}`);
  }

  if (expectedStatus && checkpoint.status !== expectedStatus) {
    errors.push(`status mismatch: ${checkpoint.status} != expected ${expectedStatus}`);
  }

  if (expectedModel) {
    const requested = checkpoint.model?.requested ?? null;
    const served = checkpoint.model?.served ?? null;
    if (requested !== expectedModel) errors.push(`model.requested mismatch: ${requested} != expected ${expectedModel}`);
    if (served !== expectedModel) errors.push(`model unconfirmed: served ${served} != expected ${expectedModel}`);
  }

  const pilot = isPilotSource(checkpoint.source);
  if (pilot && checkpoint.status === 'complete') errors.push('a pilot checkpoint cannot be counted as success');
  if (pilot && checkpoint.claimsSuccess === true) errors.push('a pilot checkpoint cannot claim success');

  const artifacts = (checkpoint.artifacts || []).map(artifact => verifyArtifact(artifact, artifactRoot));
  for (const artifact of artifacts) {
    if (!artifact.verified) errors.push(`artifact ${artifact.path}: ${artifact.errors.join('; ')}`);
  }

  const uniqueErrors = [...new Set(errors)];
  const countsAsSuccess = uniqueErrors.length === 0
    && checkpoint.status === 'complete'
    && !pilot
    && !diagnosticOnly
    && (!expectedModel || checkpoint.model?.served === expectedModel);

  return {
    schema: INGEST_SCHEMA,
    checkpointId: checkpoint.checkpointId ?? null,
    runId: checkpoint.runId ?? null,
    stage: checkpoint.stage ?? null,
    ok: uniqueErrors.length === 0,
    countsAsSuccess,
    diagnosticOnly: Boolean(diagnosticOnly),
    errors: uniqueErrors,
    expected: {
      viewport: expectedViewport,
      sourceKind: expectedSourceKind,
      status: expectedStatus,
      model: expectedModel,
      diagnosticOnly: Boolean(diagnosticOnly),
    },
    viewport: checkpoint.viewport ?? null,
    source: checkpoint.source ?? null,
    status: checkpoint.status ?? null,
    model: checkpoint.model ?? null,
    artifacts,
  };
}

/** Compare a result with the request's declared expectation. */
export function checkExpectation(result, expectation = {}) {
  const problems = [];
  if ('ok' in expectation && result.ok !== expectation.ok) problems.push(`ok ${result.ok} != expected ${expectation.ok}`);
  if ('countsAsSuccess' in expectation && result.countsAsSuccess !== expectation.countsAsSuccess) {
    problems.push(`countsAsSuccess ${result.countsAsSuccess} != expected ${expectation.countsAsSuccess}`);
  }
  if ('diagnosticOnly' in expectation && result.diagnosticOnly !== expectation.diagnosticOnly) {
    problems.push(`diagnosticOnly ${result.diagnosticOnly} != expected ${expectation.diagnosticOnly}`);
  }
  for (const needle of expectation.errorIncludes || []) {
    if (!result.errors.some(error => error.includes(needle))) problems.push(`missing error containing "${needle}"`);
  }
  return problems;
}
