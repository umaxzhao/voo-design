const PAINT_KEYS = [
  "docs", "layouts", "panX", "panY", "zoom", "width", "height", "dpr",
  "backgroundColor", "transparencyGrid", "pointerX", "pointerY",
  "spatialIndex", "resolveImageUrl", "hiddenNodeId",
  // A moving frame may drop sub-pixel layers, so the settled repaint that
  // restores them must not be skipped as "the same paint".
  "cameraMoving",
];

/** Camera-store and engine-chrome notifications can describe the same frame. */
export function sameWorkspacePaint(previous, next) {
  return Boolean(previous && PAINT_KEYS.every(key => previous[key] === next[key]));
}
