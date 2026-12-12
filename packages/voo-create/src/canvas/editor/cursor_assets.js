// Both transform glyphs use a 24 CSS pixel viewport and the same stroke weight.
// The curved double arrow is drawn for the top-right corner.
const RESIZE = "M3 12H21 M6 9L3 12L6 15 M18 9L21 12L18 15";
const ROTATE = "M5 7H7A10 10 0 0 1 17 17V19 M8 4L5 7L8 10 M14 16L17 19L20 16";
const resizeCursors = new Map();
const rotationCursors = new Map();

function transformCursor(cache, path, angle, fallback) {
  if (!cache.has(angle)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${angle} 12 12)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${path}" stroke="white" stroke-width="3"/><path d="${path}" stroke="black" stroke-width="1.25"/></g></svg>`;
    cache.set(angle, `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, ${fallback}`);
  }
  return cache.get(angle);
}

function normalizedDegrees(angle, period) {
  if (!Number.isFinite(angle)) throw new TypeError("Cursor angle must be finite");
  return ((Math.round(angle) % period) + period) % period;
}

export function rotateCursorForAngle(angle) {
  return transformCursor(rotationCursors, ROTATE, normalizedDegrees(angle, 360), "crosshair");
}

export function resizeCursorForAngle(angle) {
  const axis = normalizedDegrees(angle, 180);
  const fallback = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][Math.round(axis / 45) % 4];
  return transformCursor(resizeCursors, RESIZE, axis, fallback);
}
