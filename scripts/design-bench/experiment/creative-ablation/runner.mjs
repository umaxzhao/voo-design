#!/usr/bin/env node
/**
 * Creative-constraint ablation runner (offline, isolated).
 *
 * It reuses the existing experiment briefs, creative policy and prompt
 * builder, then drives the real product prompt builders
 * (`createDirections` -> `pickDirection` -> `generateHtml`) with a scripted
 * offline model. One creative variable is relaxed at a time and every run is
 * checked for preserved engineering rules, brand values and explicit
 * preferences. No model, network, browser, credential or paid request is used,
 * and no quality score is produced.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../canon.mjs';
import { EXPERIMENT_SEED, TARGET_MODEL } from '../config.mjs';
import { BRIEF_BY_ID, KEYBOARD_CONTROL_BRIEF, ALL_BRIEFS } from '../briefs.mjs';
import { compositionCandidates, creativePolicy, selectComposition, verifyPolicyDeterminism } from '../policy.mjs';
import { buildPrompt } from '../prompts.mjs';
import { verifyLock } from '../locks.mjs';
import { createDirections, pickDirection, validateDirections } from '../../../../src/canvas/agent/html_pipeline/directions.js';
import { detectDesignFormat, generateHtml } from '../../../../src/canvas/agent/html_pipeline/generate_html.js';
import { ASTRA_DIRECTION } from '../../../../src/canvas/agent/astra-design.js';
import { DESIGN_SYSTEM_PRESETS } from '../../../../src/canvas/agent/design_system/from_style_kit.js';
import { createScriptedModel } from './scripted-model.mjs';
import { runCalibration } from './calibration.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXPERIMENT_DIR = resolve(HERE, '..');
const LOCK_PATH = resolve(EXPERIMENT_DIR, 'baseline.lock.json');
const MODEL = TARGET_MODEL;
const PRESET = DESIGN_SYSTEM_PRESETS['swiss-grid'];

export const REPORT_SCHEMA = 'voo.design-bench.creative-ablation.report.v1';
export const HARD_BRIEF_IDS = Object.freeze([
  'video-coffee-15s-5shot',
  'ui-keyboard-store-cn',
  'ui-travel-app',
  'keyboard-editorial-control',
]);
export const VARIANT_IDS = Object.freeze([
  'current',
  'no-creative-policy',
  'single-direction',
  'user-choice',
  'two-renders',
  'nondeterministic-selection',
]);

const LIVE_FLAGS = Object.freeze([
  '--live', '--model-endpoint', '--api-key', '--credentials', '--token',
  '--paid', '--project', '--workspace', '--subagent', '--spawn',
]);

const SCRIPTED_HTML = '<!DOCTYPE html><html><body><div data-voo-id="root">离线占位</div></body></html>';
const HIDDEN_REASONING = '这是不应外泄的推理';
const SCRIPTED_HTML_WITH_REASONING = ` thinking${HIDDEN_REASONING}</think>${SCRIPTED_HTML}`;

const VARIANTS = Object.freeze([
  Object.freeze({
    id: 'current',
    variable: 'none (current creative constraints)',
    description: 'creative policy on, 3 distinct directions, policy-selected composition, one render',
    policy: true,
    expected: Object.freeze({ builderAccepted: true, directionCount: 3, policyBlockPresent: true, renderCalls: 1, selectionStableAcrossRuns: true }),
  }),
  Object.freeze({
    id: 'no-creative-policy',
    variable: 'creative composition policy (on -> off)',
    description: 'the baseline prompt without the selected-composition policy block',
    policy: false,
    expected: Object.freeze({ builderAccepted: true, directionCount: 3, policyBlockPresent: false, renderCalls: 1, selectionStableAcrossRuns: true }),
  }),
  Object.freeze({
    id: 'single-direction',
    variable: 'direction count (2-3 -> 1)',
    description: 'single: true relaxes the 2-3 radically distinct directions constraint',
    policy: true,
    single: true,
    expected: Object.freeze({ builderAccepted: true, directionCount: 1, policyBlockPresent: true, renderCalls: 1, selectionStableAcrossRuns: true }),
  }),
  Object.freeze({
    id: 'user-choice',
    variable: 'automatic selection -> explicit user choice',
    description: 'the user picks the second direction; it must win over the automatic order',
    policy: true,
    choice: 'user-second',
    expected: Object.freeze({ builderAccepted: true, directionCount: 3, policyBlockPresent: true, renderCalls: 1, selectedMatchesUserChoice: true, selectionStableAcrossRuns: true }),
  }),
  Object.freeze({
    id: 'two-renders',
    variable: 'render cap (1 -> 2)',
    description: 'the policy plans two renders; the real prompt builder must reject it',
    policy: true,
    renders: 2,
    expected: Object.freeze({ builderAccepted: false }),
  }),
  Object.freeze({
    id: 'nondeterministic-selection',
    variable: 'deterministic selection (fixed seed -> varying seed)',
    description: 'the run seed changes, so the same brief selects a different composition',
    policy: true,
    nondeterministic: true,
    expected: Object.freeze({ builderAccepted: true, directionCount: 3, policyBlockPresent: true, renderCalls: 1, selectionStableAcrossRuns: false }),
  }),
]);

const VARIANT_BY_ID = Object.freeze(Object.fromEntries(VARIANTS.map(variant => [variant.id, variant])));

export function assertOfflineArgs(args) {
  for (const arg of args) {
    const flag = String(arg).split('=')[0];
    if (LIVE_FLAGS.includes(flag)) throw new Error(`${flag} is not available: this ablation is offline and makes no external inference`);
  }
}

function resolveBrief(id) {
  if (id === KEYBOARD_CONTROL_BRIEF.id) return KEYBOARD_CONTROL_BRIEF;
  const brief = BRIEF_BY_ID[id];
  if (!brief) throw new Error(`Unknown brief: ${id}`);
  return brief;
}

function scriptedDirections(brief, policy) {
  const candidates = compositionCandidates(brief);
  const selectedIndex = policy ? policy.selectedIndex : 0;
  const ordered = [candidates[selectedIndex], ...candidates.filter(candidate => candidate.index !== selectedIndex)];
  return ordered.map((candidate, index) => ({
    id: `${brief.id}-direction-${index + 1}`,
    name: `${candidate.label}构图`,
    mood: ['克制', '张力', '呼吸'][index],
    layoutIdea: candidate.brief,
    designSystem: PRESET,
  }));
}

function distinctCounts(directions) {
  return {
    ids: new Set(directions.map(direction => direction.id)).size,
    names: new Set(directions.map(direction => direction.name)).size,
    layoutIdeas: new Set(directions.map(direction => direction.layoutIdea)).size,
    total: directions.length,
  };
}

function findSeedWithDifferentSelection(brief, baseSeed) {
  const first = selectComposition(brief, baseSeed);
  for (let attempt = 1; attempt <= 64; attempt++) {
    const seed = `${baseSeed}:relaxed-${attempt}`;
    const relaxed = selectComposition(brief, seed);
    if (relaxed.selectedIndex !== first.selectedIndex) return { seed, firstIndex: first.selectedIndex, relaxedIndex: relaxed.selectedIndex };
  }
  throw new Error(`${brief.id}: no seed produced a different composition selection`);
}

const missingFrom = (haystack, values) => values.filter(value => !haystack.includes(value));

function expectationMatches(observed, expected) {
  return Object.entries(expected).every(([key, value]) => observed[key] === value);
}

async function runOne(brief, variant) {
  // Product builders read frame.width/height; the experiment catalog stores frame.w/h.
  const catalogFrame = brief.deliverable.frame;
  const frame = { ...catalogFrame, width: catalogFrame.w, height: catalogFrame.h };
  const basePolicy = variant.policy ? creativePolicy(brief) : null;
  let policy = basePolicy;
  let seedEvidence = null;
  if (variant.nondeterministic) {
    seedEvidence = findSeedWithDifferentSelection(brief, EXPERIMENT_SEED);
    policy = creativePolicy(brief, seedEvidence.seed);
  }

  const promptPolicy = variant.renders && variant.renders !== 1
    ? { ...basePolicy, renders: variant.renders }
    : policy;
  let prompt = null;
  let builderError = null;
  try {
    prompt = buildPrompt(brief, { creativePolicy: Boolean(variant.policy), policy: promptPolicy });
  } catch (error) {
    builderError = error;
  }

  if (builderError) {
    const observed = { builderAccepted: false, builderError: builderError.message };
    return {
      briefId: brief.id,
      variantId: variant.id,
      builderAccepted: false,
      builderError: builderError.message,
      prompt: null,
      expected: variant.expected,
      observed,
      expectationMet: expectationMatches(observed, variant.expected),
      preservation: {
        applicable: false,
        reason: 'the real prompt builder rejected the relaxed render cap before any prompt existed',
      },
    };
  }

  const scripted = scriptedDirections(brief, variant.policy ? policy : null);
  const replyDirections = variant.single ? scripted.slice(0, 1) : scripted;
  const model = createScriptedModel(index => (index === 0 ? JSON.stringify(replyDirections) : SCRIPTED_HTML_WITH_REASONING));
  const directionResult = await createDirections({
    brief: prompt,
    frame,
    streamStep: model.streamStep,
    config: { model: MODEL },
    single: Boolean(variant.single),
  });

  const userChoice = variant.choice === 'user-second' ? directionResult.value[1]?.id : null;
  const picked = pickDirection(directionResult.value, userChoice ?? 'auto');
  const generation = await generateHtml({
    brief: prompt,
    frame,
    direction: picked,
    streamStep: model.streamStep,
    config: { model: MODEL },
  });

  const distinct = distinctCounts(directionResult.value);
  const validated = validateDirections(directionResult.value, { minCount: variant.single ? 1 : 2, includeRules: false });
  const observed = {
    builderAccepted: true,
    directionCount: directionResult.value.length,
    directionsValid: validated.ok,
    distinctDirections: distinct.ids === distinct.total && distinct.names === distinct.total && distinct.layoutIdeas === distinct.total,
    policyBlockPresent: prompt.includes('创意构图策略'),
    selectedCount: picked ? 1 : 0,
    selectedMatchesPolicy: variant.policy ? picked.layoutIdea === policy.selected.brief : null,
    selectedMatchesUserChoice: userChoice ? picked.id === userChoice : null,
    renderCalls: model.callCount - 1,
    selectionStableAcrossRuns: variant.nondeterministic
      ? seedEvidence.firstIndex === seedEvidence.relaxedIndex
      : verifyPolicyDeterminism(brief),
    format: detectDesignFormat(prompt, frame),
    prompt: { sha256: sha256(prompt), length: prompt.length },
    directionSystemSha256: sha256(model.calls[0].system),
    generationSystemSha256: sha256(model.calls[1].system),
  };

  const brandValues = [brief.brand.name, ...brief.brand.fixed.palette, brief.brand.fixed.typography, brief.brand.fixed.logo, brief.brand.fixed.tone];
  const brandMissing = missingFrom(prompt, brandValues);
  const constraintsMissing = missingFrom(prompt, brief.constraints);
  const preferenceValues = [brief.languages.join('、'), `${frame.w}×${frame.h}`];
  const preferencesMissing = missingFrom(prompt, preferenceValues);

  const generationSystem = model.calls[1].system;
  const directionSystem = model.calls[0].system;
  const engineeringMissing = [];
  if (!directionSystem.includes(ASTRA_DIRECTION)) engineeringMissing.push('directions: ASTRA_DIRECTION');
  if (!generationSystem.includes(ASTRA_DIRECTION)) engineeringMissing.push('generation: ASTRA_DIRECTION');
  if (!generationSystem.includes('data-voo-id')) engineeringMissing.push('generation: data-voo-id');
  if (!generationSystem.includes('ZERO <script>')) engineeringMissing.push('generation: ZERO <script>');
  if (!generationSystem.includes(`${frame.width}`)) engineeringMissing.push(`generation: frame width ${frame.width}`);
  if (!prompt.includes(brief.brief)) engineeringMissing.push('user brief text');

  const directionJson = JSON.stringify(directionResult.value);
  const reasoningKeys = ['reasoning', 'chainOfThought', 'chain_of_thought', 'thinking'].filter(key => new RegExp(`"${key}"`, 'i').test(directionJson));
  const reasoningStripped = !generation.html.includes(HIDDEN_REASONING);

  const preservation = {
    applicable: true,
    brand: { ok: brandMissing.length === 0, missing: brandMissing },
    constraints: { ok: constraintsMissing.length === 0, missing: constraintsMissing },
    preferences: { ok: preferencesMissing.length === 0, missing: preferencesMissing },
    engineeringRules: { ok: engineeringMissing.length === 0, missing: engineeringMissing },
    noChainOfThought: { ok: reasoningKeys.length === 0 && reasoningStripped, reasoningKeys, reasoningStripped },
  };
  const preservationOk = Object.entries(preservation)
    .filter(([key]) => key !== 'applicable')
    .every(([, guard]) => guard.ok);

  return {
    briefId: brief.id,
    variantId: variant.id,
    builderAccepted: true,
    builderError: null,
    expected: variant.expected,
    observed,
    seedEvidence,
    expectationMet: expectationMatches(observed, variant.expected),
    preservation,
    preservationOk,
  };
}

function summarizeVariant(variant, runs) {
  const failures = runs
    .filter(run => !run.expectationMet)
    .map(run => ({ briefId: run.briefId, expected: run.expected, observed: run.observed }));
  const preservationFailures = runs
    .filter(run => run.preservation?.applicable && !run.preservationOk)
    .map(run => ({
      briefId: run.briefId,
      guards: Object.fromEntries(Object.entries(run.preservation)
        .filter(([key, guard]) => key !== 'applicable' && !guard.ok)
        .map(([key, guard]) => [key, guard])),
    }));
  return {
    id: variant.id,
    variable: variant.variable,
    description: variant.description,
    runs: runs.length,
    expectationMet: runs.filter(run => run.expectationMet).length,
    preservationOk: runs.filter(run => run.preservation?.applicable ? run.preservationOk : true).length,
    expectationFailures: failures,
    preservationFailures,
  };
}

function readLock() {
  const raw = readFileSync(LOCK_PATH, 'utf8');
  const lock = JSON.parse(raw);
  const verified = verifyLock(lock);
  return { path: 'scripts/design-bench/experiment/baseline.lock.json', ok: verified.ok, sha256: sha256(raw), mismatches: verified.mismatches };
}

export async function runAblation({ briefIds = HARD_BRIEF_IDS, variantIds = VARIANT_IDS } = {}) {
  const briefs = briefIds.map(resolveBrief);
  const variants = variantIds.map(id => {
    const variant = VARIANT_BY_ID[id];
    if (!variant) throw new Error(`Unknown variant: ${id}`);
    return variant;
  });
  const variantReports = [];
  for (const variant of variants) {
    const runs = [];
    for (const brief of briefs) runs.push(await runOne(brief, variant));
    variantReports.push({ ...summarizeVariant(variant, runs), runs });
  }
  const lock = readLock();
  return {
    schema: REPORT_SCHEMA,
    model: { requested: MODEL, served: null, note: 'scripted offline model; no inference and no served-model claim' },
    briefIds: briefs.map(brief => brief.id),
    variantIds: variants.map(variant => variant.id),
    baselineLock: lock,
    variants: variantReports,
    limitations: [
      'The model replies are scripted, so this measures prompt shape and structural guards, not design quality.',
      'No render artifact exists; repetition and preference metrics stay unavailable.',
      'The product prompt builders are imported read-only; no product code, UI or global setting is changed.',
    ],
  };
}

export async function runFull(options = {}) {
  const report = await runAblation(options);
  const calibration = runCalibration();
  const variantsOk = report.variants.every(variant => variant.expectationMet === variant.runs && variant.preservationOk === variant.runs);
  return {
    ...report,
    calibration,
    ok: report.baselineLock.ok && variantsOk && calibration.ok,
  };
}

const HELP = `Usage: node scripts/design-bench/experiment/creative-ablation/runner.mjs [options]

Offline creative-constraint ablation. No model, network, browser or credentials.

  --brief <id>       Brief to test (repeatable). Default: ${HARD_BRIEF_IDS.join(', ')}
  --variant <id>     Variant to run (repeatable): ${VARIANT_IDS.join(', ')}
  --calibrate-only   Only run the structural diversity calibration.
  --list             List hard briefs and variants.
  --json             Print the full report as JSON.
  --out <file>       Also write the report as JSON to a file.
  --check            Exit non-zero when a guard or calibration fails.
  --help             Show this help.

Examples:
  node scripts/design-bench/experiment/creative-ablation/runner.mjs --list
  node scripts/design-bench/experiment/creative-ablation/runner.mjs --json
  node scripts/design-bench/experiment/creative-ablation/runner.mjs --brief ui-keyboard-store-cn --variant current --variant two-renders --json
  node scripts/design-bench/experiment/creative-ablation/runner.mjs --calibrate-only --json
`;

function parseArgs(argv) {
  const options = { briefs: [], variants: [], json: false, out: null, check: false, list: false, calibrateOnly: false, help: false };
  for (let index = 0; index < argv.length; index++) {
    const [flag, inline] = argv[index].split('=');
    const value = () => {
      if (inline !== undefined) return inline;
      index++;
      if (index >= argv.length) throw new Error(`${flag} needs a value`);
      return argv[index];
    };
    switch (flag) {
      case '--brief': options.briefs.push(value()); break;
      case '--variant': options.variants.push(value()); break;
      case '--json': options.json = true; break;
      case '--out': options.out = value(); break;
      case '--check': options.check = true; break;
      case '--list': options.list = true; break;
      case '--calibrate-only': options.calibrateOnly = true; break;
      case '--help': options.help = true; break;
      default: throw new Error(`unknown option: ${flag}`);
    }
  }
  return options;
}

function printText(report) {
  console.log(`creative ablation (offline) model=${report.model.requested} served=${report.model.served}`);
  console.log(`briefs: ${report.briefIds.join(', ')}`);
  console.log(`baseline lock: ${report.baselineLock.ok ? 'ok' : 'MISMATCH'} (${report.baselineLock.sha256.slice(0, 12)}…)`);
  for (const variant of report.variants) {
    console.log(`${variant.id}: expectations ${variant.expectationMet}/${variant.runs}, preservation ${variant.preservationOk}/${variant.runs}`);
  }
  for (const item of report.calibration.cases) {
    console.log(`calibration ${item.id}: expected ${item.expected}, got ${item.actual} (${JSON.stringify(item.similarity)})`);
  }
  console.log(`ok: ${report.ok}`);
}

async function main() {
  const argv = process.argv.slice(2);
  assertOfflineArgs(argv);
  const options = parseArgs(argv);
  if (options.help || argv.length === 0) {
    console.log(HELP);
    return;
  }
  if (options.list) {
    console.log(JSON.stringify({
      hardBriefs: HARD_BRIEF_IDS,
      variants: VARIANTS.map(variant => ({ id: variant.id, variable: variant.variable, description: variant.description })),
      allBriefCount: ALL_BRIEFS.length,
    }, null, 2));
    return;
  }
  if (options.calibrateOnly) {
    const calibration = runCalibration();
    console.log(JSON.stringify(calibration, null, 2));
    if (options.check && !calibration.ok) process.exitCode = 1;
    return;
  }
  const report = await runFull({ briefIds: options.briefs.length ? options.briefs : HARD_BRIEF_IDS, variantIds: options.variants.length ? options.variants : VARIANT_IDS });
  if (options.out) {
    const target = resolve(options.out);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else printText(report);
  if (options.check && !report.ok) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  });
}
