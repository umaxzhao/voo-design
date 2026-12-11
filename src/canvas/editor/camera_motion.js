/**
 * Continuous camera motion versus a settled view.
 *
 * Pan and zoom arrive as a stream of camera writes; the artwork is only
 * "moving" while that stream keeps going. The Skia paint reads this to drop
 * sub-pixel layers during the gesture and repaints exactly once it settles,
 * so a still frame always matches a paint that never used the shortcut.
 *
 * This module never touches the camera itself: it only remembers when the
 * last change happened and tells listeners when the stream went quiet.
 */
export const CAMERA_SETTLE_MS = 260;

let timer = null;
const listeners = new Set();

function settle() {
  timer = null;
  for (const listener of [...listeners]) listener();
}

/** Record one camera write and (re)arm the settle timer. */
export function markCameraMotion() {
  if (typeof setTimeout !== "function") return;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(settle, CAMERA_SETTLE_MS);
}

/** True from the first camera write until the stream has been quiet for the settle delay. */
export function isCameraMoving() {
  return timer !== null;
}

/** Called once after the camera settles; returns the unsubscribe function. */
export function subscribeCameraSettled(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test seam: forget a pending settle without notifying listeners. */
export function resetCameraMotion() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}
