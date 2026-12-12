import { isFrameSelectionBoundary } from "./frame-selection-unit.js";
import { resizeCanvas } from "./render_canvas_base.js";
import { onlyArtworkFontChanged } from "./workspace-artwork-stamp.js";
import { clippedArtworkBounds } from "./workspace-camera-clipped-bounds.js";

const QUIET_MS = 160;
const MARGIN = 160;
const MAX_BYTES = 32 * 1024 * 1024;
const PREWARM_NODES = 500;
const requestFrame = callback => typeof requestAnimationFrame === "function" ? requestAnimationFrame(callback) : setTimeout(callback, 16);
const cancelFrame = id => typeof cancelAnimationFrame === "function" ? cancelAnimationFrame(id) : clearTimeout(id);

const sameSurface = (a, b) => a && a.stageWidth === b.stageWidth && a.stageHeight === b.stageHeight &&
  a.viewport.zoom === b.viewport.zoom && a.viewport.panX === b.viewport.panX && a.viewport.panY === b.viewport.panY;

// A fully captured, clipped Frame has transparent space beyond its edges.
// A second root, an overflowing effect or an open clip needs real overscan.
function containsArtwork(doc, surface, margin = 0) {
  const bounds = clippedArtworkBounds(doc);
  if (!bounds) return false;
  const { zoom, panX, panY } = surface.viewport;
  return panX + bounds.x * zoom >= -margin && panY + bounds.y * zoom >= -margin &&
    panX + (bounds.x + bounds.width) * zoom <= surface.stageWidth + margin &&
    panY + (bounds.y + bounds.height) * zoom <= surface.stageHeight + margin;
}

/** One bounded artwork-only picture; exact pixels always return after motion. */
export function createArtworkPicture(canvas, engine) {
  let picture, current, currentStamp, currentDpr, timer = 0, refinementFrame = 0, disposed = false, nodes, ids;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("ARTWORK_PICTURE_CONTEXT_UNAVAILABLE");
  const release = () => {
    if (picture) picture.canvas.width = picture.canvas.height = 0;
    picture = null;
    canvas.dataset.artworkWarm = "false";
  };
  const cancel = () => {
    clearTimeout(timer); timer = 0;
    if (refinementFrame) cancelFrame(refinementFrame);
    refinementFrame = 0;
  };
  const stampOf = () => engine.getArtworkStamp?.() ?? null;
  const render = (target, surface) => {
    const next = engine.getDocument().nodes;
    if (nodes !== next) { nodes = next; ids = nodes.map(node => node.id); }
    engine.renderLayerPass(target, ids, surface);
  };
  const schedule = (callback) => {
    cancel();
    timer = setTimeout(() => {
      timer = 0;
      // Let already queued input cancel refinement before a costly exact pass.
      refinementFrame = requestFrame(() => {
        refinementFrame = 0;
        if (!disposed) callback();
      });
    }, QUIET_MS);
  };
  const copy = (margin, surface, stamp) => {
    const dpr = window.devicePixelRatio || 1;
    margin = Math.round(margin * dpr) / dpr;
    const width = Math.round((surface.stageWidth + margin * 2) * dpr);
    const height = Math.round((surface.stageHeight + margin * 2) * dpr);
    if (width * height * 4 > MAX_BYTES) return;
    const bitmap = canvas.ownerDocument.createElement("canvas");
    bitmap.width = width; bitmap.height = height;
    const target = bitmap.getContext("2d");
    if (!target) { bitmap.width = bitmap.height = 0; throw new Error("ARTWORK_PICTURE_CONTEXT_UNAVAILABLE"); }
    try {
      if (margin) render(bitmap, { ...surface, stageWidth: surface.stageWidth + margin * 2,
        stageHeight: surface.stageHeight + margin * 2,
        viewport: { ...surface.viewport, panX: surface.viewport.panX + margin, panY: surface.viewport.panY + margin } });
      // Preserve the authoritative viewport exactly; overscan is only a motion preview.
      target.clearRect(margin * dpr, margin * dpr, canvas.width, canvas.height);
      target.drawImage(canvas, margin * dpr, margin * dpr);
      release();
      picture = { canvas: bitmap, surface: { ...surface, viewport: { ...surface.viewport } }, stamp, margin, dpr };
      canvas.dataset.artworkWarm = margin ? "true" : "false";
    } catch (error) { bitmap.width = bitmap.height = 0; throw error; }
  };
  const warm = (surface, stamp) => {
    if (stampOf() !== stamp || !sameSurface(current, surface)) return;
    const dpr = window.devicePixelRatio || 1;
    let margin = MARGIN;
    while (margin > 0 && (surface.stageWidth + margin * 2) * (surface.stageHeight + margin * 2) * dpr ** 2 * 4 > MAX_BYTES) margin = Math.floor(margin / 2);
    if (margin) copy(margin, surface, stamp);
  };
  const preview = (surface, stamp) => {
    // The stage may resize during a zoom (panel layout); identical stage
    // size is not required — the coverage check below already proves the
    // scaled picture covers the new surface.
    if (!picture || picture.dpr !== (window.devicePixelRatio || 1)) return false;
    if (picture.stamp !== stamp && !(canvas.dataset.artworkState === "preview" &&
        onlyArtworkFontChanged(picture.stamp, stamp))) return false;
    const scale = surface.viewport.zoom / picture.surface.viewport.zoom;
    if (scale < .5 || scale > 2) return false;
    const x = surface.viewport.panX - (picture.surface.viewport.panX + picture.margin) * scale;
    const y = surface.viewport.panY - (picture.surface.viewport.panY + picture.margin) * scale;
    const width = Math.round(surface.stageWidth * picture.dpr);
    const height = Math.round(surface.stageHeight * picture.dpr);
    const covered = x <= 0 && y <= 0 && x * picture.dpr + picture.canvas.width * scale >= width &&
      y * picture.dpr + picture.canvas.height * scale >= height;
    if (!covered && !containsArtwork(engine.getDocument(), picture.surface, picture.margin)) return false;
    // A covered resize still needs the new backing size, or CSS stretches the
    // old bitmap until the final exact pass.
    if (canvas.width !== width || canvas.height !== height) {
      resizeCanvas(canvas, surface.stageWidth, surface.stageHeight, picture.dpr);
    }
    context.save();
    try {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.setTransform(scale, 0, 0, scale, x * picture.dpr, y * picture.dpr);
      context.drawImage(picture.canvas, 0, 0);
    } finally { context.restore(); }
    canvas.dataset.artworkState = "preview";
    return true;
  };
  const paint = (surface, forceExact = false) => {
    if (disposed) return;
    const stamp = stampOf();
    const dpr = window.devicePixelRatio || 1;
    const sameArtwork = !forceExact && stamp && stamp === currentStamp && dpr === currentDpr;
    const continuousExact = Boolean(timer || refinementFrame) && currentStamp !== stamp && sameSurface(current, surface);
    if (sameArtwork && sameSurface(current, surface) &&
        canvas.width === Math.round(surface.stageWidth * dpr) && canvas.height === Math.round(surface.stageHeight * dpr)) return;
    // Even small designs have text that re-rasterizes on different pixel
    // boundaries at each scale. Capture the last exact Frame only when zoom
    // starts, so editing small documents doesn't allocate a bitmap per edit.
    if (sameArtwork && !picture && current.viewport.zoom !== surface.viewport.zoom &&
        canvas.width === Math.round(current.stageWidth * dpr) && canvas.height === Math.round(current.stageHeight * dpr) &&
        nodes.some(isFrameSelectionBoundary)) {
      const scale = surface.viewport.zoom / current.viewport.zoom;
      if (scale >= .5 && scale < 1 && !containsArtwork(engine.getDocument(), current)) warm(current, stamp);
      else if (scale >= .5 && scale <= 2) copy(0, current, stamp);
    }
    current = surface; currentStamp = stamp; currentDpr = dpr;
    cancel();
    if (!forceExact && stamp && preview(surface, stamp)) {
      schedule(() => paint(current, true));
      return;
    }
    render(canvas, surface);
    release();
    canvas.dataset.artworkState = "exact";
    const eligible = stamp && nodes.length >= PREWARM_NODES &&
      canvas.width === Math.round(surface.stageWidth * dpr) && canvas.height === Math.round(surface.stageHeight * dpr) &&
      canvas.width * canvas.height * 4 <= MAX_BYTES;
    if (eligible) {
      // During a content drag the zero-margin copy is invalidated by the next
      // input frame. Keep the first copy for isolated edits, but let the quiet
      // overscan warm establish the next reusable picture during continuous input.
      if (!continuousExact) copy(0, surface, stamp);
      schedule(() => warm(surface, stamp));
    }
  };
  return {
    paint,
    dispose() {
      disposed = true; cancel(); release();
      delete canvas.dataset.artworkState; delete canvas.dataset.artworkWarm;
    },
  };
}
