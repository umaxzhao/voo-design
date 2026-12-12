/**
 * Agent access to the open Storyboard: split, trim, reorder, ripple delete,
 * transitions, subtitle windows and per-shot audio. The live bridge is owned by
 * the Storyboard panel so edits land in the same state and history as the UI.
 */
import { validateStoryboardOperation } from "../storyboard/storyboard_operations.js";
import {
  STORYBOARD_PLANNING_GUIDANCE,
  buildStoryboardPlan,
  compareGeneratedShots,
  normalizeAspectRatio,
  reviseStoryboardPlan,
} from "./storyboard_planning.js";

const OPERATION_PROPERTIES = {
  op: {
    type: "string",
    enum: ["read", "add", "split", "trim", "move", "ripple_delete", "transition", "subtitle", "audio", "caption", "undo", "redo", "export", "plan", "revise", "postcheck"],
  },
  index: { type: "integer", description: "Shot index (0-based)." },
  time: { type: "number", description: "Source time for split, in seconds." },
  inPoint: { type: "number" },
  outPoint: { type: "number" },
  from: { type: "integer" },
  to: { type: "integer" },
  type: { type: "string", enum: ["none", "dissolve"] },
  duration: { type: "number" },
  subtitleIn: { type: "number" },
  subtitleOut: { type: "number" },
  volume: { type: "number" },
  muted: { type: "boolean" },
  fadeIn: { type: "number" },
  fadeOut: { type: "number" },
  text: { type: "string" },
  videoUrl: { type: "string", description: "For add: a playable video URL for the new shot." },
  width: { type: "number" },
  height: { type: "number" },
  target: { type: "string", description: "Stable shot id for a targeted edit; resolved to its current index." },
  brief: { type: "string" },
  aspectRatio: { type: "string", enum: ["16:9", "9:16", "1:1", "4:3", "21:9"] },
  totalSeconds: { type: "number" },
  style: { type: "string" },
  mode: { type: "string", enum: ["llm_animation", "video_model"] },
  shots: { type: "array", items: { type: "object" } },
  references: { type: "array", items: { type: "string" } },
  continuity: { type: "array", items: { type: "string" } },
  plan: { type: "object" },
  capabilities: { type: "object" },
  observations: { type: "object" },
  durationTolerance: { type: "number" },
  subject: { type: "string" },
  framing: { type: "string" },
  brand: { type: "string" },
  motion: { type: "string" },
  objects: { type: "array", items: { type: "string" } },
};

const DESCRIPTION =
  "Edit the Storyboard that is currently open in the editor. Operations: read, add a shot (optionally with a video URL), split at a source time, trim in/out, move a shot, ripple delete, set a transition, set the subtitle window, set volume/mute/fades, change caption text, undo or redo, export. Returns the current shots, SRT and history availability. Use this when the user asks to change shots, order, trims, transitions, subtitles or clip audio; all edits use the Storyboard's own undo history." +
  " Planning: " +
  STORYBOARD_PLANNING_GUIDANCE;

const PLANNING_OPERATIONS = new Set(["plan", "revise", "postcheck"]);
const TARGETED_OPERATIONS = new Set(["split", "trim", "transition", "subtitle", "audio", "caption", "ripple_delete", "move"]);

function schema(name) {
  const alias = name === "clip_edit";
  return {
    type: "function",
    function: {
      name,
      description: alias
        ? `${DESCRIPTION} This is the clip-level alias of storyboard_edit; prefer storyboard_edit when both are available.`
        : DESCRIPTION,
      parameters: {
        type: "object",
        properties: OPERATION_PROPERTIES,
        required: ["op"],
      },
    },
  };
}

export const STORYBOARD_TOOL_SCHEMAS = Object.freeze([
  schema("storyboard_edit"),
  schema("clip_edit"),
]);

function invalidArgs(message) {
  throw Object.assign(new Error(`ARGS_INVALID: ${message}`), { code: "ARGS_INVALID" });
}

function storyboardBridge() {
  const bridge = globalThis.window?.__vooStoryboard;
  if (!bridge?.edit) {
    throw Object.assign(
      new Error("STORYBOARD_NOT_OPEN: open a Storyboard panel first"),
      { code: "STORYBOARD_NOT_OPEN" },
    );
  }
  return bridge;
}

function findShotIndex(shots, id) {
  return (shots ?? []).findIndex((shot) => shot?.id === id);
}

/** Resolve a stable shot id to the index the bridge operations use. */
async function resolveShotTarget(bridge, args) {
  if (!args.target || !TARGETED_OPERATIONS.has(args.op)) return args;
  const board = await bridge.edit({ op: "read" });
  const index = findShotIndex(board?.shots, args.target);
  if (index < 0) {
    throw Object.assign(new Error(`SHOT_NOT_FOUND: ${args.target}`), { code: "SHOT_NOT_FOUND" });
  }
  const operation = { ...args };
  delete operation.target;
  if (operation.op === "move") {
    operation.from = index;
    if (typeof operation.to === "string") {
      const to = findShotIndex(board?.shots, operation.to);
      if (to < 0) {
        throw Object.assign(new Error(`SHOT_NOT_FOUND: ${operation.to}`), { code: "SHOT_NOT_FOUND" });
      }
      operation.to = to;
    }
  } else {
    operation.index = index;
  }
  return operation;
}

/** Planning and post-check never submit a paid job. */
async function runPlanningOperation(args) {
  if (args.op === "plan") {
    return { ok: true, ...buildStoryboardPlan(args) };
  }
  if (args.op === "revise") {
    const plan = args.plan?.shots ? args.plan : buildStoryboardPlan(args);
    return { ok: true, ...reviseStoryboardPlan(plan, args) };
  }
  const bridge = storyboardBridge();
  const board = await bridge.edit({ op: "read" });
  const plan = args.plan?.shots
    ? args.plan
    : {
        aspectRatio: normalizeAspectRatio(args.aspectRatio ?? board?.output?.aspect),
        mode: board?.mode ?? null,
        shots: (board?.shots ?? []).map((shot) => ({ id: shot.id, duration: shot.duration })),
      };
  const generated = (board?.shots ?? []).map((shot) => ({
    id: shot.id,
    duration: shot.duration,
    hasVideo: Boolean(shot.hasVideo),
    thumbnail: Boolean(shot.thumbnail),
    state: shot.state,
    versionHash: shot.versionHash ?? null,
    approval: shot.approval ?? null,
    durationSource: shot.hasVideo ? "clip" : "plan",
  }));
  return {
    ok: true,
    boardId: board?.boardId ?? null,
    mode: board?.mode ?? null,
    ...compareGeneratedShots({
      plan,
      generated,
      capabilities: args.capabilities ?? bridge.capabilities ?? {},
      observations: args.observations ?? {},
      durationTolerance: args.durationTolerance,
    }),
  };
}

export async function editStoryboard(args = {}) {
  if (PLANNING_OPERATIONS.has(args.op)) return runPlanningOperation(args);
  const bridge = storyboardBridge();
  const operation = await resolveShotTarget(bridge, args);
  const invalid = validateStoryboardOperation(operation);
  if (invalid) invalidArgs(invalid);
  const result = await bridge.edit(operation);
  return { ok: true, ...result };
}

export const STORYBOARD_TOOL_EXECUTORS = Object.freeze({
  storyboard_edit: editStoryboard,
  clip_edit: editStoryboard,
});
