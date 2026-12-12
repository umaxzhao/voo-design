/**
 * Offline validation and smoke tests for both studies.
 *
 * Everything here runs without a model, a browser, a network or credentials.
 * Missing evidence is rejected instead of being filled in, and render-based
 * repetition metrics stay null until real renders exist.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, deepEqual, sha256 } from './canon.mjs';
import { ARMS, ARM_IDS, BASELINE_MODEL, BUDGET, EXPECTED, EXPERIMENT_ID, TARGET_MODEL } from './config.mjs';
import {
  ALL_BRIEFS, BRIEFS, BRIEF_BY_ID, CORE_BRIEFS, EXTRA_BRIEFS,
  KEYBOARD_CONTROL_BRIEF, KEYBOARD_CONTROL_FRAME, KEYBOARD_CONTROL_PROMPT_SHA256,
} from './briefs.mjs';
import { creativePolicy, verifyPolicyDeterminism } from './policy.mjs';
import { baselinePrompt, buildPrompt } from './prompts.mjs';
import {
  buildKeyboardControlManifest, buildModelStudyManifest, buildPathStudyManifest, dedupeRuns,
  flattenKeyboardRuns, flattenModelRuns, flattenPathRuns, modelEvaluationPacket, runInputKey,
} from './manifest.mjs';
import { KEYBOARD_CONTROL_STUDY_ID, PATHS, PATH_BY_ID } from './tool-schemas.mjs';
import { plannedRecord, summarizeRecords, validateRecord } from './evidence.mjs';
import { brandKey, buildRepetitionReport, layoutSignature, layoutSimilarity, visualSimilarity } from './repetition.mjs';
import { createCheckpoint, mergeCheckpoints, validateCheckpoint } from './checkpoint.mjs';
import { ingestCheckpoint, sha256Bytes } from './ingest.mjs';
import { verifyLock } from './locks.mjs';
import { classifyPilotScores, validatePilotEvidence } from './pilot.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCK_PATH = resolve(HERE, 'baseline.lock.json');

export const LIVE_FLAGS = Object.freeze([
  '--live', '--model-endpoint', '--api-key', '--credentials', '--token',
  '--paid', '--project', '--workspace', '--subagent', '--spawn',
]);

export function assertOfflineArgs(args) {
  for (const arg of args) {
    const flag = String(arg).split('=')[0];
    if (LIVE_FLAGS.includes(flag)) {
      throw new Error(`${flag} is not available: this benchmark is offline and makes no external inference`);
    }
  }
}

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const clone = value => JSON.parse(JSON.stringify(value));
const countBy = (items, key) => items.reduce((counts, item) => ({ ...counts, [item[key]]: (counts[item[key]] || 0) + 1 }), {});

function expectThrow(fn, pattern) {
  try {
    fn();
  } catch (error) {
    assert(pattern.test(error.message), `expected ${pattern} but got: ${error.message}`);
    return error.message;
  }
  throw new Error(`expected an error matching ${pattern}`);
}

function validateOrThrow(record, run) {
  const errors = validateRecord(record, { run });
  if (errors.length) throw new Error(errors.join('; '));
}

// ── checks ────────────────────────────────────────────────────────────────

function checkBriefCatalog() {
  assert(CORE_BRIEFS.length === EXPECTED.briefs, `core briefs ${CORE_BRIEFS.length} != ${EXPECTED.briefs}`);
  assert(EXTRA_BRIEFS.length === 10, `extra briefs ${EXTRA_BRIEFS.length} != 10`);
  assert(ALL_BRIEFS.length === 50, `all briefs ${ALL_BRIEFS.length} != 50`);
  assert(new Set(ALL_BRIEFS.map(brief => brief.id)).size === 50, 'brief ids are not unique');
  const coreCounts = countBy(CORE_BRIEFS, 'category');
  assert(coreCounts.ui === EXPECTED.ui && coreCounts.image === EXPECTED.image && coreCounts.video === EXPECTED.video,
    `core category counts ${JSON.stringify(coreCounts)}`);
  const required = ['id', 'category', 'title', 'subject', 'brief', 'deliverable', 'brand', 'languages', 'assets', 'constraints', 'secondEdit', 'compositions', 'styleKit'];
  for (const brief of ALL_BRIEFS) {
    for (const key of required) assert(brief[key] !== undefined && brief[key] !== null, `${brief.id}: missing ${key}`);
    assert(['ui', 'image', 'video'].includes(brief.category), `${brief.id}: bad category`);
    assert(typeof brief.brief === 'string' && brief.brief.length >= 20, `${brief.id}: brief too short`);
    assert(Array.isArray(brief.languages) && brief.languages.includes('zh-CN'), `${brief.id}: languages must include zh-CN`);
    assert(brief.brand?.name && brief.brand.fixed, `${brief.id}: brand fixed constraints missing`);
    for (const key of ['palette', 'typography', 'logo', 'tone']) assert(brief.brand.fixed[key], `${brief.id}: brand.fixed.${key} missing`);
    assert(Array.isArray(brief.brand.fixed.palette) && brief.brand.fixed.palette.length > 0, `${brief.id}: empty palette`);
    assert(Array.isArray(brief.assets) && brief.assets.length > 0, `${brief.id}: assets missing`);
    for (const asset of brief.assets) {
      assert(asset.origin === 'procedural-synthetic', `${brief.id}/${asset.id}: asset must be procedural-synthetic`);
      assert(asset.license === 'CC0-1.0', `${brief.id}/${asset.id}: asset license must be CC0-1.0`);
      assert(asset.external === false, `${brief.id}/${asset.id}: external assets are forbidden`);
      assert(asset.description, `${brief.id}/${asset.id}: description missing`);
    }
    assert(Array.isArray(brief.constraints) && brief.constraints.length >= 4, `${brief.id}: constraints too few`);
    assert(brief.secondEdit?.instruction && brief.secondEdit.expect && Number.isInteger(brief.secondEdit.maxUndo),
      `${brief.id}: targeted second edit incomplete`);
    assert(Array.isArray(brief.compositions) && brief.compositions.length === 3, `${brief.id}: need exactly 3 composition briefs`);
    assert(new Set(brief.compositions).size === 3, `${brief.id}: composition briefs must be distinct`);
    assert(brief.compositions.every(text => typeof text === 'string' && text.trim().length > 0), `${brief.id}: empty composition brief`);
    assert(brief.styleKit === 'discretionary', `${brief.id}: style kit must be discretionary`);
    assert(!/https?:\/\/|www\./i.test(canonicalJson(brief)), `${brief.id}: brief contains a URL`);
    const frame = brief.deliverable.frame;
    assert(Number.isInteger(frame.w) && frame.w > 0 && Number.isInteger(frame.h) && frame.h > 0, `${brief.id}: bad frame`);
    if (brief.category === 'video') {
      assert(brief.shots.length === brief.deliverable.shotCount, `${brief.id}: shot count mismatch`);
      const total = brief.shots.reduce((sum, shot) => sum + shot.durationSec, 0);
      assert(total === brief.deliverable.durationSec, `${brief.id}: shots total ${total} != ${brief.deliverable.durationSec}`);
      assert(brief.shots.every(shot => shot.durationSec > 0), `${brief.id}: zero-length shot`);
    }
    if (brief.category === 'image') assert(/^\d+:\d+$/.test(brief.deliverable.aspect), `${brief.id}: bad aspect`);
  }
  return `${CORE_BRIEFS.length} core + ${EXTRA_BRIEFS.length} extra briefs; core 20 UI / 10 image / 10 video; all fields, brand constraints, synthetic assets and second edits present`;
}

function checkMultilingual() {
  const multilingual = CORE_BRIEFS.filter(brief => brief.languages.length >= 2);
  assert(multilingual.length >= 10, `only ${multilingual.length} core briefs are multilingual`);
  const languages = new Set(ALL_BRIEFS.flatMap(brief => brief.languages));
  for (const code of ['zh-CN', 'en-US', 'ja-JP']) assert(languages.has(code), `missing language ${code}`);
  assert(languages.size >= 4, `expected at least 4 language codes, got ${languages.size}`);
  return `${multilingual.length} core multilingual briefs; language codes ${[...languages].sort().join(', ')}`;
}

function checkRequiredBriefs() {
  for (const id of ['ui-synth-industrial', 'ui-keyboard-store-cn', 'img-coffee-campaign-poster', 'video-coffee-15s-5shot']) {
    assert(BRIEF_BY_ID[id], `required brief ${id} missing`);
  }
  const coffee = BRIEF_BY_ID['video-coffee-15s-5shot'];
  assert(coffee.shots.length === 5, `coffee video has ${coffee.shots.length} shots, expected 5`);
  assert(coffee.shots.reduce((sum, shot) => sum + shot.durationSec, 0) === 15, 'coffee video is not 15 seconds');
  return 'industrial synth, Chinese keyboard store, coffee campaign poster and 15s/5-shot coffee video present';
}

function checkKeyboardControl() {
  const brief = KEYBOARD_CONTROL_BRIEF;
  assert(brief.id === 'keyboard-editorial-control', `unexpected control id ${brief.id}`);
  assert(deepEqual(brief.deliverable.frame, KEYBOARD_CONTROL_FRAME), 'keyboard control frame changed');
  assert(KEYBOARD_CONTROL_FRAME.w === 1920 && KEYBOARD_CONTROL_FRAME.h === 1800, 'keyboard control must keep the tasks.mjs 1920x1800 frame');
  assert(brief.source.taskId === 'keyboard-editorial', 'keyboard control must point at the tasks.mjs task');
  assert(brief.deliverable.kind === 'ui' && brief.deliverable.sourceKind === 'editorial mechanical keyboard landing',
    'keyboard control must keep the tasks.mjs kind as sourceKind');
  assert(sha256(brief.brief) === KEYBOARD_CONTROL_PROMPT_SHA256, 'keyboard control prompt drifted from the pinned tasks.mjs prompt');
  assert(brief.source.promptSha256 === KEYBOARD_CONTROL_PROMPT_SHA256, 'keyboard control source hash mismatch');

  const manifest = buildKeyboardControlManifest();
  const runs = flattenKeyboardRuns(manifest);
  assert(manifest.keyboardControlId === KEYBOARD_CONTROL_STUDY_ID, 'keyboard control study id mismatch');
  assert(manifest.briefPromptSha256 === KEYBOARD_CONTROL_PROMPT_SHA256, 'manifest prompt hash mismatch');
  assert(runs.length === 3, `keyboard control planned ${runs.length} runs, expected 3`);
  assert(new Set(runs.map(run => run.runId)).size === 3, 'keyboard control run ids are not unique');
  assert(new Set(runs.map(run => run.blindId)).size === 3, 'keyboard control blind ids are not unique');
  assert(new Set(runs.map(run => run.path)).size === 3, 'keyboard control does not cover all three paths');
  assert(new Set(runs.map(run => run.experimentId)).size === 3, 'keyboard control path experiment ids are not distinct');
  assert(new Set(runs.map(run => run.toolSchema.sha256)).size === 3, 'keyboard control tool schemas are not distinct');
  assert(new Set(runs.map(run => run.prompt.sha256)).size === 3, 'keyboard control path prompts are not distinct');
  assert(manifest.dedup.inputCount === 3 && manifest.dedup.uniqueCount === 3 && manifest.dedup.collapsed.length === 0,
    `keyboard control should not deduplicate distinct paths: ${JSON.stringify(manifest.dedup)}`);
  const first = runs[0];
  for (const run of runs) {
    assert(run.briefId === brief.id, 'keyboard control brief id mismatch');
    assert(deepEqual(run.inputs, first.inputs), 'keyboard control brief/assets/fonts/viewport/budget inputs differ across paths');
    assert(run.prompt.baseSha256 === first.prompt.baseSha256, 'keyboard control base prompt differs across paths');
    assert(run.model.requested === TARGET_MODEL, 'keyboard control is not on the exact target model');
    assert(deepEqual(run.budget, BUDGET), 'keyboard control budget differs across paths');
    assert(run.render.planned === 1 && run.render.artifacts.status === 'unavailable', 'keyboard control must plan one unavailable render');
    assert(!('policy' in run), 'keyboard control must not apply the creative policy');
  }
  assert(deepEqual(manifest, buildKeyboardControlManifest()), 'keyboard control manifest is not deterministic');
  return `exact tasks.mjs keyboard-editorial prompt (sha256 ${KEYBOARD_CONTROL_PROMPT_SHA256.slice(0, 12)}…), 1920x1800, reused identically across 3 distinct paths with one unavailable render each`;
}

function checkPilotEvidence() {
  const fixture = {
    label: 'keyboard-63-pilot',
    model: 'codex:gpt-6.3-astra',
    servedModel: null,
    tasks: [{
      id: 'keyboard-editorial',
      model: 'codex:gpt-6.3-astra',
      requiredModel: 'gpt-6.3-astra',
      error: 'Error: cli.bridgeTimeout\n    at http://127.0.0.1:5199/bridge.js:105:16',
      partial: true,
      failed: false,
      durationMs: 328944,
      counts: false,
      countsReason: 'served model not confirmed as gpt-6.3-astra',
      lint: { score: 100 },
      document: 'tmp/design-bench/keyboard-63-pilot/keyboard-editorial.json',
      screenshot: 'tmp/design-bench/keyboard-63-pilot/keyboard-editorial.png',
    }],
  };
  const record = classifyPilotScores(fixture, { source: 'synthetic fixture mirroring scores.json fields' });
  const errors = validatePilotEvidence(record);
  assert(errors.length === 0, `pilot evidence rejected: ${errors.join('; ')}`);
  assert(record.delivery.status === 'failed' && record.delivery.failure.kind === 'timeout', 'timeout must be failed delivery');
  assert(record.quality.score === null, 'timeout must not become a quality score');
  assert(record.quality.diagnostics.lintScore === 100 && record.quality.diagnostics.usedAsQualityScore === false,
    'lint number must stay an unused diagnostic');
  assert(record.model.confirmed === null && record.model.counts === false, 'pilot must not confirm model success');
  assert(record.transport.confirmed === null && record.transport.counts === false, 'pilot must not confirm transport success');
  assert(record.artifacts.length === 2 && record.artifacts.every(item => item.complete === false), 'partial artifacts must stay incomplete');

  const noTimeout = clone(fixture);
  noTimeout.tasks[0].error = null;
  noTimeout.tasks[0].partial = false;
  const unknown = classifyPilotScores(noTimeout, { source: 'synthetic fixture' });
  assert(unknown.delivery.status === 'unknown', 'a reply without served-model evidence is unknown, not success');
  assert(unknown.quality.score === null && unknown.model.confirmed === null, 'unknown pilot must not invent success');

  const promoted = clone(record);
  promoted.quality.score = 100;
  promoted.quality.diagnostics.usedAsQualityScore = true;
  assert(validatePilotEvidence(promoted).length > 0, 'promoting lint to a quality score must be rejected');
  return 'timeout classified as failed delivery; lint 100 kept as an unused diagnostic; model and transport stay unknown; no quality score assigned';
}

function checkCreativePolicy() {
  for (const brief of BRIEFS) {
    assert(verifyPolicyDeterminism(brief), `${brief.id}: policy is not deterministic`);
    const policy = creativePolicy(brief);
    assert(policy.candidates.length === 3, `${brief.id}: policy needs 3 candidates`);
    assert(policy.renders === 1, `${brief.id}: policy must plan exactly one render`);
    assert(policy.styleKit.required === false && policy.styleKit.mode === 'discretionary', `${brief.id}: style kit must be discretionary`);
    assert(deepEqual(policy.preservedConstraints, brief.constraints), `${brief.id}: policy dropped constraints`);
    assert(deepEqual(policy.preservedBrandFixed, brief.brand.fixed), `${brief.id}: policy dropped brand constraints`);
    assert(policy.selected && policy.selected.brief === brief.compositions[policy.selectedIndex], `${brief.id}: selected composition mismatch`);
  }
  return '3 alternatives per brief, one deterministic selection, one render, style kit discretionary, constraints preserved';
}

function checkPromptsAndLock() {
  const lock = JSON.parse(readFileSync(LOCK_PATH, 'utf8'));
  const verified = verifyLock(lock);
  assert(verified.ok, `baseline lock mismatch: ${verified.mismatches.slice(0, 3).map(item => item.path).join(', ')}`);
  assert(lock.modelStudy.baselineModel === BASELINE_MODEL, 'locked baseline model changed');
  assert(lock.modelStudy.targetModel === TARGET_MODEL, 'locked target model changed');
  assert(lock.keyboardControl?.promptSha256 === KEYBOARD_CONTROL_PROMPT_SHA256, 'locked keyboard control prompt changed');
  assert(lock.keyboardControl?.pinnedPromptSha256 === KEYBOARD_CONTROL_PROMPT_SHA256, 'locked keyboard control pin changed');
  for (const brief of BRIEFS) {
    const baseline = baselinePrompt(brief);
    const same = buildPrompt(brief, { creativePolicy: false });
    assert(baseline === same, `${brief.id}: A and B prompts differ`);
    const policy = creativePolicy(brief);
    const creative = buildPrompt(brief, { creativePolicy: true, policy });
    assert(creative.startsWith(baseline), `${brief.id}: C does not preserve the baseline prompt`);
    assert(creative.includes(policy.selected.brief), `${brief.id}: C does not contain the selected composition`);
    for (const candidate of policy.candidates.filter(item => item.index !== policy.selectedIndex)) {
      assert(!creative.includes(candidate.brief), `${brief.id}: C leaked an unselected composition`);
    }
    for (const constraint of brief.constraints) assert(creative.includes(constraint), `${brief.id}: C dropped a constraint`);
    assert((creative.match(/已选定：/g) || []).length === 1, `${brief.id}: C must contain exactly one selection`);
    assert(!/\{\{\w+\}\}/.test(creative), `${brief.id}: unfilled prompt placeholder`);
  }
  return `frozen lock verified; ${BRIEFS.length} baseline prompt hashes and second-edit hashes match; A=B, C adds one selected composition`;
}

function checkModelManifest() {
  const manifest = buildModelStudyManifest();
  const runs = flattenModelRuns(manifest);
  assert(runs.length === 120, `model study has ${runs.length} runs`);
  assert(new Set(runs.map(run => run.runId)).size === 120, 'model run ids are not unique');
  assert(new Set(runs.map(run => run.blindId)).size === 120, 'model blind ids are not unique');
  assert(manifest.pairs.length === 40, `expected 40 pairs, got ${manifest.pairs.length}`);
  for (const pair of manifest.pairs) {
    assert(pair.runs.length === 3, `${pair.pairId}: expected 3 arms`);
    assert(new Set(pair.runs.map(run => run.arm)).size === 3, `${pair.pairId}: arms are not A/B/C once each`);
    assert(pair.runs.every(run => run.briefId === pair.briefId), `${pair.pairId}: brief mismatch`);
    const byArm = Object.fromEntries(pair.runs.map(run => [run.arm, run]));
    assert(byArm.A.prompt.sha256 === byArm.B.prompt.sha256, `${pair.briefId}: A and B prompts differ`);
    assert(byArm.C.prompt.sha256 !== byArm.B.prompt.sha256, `${pair.briefId}: C prompt did not change`);
    assert(byArm.A.model.requested === BASELINE_MODEL, `${pair.briefId}: A is not the baseline model`);
    assert(byArm.B.model.requested === TARGET_MODEL && byArm.C.model.requested === TARGET_MODEL, `${pair.briefId}: B/C are not the exact target model`);
    assert(byArm.A.policy === null && byArm.B.policy === null, `${pair.briefId}: policy leaked into A/B`);
    assert(byArm.C.policy?.renders === 1, `${pair.briefId}: C policy must render once`);
    assert(byArm.C.render.planned === 1 && !('variants' in byArm.C), `${pair.briefId}: C planned multiple renders`);
    for (const run of pair.runs) {
      assert(deepEqual(run.budget, BUDGET), `${pair.briefId}/${run.arm}: budget differs`);
      assert(run.render.planned === 1, `${pair.briefId}/${run.arm}: render count`);
    }
  }
  assert(deepEqual(manifest, buildModelStudyManifest()), 'model manifest is not deterministic');
  return '120 unique planned model runs, 40 paired briefs, A/B same prompt, C exact target with one policy render, equal budgets';
}

function checkBlinding() {
  const manifest = buildModelStudyManifest();
  const packet = modelEvaluationPacket(manifest);
  const text = JSON.stringify(packet);
  for (const forbidden of ['"arm"', '"model"', '"prompt"', '"policy"', 'gpt-6', 'gpt-6.3']) {
    assert(!text.includes(forbidden), `evaluation packet leaks ${forbidden}`);
  }
  assert(packet.pairs.length === 40, 'packet pair count');
  for (const pair of packet.pairs) {
    assert(pair.items.length === 3, `${pair.pairId}: packet needs 3 blinded items`);
    assert(new Set(pair.items.map(item => item.blindId)).size === 3, `${pair.pairId}: duplicate blind ids`);
    assert(pair.items.every(item => !('arm' in item) && !('model' in item)), `${pair.pairId}: item leaks arm/model`);
  }
  return '40 pairs x 3 blinded items; no arm, model, prompt or policy fields in the evaluation packet';
}

function checkPathManifest() {
  const manifest = buildPathStudyManifest();
  const runs = flattenPathRuns(manifest);
  assert(runs.length === 150, `path study has ${runs.length} planned runs`);
  assert(new Set(runs.map(run => run.runId)).size === 150, 'path run ids are not unique');
  assert(new Set(runs.map(run => run.blindId)).size === 150, 'path blind ids are not unique');
  assert(manifest.pairs.length === 50, `expected 50 path pairs, got ${manifest.pairs.length}`);
  assert(new Set(PATHS.map(path => path.experimentId)).size === 3, 'path experiment ids are not distinct');
  for (const pair of manifest.pairs) {
    assert(pair.runs.length === 3, `${pair.pairId}: expected 3 paths`);
    assert(new Set(pair.runs.map(run => run.path)).size === 3, `${pair.pairId}: paths are not distinct`);
    const first = pair.runs[0];
    for (const run of pair.runs) {
      assert(run.model.requested === TARGET_MODEL, `${pair.pairId}: path model is not the exact target`);
      assert(deepEqual(run.inputs, first.inputs), `${pair.pairId}: brief/assets/fonts/viewport/budget inputs differ across paths`);
      assert(run.inputs.briefSha256 === pair.inputs.briefSha256, `${pair.pairId}: brief hash mismatch`);
      assert(deepEqual(run.budget, BUDGET), `${pair.pairId}: budget differs`);
      assert(run.prompt.baseSha256 === first.prompt.baseSha256, `${pair.pairId}: base prompt differs across paths`);
      assert(run.toolSchema.sha256, `${pair.pairId}: tool schema hash missing`);
      assert(run.render.planned === 1, `${pair.pairId}: path render count`);
      assert(run.render.artifacts.status === 'unavailable', `${pair.pairId}: offline plan must not claim render artifacts`);
    }
    assert(new Set(pair.runs.map(run => run.prompt.sha256)).size === 3, `${pair.pairId}: path prompts are not distinct`);
    assert(new Set(pair.runs.map(run => run.toolSchema.sha256)).size === 3, `${pair.pairId}: tool schemas are not distinct`);
    assert(new Set(pair.runs.map(run => runInputKey(run))).size === 3, `${pair.pairId}: distinct paths must not dedup`);
  }
  assert(manifest.dedup.inputCount === 150 && manifest.dedup.uniqueCount === 150 && manifest.dedup.collapsed.length === 0,
    `unexpected path dedup: ${JSON.stringify(manifest.dedup)}`);
  const first = runs[0];
  const identical = dedupeRuns([first, clone(first)]);
  assert(identical.uniqueCount === 1 && identical.collapsed.length === 1, 'identical inputs were not deduplicated once');
  const changed = clone(first);
  changed.inputs.assetsSha256 = '0'.repeat(64);
  const different = dedupeRuns([first, changed]);
  assert(different.uniqueCount === 2 && different.collapsed.length === 0, 'differing inputs were wrongly deduplicated');
  assert(deepEqual(manifest, buildPathStudyManifest()), 'path manifest is not deterministic');
  return '150 unique planned path runs, 50 paired briefs, 3 distinct experiment ids, identical inputs across paths, dedup only on identical inputs';
}

function checkEvidence() {
  const modelRun = flattenModelRuns(buildModelStudyManifest())[0];
  const pathRun = flattenPathRuns(buildPathStudyManifest())[0];
  const record = plannedRecord(modelRun);
  validateOrThrow(record, modelRun);
  assert(record.execution.status === 'not-run' && record.score === null, 'planned record must not claim a run or score');
  assert(record.modelEvidence.status === 'unknown' && record.modelEvidence.confirmed === null, 'planned record must keep model evidence unknown');
  assert(record.transportEvidence.status === 'unknown' && record.transportEvidence.confirmed === null, 'planned record must keep transport evidence unknown');
  assert(summarizeRecords([record]).meanScore === null, 'summary invented a score from missing evidence');
  const pathRecord = plannedRecord(pathRun, 'path-run');
  validateOrThrow(pathRecord, pathRun);
  assert(pathRecord.experimentId === pathRun.experimentId, 'path record experiment id mismatch');

  const missing = clone(record);
  missing.execution = { ...missing.execution, status: 'succeeded', durationMs: 1200, attempts: 1, firstPass: { completed: true, toolErrors: 0, repairTurns: 0 } };
  const missingMessage = expectThrow(() => validateOrThrow(missing, modelRun), /model evidence/);

  const fakeScore = clone(record);
  fakeScore.score = 4.5;
  expectThrow(() => validateOrThrow(fakeScore, modelRun), /score requires scoreEvidence/);

  const unhashed = clone(record);
  unhashed.modelEvidence = {
    requested: modelRun.model.requested,
    status: 'confirmed',
    confirmed: { served: modelRun.model.requested },
    unknown: [],
    counts: true,
  };
  expectThrow(() => validateOrThrow(unhashed, modelRun), /requires source/);

  const fakeCost = clone(record);
  fakeCost.execution = {
    ...fakeCost.execution,
    status: 'failed',
    durationMs: 1000,
    attempts: 1,
    failure: { stage: 'render', message: 'render failed' },
    costUsd: 0.2,
  };
  expectThrow(() => validateOrThrow(fakeCost, modelRun), /costEvidence/);

  const hidden = clone(record);
  hidden.reasoning = 'internal chain';
  expectThrow(() => validateOrThrow(hidden, modelRun), /hidden reasoning/);

  const tie = clone(record);
  tie.preference = { outcome: 'tie', blindId: null, evidence: null, tieReason: 'equal quality' };
  validateOrThrow(tie, modelRun);

  const badWinner = clone(record);
  badWinner.preference = { outcome: 'winner', blindId: 'b-x', evidence: null, tieReason: null };
  expectThrow(() => validateOrThrow(badWinner, modelRun), /preference winner requires evidence/);

  return `planned evidence stays unknown and separate; rejected missing model evidence (${missingMessage.slice(0, 40)}...), scores/costs without evidence, and hidden reasoning; ties accepted`;
}

function checkRepetition() {
  const empty = buildRepetitionReport({ briefs: ALL_BRIEFS });
  assert(empty.pairs.sameBrandExcluded > 0, 'same-brand required reuse was not excluded');
  assert(empty.planStructural.meanJaccard !== null, 'plan-level structural similarity missing');
  assert(empty.realRenders.layoutPairs.meanEdgeJaccard === null, 'layout similarity was invented without renders');
  assert(empty.realRenders.visualPairs.meanSimilarity === null, 'visual similarity was invented without renders');
  assert(empty.calibration.accuracy === null && empty.calibration.denominator === 0, 'calibration accuracy was invented');

  const document = {
    width: 100, height: 100,
    nodes: [
      { id: 'a', type: 'frame', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', type: 'text', parentId: 'a', x: 8, y: 12, width: 40, height: 20, text: '标题', fontSize: 24 },
      { id: 'c', type: 'text', parentId: 'a', x: 8, y: 40, width: 40, height: 16, text: '正文', fontSize: 14 },
      { id: 'd', type: 'rect', parentId: 'a', x: 8, y: 64, width: 84, height: 2 },
    ],
  };
  const signature = layoutSignature(document);
  assert(signature.status === 'available' && signature.value.nodeCount === 4, 'layout signature failed on a synthetic document');
  assert(layoutSimilarity(signature, signature).value.edgeJaccard === 1, 'identical layout signatures should match');
  assert(layoutSignature(null).status === 'unavailable', 'empty document must be unavailable');

  const hash = '0123456789abcdef';
  assert(visualSimilarity(hash, hash).value.similarity === 1, 'identical synthetic hashes should match');
  assert(visualSimilarity(null, hash).status === 'unavailable', 'visual similarity without hashes must be unavailable');

  const anchor = ALL_BRIEFS[0];
  const sameBrand = ALL_BRIEFS.find(brief => brief.id !== anchor.id && brandKey(brief) === brandKey(anchor));
  const otherBrand = ALL_BRIEFS.find(brief => brief.id !== anchor.id && brandKey(brief) !== brandKey(anchor));
  assert(sameBrand && otherBrand, 'need same-brand and different-brand examples');
  const reviews = [
    { blindId: 'cal-1', calibration: true, briefIds: [anchor.id, otherBrand.id], complete: true, correct: true, evidence: { source: 'human-review', reviewerId: 'r1' } },
    { blindId: 'cal-2', calibration: true, briefIds: [anchor.id, sameBrand.id], complete: true, correct: false, evidence: { source: 'human-review', reviewerId: 'r1' } },
  ];
  const calibrated = buildRepetitionReport({ briefs: ALL_BRIEFS, reviews });
  assert(calibrated.calibration.denominator === 1, `calibration denominator ${calibrated.calibration.denominator} != 1`);
  assert(calibrated.calibration.accuracy === 1 && calibrated.calibration.excluded === 1,
    `calibration accounting wrong: ${JSON.stringify(calibrated.calibration)}`);
  return 'same-brand reuse excluded; plan signatures available; layout/visual/calibration stay null without real renders; calibration denominator counts only eligible completed reviews';
}

function checkCheckpoints() {
  const runs = [...flattenModelRuns(buildModelStudyManifest()), ...flattenPathRuns(buildPathStudyManifest())];
  const knownRunIds = new Set(runs.map(run => run.runId));
  const checkpoint = createCheckpoint({
    runId: runs[0].runId,
    stage: 'first-pass',
    status: 'complete',
    artifacts: [{ kind: 'document', path: 'artifacts/doc.json', sha256: 'a'.repeat(64), bytes: 12 }],
    evidence: { source: 'offline-smoke' },
    producer: { agent: 'smoke' },
  });
  assert(validateCheckpoint(checkpoint, { knownRunIds }).length === 0, 'valid checkpoint rejected');
  const duplicate = mergeCheckpoints([[checkpoint], [checkpoint]], { knownRunIds });
  assert(duplicate.duplicates.length === 1 && duplicate.conflicts.length === 0, 'identical checkpoints should merge idempotently');
  const conflicting = createCheckpoint({
    runId: runs[0].runId,
    stage: 'first-pass',
    status: 'complete',
    artifacts: [{ kind: 'document', path: 'artifacts/doc.json', sha256: 'b'.repeat(64), bytes: 12 }],
    evidence: { source: 'offline-smoke' },
    producer: { agent: 'smoke' },
  });
  const conflict = mergeCheckpoints([[checkpoint], [conflicting]], { knownRunIds });
  assert(conflict.conflicts.length === 1, 'different artifacts for one run/stage must conflict, not overwrite');
  const unknown = createCheckpoint({
    runId: 'unknown-run', stage: 'render', status: 'unavailable', notes: 'no render', producer: { agent: 'smoke' },
  });
  const unknownMerge = mergeCheckpoints([[unknown]], { knownRunIds });
  assert(unknownMerge.rejected.length === 1, 'checkpoint for an unknown run must be rejected');
  return 'checkpoint contract validates hashes and paths; identical merges are idempotent; conflicting or unknown-run checkpoints are rejected';
}

function checkCheckpointIngestion() {
  const runs = [...flattenModelRuns(buildModelStudyManifest()), ...flattenPathRuns(buildPathStudyManifest())];
  const root = mkdtempSync(join(tmpdir(), 'voo-ingest-'));
  try {
    const bytes = Buffer.from('checkpoint-fixture');
    writeFileSync(join(root, 'artifact.bin'), bytes);
    const artifact = { kind: 'render', path: 'artifact.bin', sha256: sha256Bytes(bytes), bytes: bytes.length };
    const base = createCheckpoint({
      runId: runs[0].runId,
      stage: 'render',
      status: 'complete',
      viewport: { w: 1920, h: 1800 },
      source: { kind: 'fidelity-stage' },
      model: { requested: TARGET_MODEL, served: TARGET_MODEL, confirmed: true },
      artifacts: [artifact],
      evidence: { source: 'offline-smoke' },
      producer: { agent: 'smoke' },
    });
    const expected = {
      artifactRoot: root,
      expectedViewport: { w: 1920, h: 1800 },
      expectedSourceKind: 'fidelity-stage',
      expectedStatus: 'complete',
      expectedModel: TARGET_MODEL,
    };
    const accepted = ingestCheckpoint(base, expected);
    assert(accepted.ok, `valid checkpoint rejected: ${accepted.errors.join('; ')}`);
    assert(accepted.countsAsSuccess === true, 'a fully evidenced checkpoint should count once');
    assert(accepted.artifacts[0].verified && accepted.artifacts[0].actualSha256 === artifact.sha256,
      'artifact hash was not verified against the file');

    const badViewport = ingestCheckpoint(base, { ...expected, expectedViewport: { w: 1440, h: 1800 } });
    assert(!badViewport.ok && badViewport.errors.some(error => error.includes('viewport mismatch: 1920x1800 != expected 1440x1800')),
      'viewport mismatch was not rejected');

    const pilot = createCheckpoint({
      ...base,
      status: 'failed',
      viewport: { w: 1440, h: 1800 },
      source: { kind: 'pilot-replay' },
      model: { requested: TARGET_MODEL, served: null, confirmed: false },
      claimsSuccess: false,
      notes: 'pilot timed out',
    });
    const rejected = ingestCheckpoint(pilot, {
      ...expected,
      expectedViewport: { w: 1920, h: 1800 },
      expectedSourceKind: 'keyboard-control',
      expectedStatus: 'complete',
    });
    for (const needle of ['viewport mismatch', 'source mismatch', 'status mismatch', 'model unconfirmed']) {
      assert(rejected.errors.some(error => error.includes(needle)), `pilot rejection missing ${needle}`);
    }
    assert(rejected.countsAsSuccess === false, 'a pilot must never count as success');

    const promoted = createCheckpoint({ ...pilot, status: 'complete' });
    assert(validateCheckpoint(promoted).some(error => error.includes('pilot checkpoint cannot be counted as success')),
      'a pilot checkpoint with complete status must be rejected');

    const badHash = ingestCheckpoint(createCheckpoint({ ...base, artifacts: [{ ...artifact, sha256: 'b'.repeat(64) }] }), expected);
    assert(!badHash.ok && badHash.errors.some(error => error.includes('sha256 mismatch')), 'artifact hash mismatch was not rejected');

    const missing = ingestCheckpoint(createCheckpoint({ ...base, artifacts: [{ ...artifact, path: 'missing.bin' }] }), expected);
    assert(!missing.ok && missing.errors.some(error => error.includes('artifact file is missing')), 'missing artifact was not rejected');

    const product = JSON.parse(readFileSync(resolve(HERE, 'diagnostics/product-card.ingest.json'), 'utf8')).ingest;
    assert(product.expectationMet && product.result.artifacts[0].verified, 'product-card diagnostic record is not verified');
    assert(product.result.countsAsSuccess === false && product.result.diagnosticOnly === true,
      'product-card diagnostic must not count as a benchmark success');
    assert(product.result.artifacts[0].actualSha256 === product.result.artifacts[0].expectedSha256,
      'product-card recorded hash is not reproducible');

    const keyboard = JSON.parse(readFileSync(resolve(HERE, 'diagnostics/keyboard-pilot.ingest.json'), 'utf8')).ingest;
    assert(keyboard.expectationMet && keyboard.result.countsAsSuccess === false, 'pilot diagnostic record must not be a success');
    for (const needle of ['viewport mismatch: 1440x1800 != expected 1920x1800', 'source mismatch', 'status mismatch', 'model unconfirmed']) {
      assert(keyboard.result.errors.some(error => error.includes(needle)), `recorded pilot evidence missing ${needle}`);
    }
    return 'artifact hashes verified against real files; 1440x1800 pilot rejected for viewport, source, status and model; no pilot counts as success; product-card render recorded as diagnostic only';
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function checkOfflineBoundary() {
  assertOfflineArgs(['--smoke']);
  expectThrow(() => assertOfflineArgs(['--live']), /offline/);
  expectThrow(() => assertOfflineArgs(['--api-key=sk-test']), /offline/);
  expectThrow(() => assertOfflineArgs(['--workspace=new']), /offline/);
  const allowedBuiltins = new Set(['node:crypto', 'node:fs', 'node:path', 'node:url', 'node:os', 'node:util', 'node:assert', 'node:test']);
  for (const file of readdirSync(HERE).filter(name => name.endsWith('.mjs'))) {
    const source = readFileSync(resolve(HERE, file), 'utf8');
    for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      if (specifier.startsWith('node:')) {
        assert(allowedBuiltins.has(specifier), `${file}: builtin ${specifier} is not allowed`);
      } else {
        assert(specifier.startsWith('./'), `${file}: only local experiment imports are allowed, got ${specifier}`);
        const target = resolve(HERE, specifier);
        assert(!relative(HERE, target).startsWith('..'), `${file}: import escapes the experiment directory: ${specifier}`);
      }
    }
    assert(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|execSync|spawnSync|execFileSync)\s*\(/.test(source),
      `${file}: network or process execution call found`);
  }
  return 'CLI rejects live/model/credential/workspace flags; every import stays inside the experiment directory; no network or process execution calls';
}

function checkNoExternalInference() {
  const manifest = buildModelStudyManifest();
  const pathManifest = buildPathStudyManifest();
  for (const run of [...flattenModelRuns(manifest), ...flattenPathRuns(pathManifest)]) {
    assert(run.render.artifacts.status === 'unavailable', `${run.runId}: offline plan claimed a render`);
    assert(run.render.artifacts.sha256 === null, `${run.runId}: offline plan claimed an artifact hash`);
  }
  const records = flattenModelRuns(manifest).map(run => plannedRecord(run));
  assert(records.every(record => record.execution.status === 'not-run'), 'offline records must all be not-run');
  assert(summarizeRecords(records).meanScore === null, 'offline records must not produce a mean score');
  return 'no planned run claims a render artifact or score; all offline records are not-run with unknown evidence';
}

// ── runner ────────────────────────────────────────────────────────────────

function check(id, fn) {
  try {
    return { id, ok: true, detail: fn() };
  } catch (error) {
    return { id, ok: false, detail: error.message };
  }
}

export function runSmoke() {
  const checks = [
    check('brief-catalog', checkBriefCatalog),
    check('multilingual', checkMultilingual),
    check('required-briefs', checkRequiredBriefs),
    check('keyboard-control', checkKeyboardControl),
    check('pilot-evidence', checkPilotEvidence),
    check('creative-policy', checkCreativePolicy),
    check('prompts-and-lock', checkPromptsAndLock),
    check('model-manifest', checkModelManifest),
    check('blinding', checkBlinding),
    check('path-manifest', checkPathManifest),
    check('evidence', checkEvidence),
    check('repetition-and-calibration', checkRepetition),
    check('checkpoints', checkCheckpoints),
    check('checkpoint-ingestion', checkCheckpointIngestion),
    check('offline-boundary', checkOfflineBoundary),
    check('no-external-inference', checkNoExternalInference),
  ];
  return {
    ok: checks.every(item => item.ok),
    experimentId: EXPERIMENT_ID,
    briefs: { core: CORE_BRIEFS.length, extra: EXTRA_BRIEFS.length, all: ALL_BRIEFS.length },
    plannedRuns: {
      modelStudy: flattenModelRuns(buildModelStudyManifest()).length,
      pathStudy: flattenPathRuns(buildPathStudyManifest()).length,
    },
    checks,
  };
}
