/**
 * The motion playhead shared by the timeline and the inspector's keyframe
 * diamonds. The engine owns the previewed document; this tiny store mirrors
 * only the current time so React controls can follow playback without
 * subscribing to the whole renderer.
 */
import { useSyncExternalStore } from "react";

let current = 0;
const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getSnapshot = () => current;
const getServerSnapshot = () => 0;

export function setMotionPlayhead(seconds) {
  const next = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

export function getMotionPlayhead() {
  return current;
}

export function useMotionPlayhead() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export const motionPlayheadStore = { subscribe, getSnapshot, getServerSnapshot };
