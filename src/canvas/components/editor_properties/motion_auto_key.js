import { useSyncExternalStore } from "react";
import { changeMotionKeyframe, getMotionTimeline, MOTION_PROPERTIES } from "../../editor/scene-motion.js";
import { getMotionPlayhead } from "./motion_playhead.js";

const STORAGE_KEY = "voo.motionAutoKey";
let enabled =
  typeof globalThis.localStorage?.getItem === "function"
    ? globalThis.localStorage.getItem(STORAGE_KEY) === "1"
    : false;
const listeners = new Set();
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function isAutoKeyEnabled() {
  return enabled;
}

export function setAutoKeyEnabled(next) {
  enabled = Boolean(next);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Storage can be unavailable in private or embedded contexts.
  }
  for (const listener of listeners) listener();
}

export function useAutoKeyEnabled() {
  return useSyncExternalStore(subscribe, isAutoKeyEnabled, () => false);
}

/**
 * Add the motion properties in `patch` as keyframes at the playhead before the
 * ordinary node update lands, so one gesture stays one history step.
 */
export function applyAutoKeyframes(engine, nodeId, patch) {
  if (!enabled || !engine || !nodeId || !patch) return patch;
  const doc = engine.getDocument?.();
  const node = doc?.nodes?.find((item) => item.id === nodeId);
  if (!node) return patch;
  const { fps } = getMotionTimeline(doc);
  const time = engine.getMotionPreviewTime?.() ?? getMotionPlayhead();
  const at = Math.max(0, Math.round(time * fps) / fps);
  let animations = node.animations;
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (!MOTION_PROPERTIES.includes(key) || typeof value !== "number") continue;
    const nextDoc = changeMotionKeyframe(
      { ...doc, nodes: [{ ...node, animations }] },
      nodeId,
      key,
      at,
      value,
    );
    const nextAnimations = nextDoc.nodes[0]?.animations;
    if (nextAnimations && nextAnimations !== animations) {
      animations = nextAnimations;
      changed = true;
    }
  }
  return changed ? { ...patch, animations } : patch;
}
