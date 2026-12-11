// Base canvas sizing and backdrop helpers for editor node rendering.
import { boundedCanvasSize, viewportSize } from "./canvas_backing_store.js";

export const PAGE_BACKGROUND = "#ffffff";

/** Neutral workspace ground, matching the design system's surface-canvas token. */
export const WORKSPACE_BACKGROUND = "#525252";

/** Selection chrome, in screen pixels so it never scales with the zoom. */
export const SELECTION_COLOR = "#b2ffd6";

export const HANDLE_SIZE = 6;
const HANDLE_HIT_SLOP = 4;

/** How far from a handle centre a pointer still grabs it, in screen pixels. */
export const HANDLE_GRAB_RADIUS = HANDLE_SIZE / 2 + HANDLE_HIT_SLOP;
export const ROTATION_CORNER_RADIUS = HANDLE_GRAB_RADIUS + 24;

/** Checkerboard square size in document units; it scales with the zoom like
    Photoshop's transparency grid. */
const CHECKER_SQUARE = 8;

let checkerboardSource = null;

/**
 * A tiny two-tone tile used to paint a transparent page backdrop on screen.
 * Created lazily so Node (unit tests) can import this module without a DOM —
 * there the preview falls back to the plain page colour instead.
 */
export function getCheckerboardSource() {
  if (!checkerboardSource) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = CHECKER_SQUARE * 2;
    canvas.height = CHECKER_SQUARE * 2;
    const tile = canvas.getContext("2d");
    tile.fillStyle = "#ffffff";
    tile.fillRect(0, 0, canvas.width, canvas.height);
    tile.fillStyle = "#e3e3e3";
    tile.fillRect(0, 0, CHECKER_SQUARE, CHECKER_SQUARE);
    tile.fillRect(
      CHECKER_SQUARE,
      CHECKER_SQUARE,
      CHECKER_SQUARE,
      CHECKER_SQUARE,
    );
    checkerboardSource = canvas;
  }
  return checkerboardSource;
}

/**
 * Matches the backing store to the CSS size at the device pixel ratio.
 *
 * Returns true when the size changed, so the caller can skip a redraw that
 * would otherwise be redundant.
 */
export function resizeCanvas(canvas, width, height, dpr) {
  // Live editor surfaces cover the viewport, never the content-driven height of
  // their stage; the backing store is additionally hard-capped (see
  // canvas_backing_store.js). File exports do not come through here.
  // Only live, on-screen surfaces are capped to the viewport. Offscreen
  // artwork bitmaps (zoom previews with overscan) must keep their requested
  // size or their edges are clipped away.
  const viewport = canvas.isConnected ? viewportSize() : null;
  const size = boundedCanvasSize(
    viewport ? Math.min(Number(width) || 1, viewport.width) : Number(width) || 1,
    viewport ? Math.min(Number(height) || 1, viewport.height) : Number(height) || 1,
    dpr,
  );
  const style = canvas.style;
  if (canvas.width === size.width && canvas.height === size.height &&
      (!style || (style.width === `${size.cssWidth}px` &&
        style.height === `${size.cssHeight}px`))) return false;
  canvas.width = size.width;
  canvas.height = size.height;
  if (style) {
    style.width = `${size.cssWidth}px`;
    style.height = `${size.cssHeight}px`;
  }
  return true;
}
