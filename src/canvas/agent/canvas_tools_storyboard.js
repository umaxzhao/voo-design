/**
 * Agent access to the open Storyboard: split, trim, reorder, ripple delete,
 * transitions, subtitle windows and per-shot audio. The live bridge is owned by
 * the Storyboard panel so edits land in the same state and history as the UI.
 */
import { validateStoryboardOperation } from "../storyboard/storyboard_operations.js";

const OPERATION_PROPERTIES = {
  op: {
    type: "string",
    enum: ["read", "add", "split", "trim", "move", "ripple_delete", "transition", "subtitle", "audio", "caption", "undo", "redo", "export"],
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
};

const DESCRIPTION =
  "Edit the Storyboard that is currently open in the editor. Operations: read, add a shot (optionally with a video URL), split at a source time, trim in/out, move a shot, ripple delete, set a transition, set the subtitle window, set volume/mute/fades, change caption text, undo or redo, export. Returns the current shots, SRT and history availability. Use this when the user asks to change shots, order, trims, transitions, subtitles or clip audio; all edits use the Storyboard's own undo history.";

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

export async function editStoryboard(args = {}) {
  const invalid = validateStoryboardOperation(args);
  if (invalid) invalidArgs(invalid);
  const bridge = globalThis.window?.__vooStoryboard;
  if (!bridge?.edit) {
    throw Object.assign(
      new Error("STORYBOARD_NOT_OPEN: open a Storyboard panel first"),
      { code: "STORYBOARD_NOT_OPEN" },
    );
  }
  const result = await bridge.edit(args);
  return { ok: true, ...result };
}

export const STORYBOARD_TOOL_EXECUTORS = Object.freeze({
  storyboard_edit: editStoryboard,
  clip_edit: editStoryboard,
});
