/**
 * Bounds for a live editor canvas backing store.
 *
 * The workspace canvases used to size themselves from `stage.clientHeight`,
 * while the stage's own height was content-driven by those canvases. That
 * feedback loop grew the surfaces into millions of pixels and, on large
 * documents, toward Chromium's observed 2^25 clamp. Live surfaces now follow
 * the viewport and are hard-capped here; file exports keep their own sizing.
 */

/** One conservative side cap. Real editor viewports are far below this. */
export const MAX_CANVAS_DIMENSION = 8192;

/**
 * Total backing-store pixels. Half of the observed 2^25 clamp, leaving room
 * for the compositor's own copies of the same surface.
 */
export const MAX_CANVAS_PIXELS = 1 << 24;

/**
 * The visible editor viewport, never a content or scroll height. Without a
 * DOM (unit tests, workers) there is no viewport to clamp against, so only the
 * hard backing-store caps apply.
 */
export function viewportSize() {
  const width = Number(globalThis.innerWidth) ||
    globalThis.document?.documentElement?.clientWidth;
  const height = Number(globalThis.innerHeight) ||
    globalThis.document?.documentElement?.clientHeight;
  if (!(width > 0) || !(height > 0)) return { width: Infinity, height: Infinity };
  return { width: Math.round(width), height: Math.round(height) };
}

/**
 * Clamp a requested CSS size at `dpr` to the backing-store caps.
 *
 * Returns both the backing-store size and the matching CSS size, so the canvas
 * is never stretched: `cssWidth * dpr` stays equal to `width` (up to rounding).
 */
export function boundedCanvasSize(cssWidth, cssHeight, dpr = 1) {
  const scale = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const requestedWidth = Math.max(1, Number(cssWidth) || 1);
  const requestedHeight = Math.max(1, Number(cssHeight) || 1);
  let width = Math.min(MAX_CANVAS_DIMENSION, Math.max(1, Math.round(requestedWidth * scale)));
  let height = Math.min(MAX_CANVAS_DIMENSION, Math.max(1, Math.round(requestedHeight * scale)));
  if (width * height > MAX_CANVAS_PIXELS) {
    const factor = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
    width = Math.max(1, Math.floor(width * factor));
    height = Math.max(1, Math.floor(height * factor));
  }
  return { width, height, cssWidth: width / scale, cssHeight: height / scale };
}
