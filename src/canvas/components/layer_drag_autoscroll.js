/** Scroll step for a drag near a list edge: negative up, positive down. */
export function autoScrollDelta({ pointerY, top, bottom, edge = 28, step = 10 }) {
  if (pointerY < top + edge) return -step;
  if (pointerY > bottom - edge) return step;
  return 0;
}
