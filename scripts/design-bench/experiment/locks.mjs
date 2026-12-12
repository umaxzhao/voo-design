/** One frozen lock file for both studies: prompts, tool schemas and briefs. */
import { deepEqual } from './canon.mjs';
import { EXPERIMENT_ID } from './config.mjs';
import { modelStudyLock } from './prompts.mjs';
import { keyboardControlLock, pathStudyLock } from './tool-schemas.mjs';

export const LOCK_SCHEMA = 'voo.design-bench.experiment.baseline-lock.v1';

export function buildLock() {
  return {
    schema: LOCK_SCHEMA,
    experimentId: EXPERIMENT_ID,
    frozen: true,
    note: 'Frozen baseline, prompt, tool-schema and brief hashes. Update only with an explicit experiment version bump.',
    modelStudy: modelStudyLock(),
    pathStudy: pathStudyLock(),
    keyboardControl: keyboardControlLock(),
  };
}

function collectDiff(expected, actual, path = '', out = []) {
  if (deepEqual(expected, actual)) return out;
  const bothObjects = expected && actual && typeof expected === 'object' && typeof actual === 'object'
    && !Array.isArray(expected) && !Array.isArray(actual);
  if (!bothObjects) {
    out.push({ path: path || '(root)', expected, actual });
    return out;
  }
  for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    collectDiff(expected[key], actual[key], path ? `${path}.${key}` : key, out);
  }
  return out;
}

export function verifyLock(actual) {
  const expected = buildLock();
  const mismatches = collectDiff(expected, actual);
  return { ok: mismatches.length === 0, mismatches };
}
