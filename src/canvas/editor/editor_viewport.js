import { isTileDocument } from "./raster_tiles.js";
/**
 * The editor viewport: zoom and pan over the document.
 *
 * Pure camera math — the module owns the `{ zoom, panX, panY }` triple and
 * the conversions between client, stage and document space. Every mutation
 * repaints and notifies through the callbacks the engine hands in.
 */

import { ZOOM_MAX, ZOOM_STEP, clampZoom, fitScale } from "./editor_constants.js";
import { effectivePage } from "./scene_model.js";
import { documentContentBounds } from "./content-bounds.js";
import { nodeAABB } from "./scene_geometry_bounds.js";
import {
  beginCustomBlendInteraction,
  endCustomBlendInteraction,
} from "./render_custom_blend.js";
import {
  beginLayerCacheInteraction,
  endLayerCacheInteraction,
} from "./layer_cache.js";

/** Below this a side's insets are ignored: overlap, not a sliver fit. */
const MIN_FIT_SPAN = 160;

/**
 * Frame scheduling for the settle callback. The viewport also runs headless
 * (unit tests, export), where requestAnimationFrame is absent; fall back to a
 * macrotask so a late settle never throws an uncaught ReferenceError. The
 * scheduler is chosen per call because tests stub the globals mid-flight.
 */
function scheduleFrame(callback) {
  if (typeof requestAnimationFrame === "function") {
    return { raf: true, handle: requestAnimationFrame(callback) };
  }
  return { raf: false, handle: setTimeout(callback, 0) };
}

function cancelFrame(frame) {
  if (!frame) return;
  if (frame.raf && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(frame.handle);
    return;
  }
  clearTimeout(frame.handle);
}

/** Quiet time after the last view change before exact blend tiles return. */
const VIEW_SETTLE_MS = 400;

/**
 * @param {object} options
 * @param {(stageWidth: number) => ({ left?: number, right?: number, top?: number, bottom?: number } | null)} [options.getFitInsets]
 *   What the fit keeps clear on each side: floating panels and bars over the
 *   stage. Asked at fit time, so a resize or a moved panel needs no
 *   re-wiring.
 */
export function createViewport({
  stage,
  getDoc,
  notify,
  requestRender,
  getFitInsets = null,
  hasDomOverlay = () => false,
  cameraPublishedExternally = false,
}) {
  let viewport = { zoom: 1, panX: 0, panY: 0 };
  let settleTimer = 0;
  let moving = false;
  let settleFrame = null;
  let revision = 0;

  function setViewport(next) {
    viewport = next;
    const currentRevision = ++revision;
    if (settleFrame) cancelFrame(settleFrame);
    settleFrame = null;
    moving = true;
    beginCustomBlendInteraction();
    beginLayerCacheInteraction();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      // A slow raster can exceed the quiet interval while the next camera
      // callback is already queued. Let that callback cancel settling first.
      settleFrame = scheduleFrame(() => {
        settleFrame = null;
        if (currentRevision !== revision) return;
        moving = false;
        endCustomBlendInteraction();
        endLayerCacheInteraction();
        requestRender();
        notify();
      });
    }, VIEW_SETTLE_MS);
    requestRender();
    // Plain 2D artwork and selection chrome follow the camera on canvas.
    // Publish inspector/layer UI when motion settles; DOM/mixed documents
    // retain live notifications so their overlays track every camera change.
    if (hasDomOverlay() || (!cameraPublishedExternally && (!getDoc().nodes || !isTileDocument(getDoc().nodes)))) notify();
  }

  /** One axis of the fit area: the stage span less both insets. */
  function fitSpan(size, start, end) {
    const before = Math.max(0, Number(start) || 0);
    const after = Math.max(0, Number(end) || 0);
    if (size - before - after < MIN_FIT_SPAN) return { offset: 0, size };
    return { offset: before, size: size - before - after };
  }

  /** The area the page is fitted into, avoiding docked side panels and open Agent drawer. */
  function fitBand() {
    const raw = getFitInsets?.(stage.clientWidth) ?? null;
    let left = Math.max(0, Number(raw?.left) || 0);
    let right = Math.max(0, Number(raw?.right) || 0);
    const top = Math.max(0, Number(raw?.top) || 0);
    const bottom = Math.max(0, Number(raw?.bottom) || 0);
    // Keep fitted/centered artboards clear of open floating side panels and Agent drawer.
    if (typeof document !== "undefined" && typeof stage?.getBoundingClientRect === "function") {
      const stageRect = stage.getBoundingClientRect();
      const stageCenter = stageRect.left + stageRect.width / 2;
      const panelSelectors = [
        '[data-testid="editor-layers-panel"]',
        '[data-testid="editor-properties-panel"]',
        '[data-testid="agent-panel"]',
      ];
      for (const sel of panelSelectors) {
        const panel = document.querySelector?.(sel);
        const panelRect = panel?.getBoundingClientRect?.();
        if (!panelRect || panelRect.width <= 40 || panelRect.height <= 40) continue;
        const panelCenter = panelRect.left + panelRect.width / 2;
        if (panelCenter < stageCenter && panelRect.right > stageRect.left) {
          left = Math.max(left, Math.round(panelRect.right - stageRect.left + 16));
        } else if (panelCenter >= stageCenter && panelRect.left < stageRect.right) {
          right = Math.max(right, Math.round(stageRect.right - panelRect.left + 16));
        }
      }
    }
    const x = fitSpan(stage.clientWidth, left, right);
    const y = fitSpan(stage.clientHeight, top, bottom);
    return { left: x.offset, width: x.size, top: y.offset, height: y.size };
  }

  function zoomToFit() {
    const doc = getDoc();
    if (!doc || !stage?.clientWidth || !stage?.clientHeight) return;
    // The visible page is the crop rect when one is in place; fitting it
    // keeps a cropped document centred and filling the viewport. An
    // uncropped canvas root has no meaningful page edge, so frame the
    // artwork itself instead of the import's outer envelope.
    const page = effectivePage(doc);
    const content = doc.isCanvasRoot && !doc.crop ? documentContentBounds(doc) : null;
    const target = content ?? page;
    const band = fitBand();
    const scale = fitScale(band.width, band.height, target.width, target.height, {
      maxScale: content ? ZOOM_MAX : 1,
    });
    setViewport({
      zoom: scale,
      panX: band.left + (band.width - target.width * scale) / 2 - target.x * scale,
      panY: band.top + (band.height - target.height * scale) / 2 - target.y * scale,
    });
  }

  /** Zooms around a stage-space point, keeping it under the cursor. */
  function zoomAt(factor, point) {
    const zoom = clampZoom(viewport.zoom * factor);
    const ratio = zoom / viewport.zoom;
    setViewport({
      zoom,
      panX: point.x - (point.x - viewport.panX) * ratio,
      panY: point.y - (point.y - viewport.panY) * ratio,
    });
  }

  const stageCentre = () => ({
    x: stage.clientWidth / 2,
    y: stage.clientHeight / 2,
  });

  function panBy(dx, dy) {
    setViewport({
      ...viewport,
      panX: viewport.panX + dx,
      panY: viewport.panY + dy,
    });
  }

  /** Client coordinates → document space. */
  function toDocPoint(clientX, clientY) {
    const bounds = stage.getBoundingClientRect();
    return {
      x: (clientX - bounds.left - viewport.panX) / viewport.zoom,
      y: (clientY - bounds.top - viewport.panY) / viewport.zoom,
    };
  }

  /** Document space → client coordinates. */
  function toScreenPoint(docX, docY) {
    const bounds = stage.getBoundingClientRect();
    return {
      x: bounds.left + viewport.panX + docX * viewport.zoom,
      y: bounds.top + viewport.panY + docY * viewport.zoom,
    };
  }

  /**
   * The union of the selection's painted boxes. A rotated or sheared node
   * covers more than its stored rect, so framing the raw x/y/width/height
   * would clip its corners; `nodeAABB` is the same box snapping and cropping
   * already reason about. Nodes without finite geometry are skipped.
   */
  function selectionBounds(nodes) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes ?? []) {
      if (!node) continue;
      const box = nodeAABB(node);
      if (
        !Number.isFinite(box.x) ||
        !Number.isFinite(box.y) ||
        !Number.isFinite(box.width) ||
        !Number.isFinite(box.height)
      )
        continue;
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.width);
      maxY = Math.max(maxY, box.y + box.height);
    }
    if (minX === Infinity) return null;
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  function zoomToSelection(selectedNodes) {
    if (!stage?.clientWidth || !stage?.clientHeight) return;
    const bounds = selectionBounds(selectedNodes);
    if (!bounds) return;
    const { x: minX, y: minY } = bounds;
    const selWidth = Math.max(1, bounds.width);
    const selHeight = Math.max(1, bounds.height);
    if (cameraPublishedExternally && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("voo:focus-canvas-rect", {
          detail: { x: minX, y: minY, width: selWidth, height: selHeight },
        }),
      );
      return;
    }
    const band = fitBand();
    const padding = 48;
    const targetW = Math.max(MIN_FIT_SPAN, band.width - padding * 2);
    const targetH = Math.max(MIN_FIT_SPAN, band.height - padding * 2);
    const scale = clampZoom(Math.min(targetW / selWidth, targetH / selHeight));
    setViewport({
      zoom: scale,
      panX: band.left + (band.width - selWidth * scale) / 2 - minX * scale,
      panY: band.top + (band.height - selHeight * scale) / 2 - minY * scale,
    });
  }

  return {
    dispose() {
      ++revision;
      clearTimeout(settleTimer);
      if (settleFrame) cancelFrame(settleFrame);
      moving = false;
      endCustomBlendInteraction();
      endLayerCacheInteraction();
    },
    isMoving: () => moving,
    getViewport: () => viewport,
    getZoom: () => viewport.zoom,
    setViewport,
    zoomToFit,
    zoomToSelection,
    zoomAt,
    zoomStep: (direction) => zoomAt(ZOOM_STEP ** direction, stageCentre()),
    // View > Zoom In / Zoom Out (and Cmd/Ctrl+Plus/Minus) reach the engine as
    // zoomIn/zoomOut. They are one step of the same ladder as zoomStep, so the
    // menu and the zoom bar cannot drift apart.
    zoomIn: () => zoomAt(ZOOM_STEP, stageCentre()),
    zoomOut: () => zoomAt(1 / ZOOM_STEP, stageCentre()),
    zoomToHundred: () => zoomAt(1 / viewport.zoom, stageCentre()),
    panBy,
    toDocPoint,
    toScreenPoint,
  };
}
