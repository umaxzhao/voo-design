/** Below this on-screen span the eight resize handles would overlap. */
export const MIN_HANDLE_SPAN = 36;

/**
 * Largest on-screen extent of the painted handle points, in CSS px. The
 * handles sit on the snapped frame centrelines, so a square selection's
 * painted span is its size minus a pixel; measure the node extent itself
 * (the points are the rect bounds) for the threshold instead.
 */
export function selectionHandleSpan(points) {
  if (!points?.length) return Infinity;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  );
}

/** Whether the handle set is large enough to paint and to hit. */
export function selectionHandlesVisible(points) {
  const span = selectionHandleSpan(points);
  // Unmeasurable coordinates must not block non-corner affordances (image
  // edge crop works in local space); the corner matcher itself rejects them.
  return !Number.isFinite(span) || span >= MIN_HANDLE_SPAN;
}
