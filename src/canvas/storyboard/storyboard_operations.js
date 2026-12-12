/**
 * One validated Storyboard edit, shared by the UI, the agent tool and tests.
 * Every operation returns the same shot array shape the renderer consumes.
 */
import {
  moveStoryboardShot,
  normalizeShot,
  rippleDeleteStoryboardShot,
  splitStoryboardShot,
  trimStoryboardShot,
} from "./storyboard_model.js";

export const STORYBOARD_OPERATIONS = Object.freeze([
  "read", "add", "split", "trim", "move", "ripple_delete", "transition",
  "subtitle", "audio", "caption", "undo", "redo", "export",
]);

const isIndex = (value) => Number.isInteger(value) && value >= 0;
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

/** Returns a stable error code, or null when the operation is valid. */
export function validateStoryboardOperation(operation) {
  if (!operation || typeof operation !== "object") return "operationRequired";
  if (!STORYBOARD_OPERATIONS.includes(operation.op)) return "unsupportedOperation";
  const needsIndex = !["read", "add", "undo", "redo", "move", "export"].includes(operation.op);
  if (needsIndex && !isIndex(operation.index)) return "invalidIndex";
  if (operation.op === "add" && operation.videoUrl !== undefined) {
    if (typeof operation.videoUrl !== "string" || !operation.videoUrl.trim()) return "invalidVideoUrl";
    if (!(isFiniteNumber(operation.duration) && operation.duration > 0)) return "invalidDuration";
  }
  if (operation.op === "split" && !(isFiniteNumber(operation.time) && operation.time > 0)) return "invalidTime";
  if (operation.op === "trim") {
    if (!["inPoint", "outPoint"].some((key) => operation[key] !== undefined)) return "invalidTrim";
    if (["inPoint", "outPoint"].some((key) => operation[key] !== undefined && !isFiniteNumber(operation[key]))) return "invalidTrim";
  }
  if (operation.op === "move" && (!isIndex(operation.from) || !isIndex(operation.to))) return "invalidMove";
  if (operation.op === "transition") {
    if (!["none", "dissolve"].includes(operation.type)) return "invalidTransition";
    if (operation.duration !== undefined && !(isFiniteNumber(operation.duration) && operation.duration >= 0)) return "invalidDuration";
  }
  if (operation.op === "subtitle") {
    if (!["subtitleIn", "subtitleOut"].some((key) => operation[key] !== undefined)) return "invalidSubtitle";
    if (["subtitleIn", "subtitleOut"].some((key) => operation[key] !== undefined && !(isFiniteNumber(operation[key]) && operation[key] >= 0))) return "invalidSubtitle";
  }
  if (operation.op === "audio") {
    if (operation.volume !== undefined && !(isFiniteNumber(operation.volume) && operation.volume >= 0 && operation.volume <= 1)) return "invalidVolume";
    if (operation.fadeIn !== undefined && !(isFiniteNumber(operation.fadeIn) && operation.fadeIn >= 0)) return "invalidFade";
    if (operation.fadeOut !== undefined && !(isFiniteNumber(operation.fadeOut) && operation.fadeOut >= 0)) return "invalidFade";
  }
  if (operation.op === "caption" && typeof operation.text !== "string") return "invalidCaption";
  return null;
}

/** The first shot may be added to an empty board; every other op needs shots. */
export function canRunStoryboardOperation(shots, operation) {
  if (operation?.op === "read" || operation?.op === "add") return true;
  return (shots ?? []).length > 0;
}

/** Apply one operation without touching React state or history. */
export function applyStoryboardOperation(shots, operation) {
  if (validateStoryboardOperation(operation)) return shots;
  const list = shots ?? [];
  switch (operation.op) {
    case "add":
      return [
        ...list,
        normalizeShot({
          id: `added-${Date.now()}-${list.length}`,
          duration: operation.duration ?? 1,
          captionText: operation.text ?? "",
          videoAsset: operation.videoUrl
            ? {
                url: operation.videoUrl,
                duration: operation.duration,
                width: operation.width ?? null,
                height: operation.height ?? null,
              }
            : null,
          state: operation.videoUrl ? "generated" : "draft",
        }),
      ];
    case "split":
      return splitStoryboardShot(list, operation.index, operation.time);
    case "trim":
      return trimStoryboardShot(list, operation.index, {
        inPoint: operation.inPoint,
        outPoint: operation.outPoint,
      });
    case "move":
      return moveStoryboardShot(list, operation.from, operation.to);
    case "ripple_delete":
      return rippleDeleteStoryboardShot(list, operation.index);
    case "transition":
      return list.map((shot, index) =>
        index === operation.index
          ? {
              ...shot,
              transitionIn: operation.type === "dissolve" ? "dissolve" : "none",
              transitionDuration:
                operation.type === "dissolve"
                  ? Math.max(0, operation.duration ?? shot.transitionDuration ?? 0.2)
                  : 0,
            }
          : shot,
      );
    case "subtitle":
      return list.map((shot, index) =>
        index === operation.index
          ? {
              ...shot,
              ...(operation.subtitleIn !== undefined ? { subtitleIn: operation.subtitleIn } : {}),
              ...(operation.subtitleOut !== undefined ? { subtitleOut: operation.subtitleOut } : {}),
            }
          : shot,
      );
    case "audio":
      return list.map((shot, index) =>
        index === operation.index
          ? {
              ...shot,
              ...(operation.volume !== undefined ? { volume: operation.volume } : {}),
              ...(operation.muted !== undefined ? { muted: Boolean(operation.muted) } : {}),
              ...(operation.fadeIn !== undefined ? { fadeIn: operation.fadeIn } : {}),
              ...(operation.fadeOut !== undefined ? { fadeOut: operation.fadeOut } : {}),
            }
          : shot,
      );
    case "caption":
      return list.map((shot, index) =>
        index === operation.index ? { ...shot, captionText: operation.text } : shot,
      );
    default:
      return list;
  }
}
