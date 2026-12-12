/**
 * Deterministic manifests.
 *
 * Model study: 40 briefs x A/B/C = 120 planned runs, paired by brief.
 * Path study: 50 briefs x 3 paths = 150 planned runs, paired by brief, with
 * identical brief/assets/fonts/viewport/budget inputs across paths.
 *
 * No run is deduplicated unless every input in runInputKey matches.
 */
import { canonicalJson, seededPermutation, sha256 } from './canon.mjs';
import {
  ARM_IDS, ARMS, BASELINE_MODEL, BUDGET, EXPECTED, EXPERIMENT_ID, EXPERIMENT_SEED,
  EXPERIMENT_VERSION, TARGET_MODEL,
} from './config.mjs';
import { BRIEFS, BRIEF_BY_ID, KEYBOARD_CONTROL_BRIEF } from './briefs.mjs';
import { creativePolicy } from './policy.mjs';
import { PROMPT_VERSION, baselinePrompt, buildPrompt } from './prompts.mjs';
import {
  KEYBOARD_CONTROL_STUDY_ID, PATH_STUDY_ID, PATH_STUDY_VERSION, PATH_STUDY_BRIEFS, PATH_PROMPT_VERSION, PATHS,
  TOOL_SCHEMA_VERSION, pathPrompt, pathStudyInputs, toolSchemaHash,
} from './tool-schemas.mjs';

export const MODEL_MANIFEST_SCHEMA = 'voo.design-bench.experiment.model-manifest.v1';
export const PATH_MANIFEST_SCHEMA = 'voo.design-bench.experiment.path-manifest.v1';
export const KEYBOARD_CONTROL_SCHEMA = 'voo.design-bench.experiment.keyboard-control.v1';
export const EVALUATION_PACKET_SCHEMA = 'voo.design-bench.experiment.evaluation-packet.v1';
export const BLIND_MAP_SCHEMA = 'voo.design-bench.experiment.blind-map.v1';

export const blindIdFor = (experimentId, runId) => `b-${sha256(`${experimentId}:blind:${runId}`).slice(0, 12)}`;
export const pairIdFor = (prefix, index, briefId) => `${prefix}-${String(index + 1).padStart(3, '0')}-${briefId}`;

const unavailableRender = () => ({
  status: 'unavailable',
  reason: 'offline plan produces no real renders',
  path: null,
  sha256: null,
});

function modelRun(brief, arm, pairId, slot) {
  const policy = arm.creativePolicy ? creativePolicy(brief, EXPERIMENT_SEED) : null;
  const prompt = buildPrompt(brief, { ...arm, policy });
  const runId = `m-${sha256(`${EXPERIMENT_ID}:${brief.id}:${arm.id}`).slice(0, 16)}`;
  return {
    runId,
    pairId,
    slot,
    briefId: brief.id,
    category: brief.category,
    arm: arm.id,
    armName: arm.name,
    model: {
      requested: arm.model,
      exactTarget: arm.model === TARGET_MODEL,
      baseline: arm.model === BASELINE_MODEL,
    },
    transport: { requested: arm.transport },
    prompt: {
      version: PROMPT_VERSION,
      variant: arm.promptVariant,
      sha256: sha256(prompt),
      length: prompt.length,
    },
    policy: policy ? {
      version: policy.version,
      selectedIndex: policy.selectedIndex,
      selected: policy.selected,
      candidates: policy.candidates,
      renders: policy.renders,
      styleKit: policy.styleKit,
      preservedConstraints: policy.preservedConstraints,
      selectionHash: policy.selectionHash,
    } : null,
    budget: BUDGET,
    render: { planned: 1, mode: 'single', artifacts: unavailableRender() },
    blindId: blindIdFor(EXPERIMENT_ID, runId),
  };
}

export function buildModelStudyManifest() {
  const pairs = BRIEFS.map((brief, index) => {
    const pairId = pairIdFor('pair', index, brief.id);
    const armOrder = seededPermutation(ARM_IDS, `${EXPERIMENT_SEED}:${brief.id}:arms`);
    return {
      pairId,
      briefId: brief.id,
      category: brief.category,
      armOrder,
      runs: armOrder.map((armId, slot) => modelRun(brief, ARMS.find(arm => arm.id === armId), pairId, slot)),
    };
  });
  const runs = pairs.flatMap(pair => pair.runs);
  if (runs.length !== EXPECTED.runs) throw new Error(`Model study planned ${runs.length} runs, expected ${EXPECTED.runs}`);
  return {
    schema: MODEL_MANIFEST_SCHEMA,
    experimentId: EXPERIMENT_ID,
    version: EXPERIMENT_VERSION,
    seed: EXPERIMENT_SEED,
    kind: 'model-study',
    model: { baseline: BASELINE_MODEL, target: TARGET_MODEL },
    transport: ARMS[0].transport,
    arms: ARMS,
    budget: BUDGET,
    briefCount: BRIEFS.length,
    pairCount: pairs.length,
    runCount: runs.length,
    pairs,
  };
}

export function flattenModelRuns(manifest) {
  return manifest.pairs.flatMap(pair => pair.runs);
}

export function modelEvaluationPacket(manifest) {
  return {
    schema: EVALUATION_PACKET_SCHEMA,
    experimentId: manifest.experimentId,
    version: manifest.version,
    seed: manifest.seed,
    pairs: manifest.pairs.map(pair => {
      const brief = BRIEF_BY_ID[pair.briefId];
      const ordered = seededPermutation(pair.runs, `${manifest.seed}:${pair.pairId}:blind`);
      return {
        pairId: pair.pairId,
        briefId: pair.briefId,
        briefTitle: brief.title,
        category: brief.category,
        deliverable: brief.deliverable,
        languages: brief.languages,
        items: ordered.map((run, index) => ({
          slot: index + 1,
          blindId: run.blindId,
          artifact: `${run.blindId}/output`,
        })),
      };
    }),
  };
}

export function modelBlindMap(manifest) {
  return {
    schema: BLIND_MAP_SCHEMA,
    experimentId: manifest.experimentId,
    sealed: true,
    note: 'Analysis only. Do not show this mapping to reviewers.',
    entries: flattenModelRuns(manifest).map(run => ({
      blindId: run.blindId,
      runId: run.runId,
      pairId: run.pairId,
      briefId: run.briefId,
      arm: run.arm,
    })),
  };
}

/** Complete input identity. Two runs may collapse only when this matches. */
export function runInputKey(run) {
  return sha256(canonicalJson({
    briefId: run.briefId,
    promptSha256: run.prompt.sha256,
    assetsSha256: run.inputs.assetsSha256,
    fontsSha256: run.inputs.fontsSha256,
    viewportSha256: run.inputs.viewportSha256,
    budgetSha256: run.inputs.budgetSha256,
    toolSchemaSha256: run.toolSchema.sha256,
  }));
}

export function dedupeRuns(runs) {
  const groups = new Map();
  for (const run of runs) {
    const key = runInputKey(run);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  }
  const unique = [];
  const collapsed = [];
  for (const [inputKey, group] of groups) {
    const [kept, ...rest] = group;
    unique.push({
      ...kept,
      dedup: { inputKey, collapsedRunIds: rest.map(run => run.runId) },
    });
    if (rest.length) collapsed.push({ inputKey, kept: kept.runId, dropped: rest.map(run => run.runId) });
  }
  return { runs: unique, inputCount: runs.length, uniqueCount: unique.length, collapsed };
}

function pathRun(brief, path, pairId, slot, studyId = PATH_STUDY_ID) {
  const inputs = pathStudyInputs(brief);
  const prompt = pathPrompt(brief, path);
  const runId = `p-${sha256(`${studyId}:${brief.id}:${path.id}`).slice(0, 16)}`;
  return {
    runId,
    pairId,
    slot,
    briefId: brief.id,
    category: brief.category,
    path: path.id,
    pathName: path.name,
    experimentId: path.experimentId,
    model: { requested: path.model, exactTarget: path.model === TARGET_MODEL },
    transport: { requested: path.transport },
    toolSchema: {
      version: TOOL_SCHEMA_VERSION,
      sha256: toolSchemaHash(path),
      tools: path.tools.map(item => item.name),
    },
    prompt: {
      version: PATH_PROMPT_VERSION,
      sha256: sha256(prompt),
      baseSha256: sha256(baselinePrompt(brief)),
      length: prompt.length,
    },
    inputs,
    budget: BUDGET,
    render: { planned: 1, artifacts: unavailableRender() },
    blindId: blindIdFor(studyId, runId),
  };
}

export function buildPathStudyManifest() {
  const pairs = PATH_STUDY_BRIEFS.map((brief, index) => {
    const pairId = pairIdFor('path-pair', index, brief.id);
    const pathOrder = seededPermutation(PATHS.map(path => path.id), `${EXPERIMENT_SEED}:${brief.id}:paths`);
    return {
      pairId,
      briefId: brief.id,
      category: brief.category,
      pathOrder,
      inputs: pathStudyInputs(brief),
      runs: pathOrder.map((pathId, slot) => pathRun(brief, PATHS.find(path => path.id === pathId), pairId, slot)),
    };
  });
  const planned = pairs.flatMap(pair => pair.runs);
  const dedup = dedupeRuns(planned);
  return {
    schema: PATH_MANIFEST_SCHEMA,
    pathStudyId: PATH_STUDY_ID,
    version: PATH_STUDY_VERSION,
    seed: EXPERIMENT_SEED,
    kind: 'path-study',
    model: { requested: TARGET_MODEL, exact: true },
    transport: PATHS[0].transport,
    paths: PATHS.map(path => ({
      id: path.id,
      experimentId: path.experimentId,
      name: path.name,
      toolCount: path.tools.length,
      toolSchemaSha256: toolSchemaHash(path),
    })),
    budget: BUDGET,
    briefCount: PATH_STUDY_BRIEFS.length,
    pairCount: pairs.length,
    plannedRuns: planned.length,
    dedup: {
      inputCount: dedup.inputCount,
      uniqueCount: dedup.uniqueCount,
      collapsed: dedup.collapsed,
    },
    pairs,
  };
}

export function flattenPathRuns(manifest) {
  return manifest.pairs.flatMap(pair => pair.runs);
}

/** Dedicated keyboard control: one frozen brief reused verbatim on all three
 * paths. It is deliberately separate from the 50-brief path study. */
export function buildKeyboardControlManifest() {
  const brief = KEYBOARD_CONTROL_BRIEF;
  const inputs = pathStudyInputs(brief);
  const pathOrder = seededPermutation(PATHS.map(path => path.id), `${EXPERIMENT_SEED}:${brief.id}:paths`);
  const runs = pathOrder.map((pathId, slot) =>
    pathRun(brief, PATHS.find(path => path.id === pathId), 'keyboard-control', slot, KEYBOARD_CONTROL_STUDY_ID));
  const dedup = dedupeRuns(runs);
  return {
    schema: KEYBOARD_CONTROL_SCHEMA,
    keyboardControlId: KEYBOARD_CONTROL_STUDY_ID,
    kind: 'keyboard-control',
    source: brief.source,
    briefId: brief.id,
    briefPromptSha256: sha256(brief.brief),
    briefSha256: inputs.briefSha256,
    frame: brief.deliverable.frame,
    model: { requested: TARGET_MODEL, exact: true },
    transport: PATHS[0].transport,
    budget: BUDGET,
    pathOrder,
    pairCount: 1,
    plannedRuns: runs.length,
    dedup: {
      inputCount: dedup.inputCount,
      uniqueCount: dedup.uniqueCount,
      collapsed: dedup.collapsed,
    },
    runs,
  };
}

export function flattenKeyboardRuns(manifest) {
  return manifest.runs;
}

export function pathEvaluationPacket(manifest) {
  return {
    schema: EVALUATION_PACKET_SCHEMA,
    pathStudyId: manifest.pathStudyId,
    version: manifest.version,
    seed: manifest.seed,
    pairs: manifest.pairs.map(pair => {
      const brief = BRIEF_BY_ID[pair.briefId];
      const ordered = seededPermutation(pair.runs, `${manifest.seed}:${pair.pairId}:blind`);
      return {
        pairId: pair.pairId,
        briefId: pair.briefId,
        briefTitle: brief.title,
        category: brief.category,
        deliverable: brief.deliverable,
        languages: brief.languages,
        items: ordered.map((run, index) => ({
          slot: index + 1,
          blindId: run.blindId,
          artifact: `${run.blindId}/output`,
        })),
      };
    }),
  };
}

export function pathBlindMap(manifest) {
  return {
    schema: BLIND_MAP_SCHEMA,
    pathStudyId: manifest.pathStudyId,
    sealed: true,
    note: 'Analysis only. Do not show this mapping to reviewers.',
    entries: flattenPathRuns(manifest).map(run => ({
      blindId: run.blindId,
      runId: run.runId,
      pairId: run.pairId,
      briefId: run.briefId,
      path: run.path,
      experimentId: run.experimentId,
    })),
  };
}
