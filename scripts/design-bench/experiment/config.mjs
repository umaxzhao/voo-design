/**
 * Frozen experiment configuration.
 *
 * A = explicit baseline model with the existing prompt shape.
 * B = the exact target model with the same prompt.
 * C = the same exact target model plus one creative composition policy.
 *
 * Every arm gets the same tool, cost, attempt and render caps: C may choose a
 * composition, but it may not buy extra renders or extra turns with them.
 */
export const EXPERIMENT_ID = 'voo-design-bench-ab-c-v1';
export const EXPERIMENT_VERSION = '1.0.0';
export const EXPERIMENT_SEED = 'voo-design-bench-experiment:2026-02-19';

export const BASELINE_MODEL = 'gpt-6-astra';
export const TARGET_MODEL = 'gpt-6.3-astra';
export const TRANSPORT = 'local-codex-cli-bridge';

export const ARMS = Object.freeze([
  Object.freeze({
    id: 'A',
    name: 'baseline',
    description: 'explicit baseline model + existing prompt shape',
    model: BASELINE_MODEL,
    transport: TRANSPORT,
    promptVariant: 'baseline',
    creativePolicy: false,
  }),
  Object.freeze({
    id: 'B',
    name: 'target-same-prompt',
    description: 'exact target model + exactly the same prompt as A',
    model: TARGET_MODEL,
    transport: TRANSPORT,
    promptVariant: 'baseline',
    creativePolicy: false,
  }),
  Object.freeze({
    id: 'C',
    name: 'target-creative-policy',
    description: 'exact target model + one selected composition brief, one render',
    model: TARGET_MODEL,
    transport: TRANSPORT,
    promptVariant: 'creative-policy',
    creativePolicy: true,
  }),
]);

/** Identical for every arm; validated rather than trusted. */
export const BUDGET = Object.freeze({
  maxSteps: 40,
  maxToolCalls: 60,
  maxCostUsd: 1.5,
  timeoutMs: 900000,
  maxAttempts: 2,
  maxRenders: 1,
});

export const EXPECTED = Object.freeze({
  briefs: 40,
  ui: 20,
  image: 10,
  video: 10,
  runs: 120,
  pairs: 40,
});

export const ARM_BY_ID = Object.freeze(Object.fromEntries(ARMS.map(arm => [arm.id, arm])));
export const ARM_IDS = Object.freeze(ARMS.map(arm => arm.id));
