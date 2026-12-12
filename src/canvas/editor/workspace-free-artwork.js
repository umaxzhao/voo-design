import { artworkHitPath } from "./free-artwork-hit-regions.js";
import { createArtworkPicture } from "./workspace-artwork-picture.js";
import { viewportSize } from "./canvas_backing_store.js";
import { TOOL } from "./editor_constants.js";

const HIT_PATH_REBUILD_COUNTER =
  typeof window !== "undefined" && window.location?.search?.includes("voo-test=1")
    ? "__vooTestHitPathRebuilds"
    : null;

/**
 * Creation tools own the whole workspace, but a press on another page must
 * still reach that page so it can take focus and the shared tool. The hit
 * region is therefore the workspace minus the other pages' rectangles.
 */
function creationHitPath(hits, workspace) {
  const own = hits.closest("[data-editor-artboard]");
  const box = hits.getBoundingClientRect();
  if (!(box.width > 0 && box.height > 0)) return "none";
  const holes = [];
  for (const page of workspace.querySelectorAll("[data-editor-artboard]")) {
    if (page === own) continue;
    const r = page.getBoundingClientRect();
    const left = Math.max(r.left - box.left, 0), top = Math.max(r.top - box.top, 0);
    const right = Math.min(r.right - box.left, box.width), bottom = Math.min(r.bottom - box.top, box.height);
    if (right > left && bottom > top) {
      const f = n => Math.round(n * 100) / 100;
      holes.push(`M${f(left)} ${f(top)}H${f(right)}V${f(bottom)}H${f(left)}Z`);
    }
  }
  if (!holes.length) return "none";
  return `path(evenodd, "M0 0H${box.width}V${box.height}H0Z ${holes.join(" ")}")`;
}

/** A free document keeps world coordinates; only its raster window follows the camera. */
export function freeCanvasSurface(page, workspace, zoom) {
  // Keep the raster anchored to the workspace. Fractional camera motion
  // belongs in the drawing transform, not in the CSS origin of the bitmap.
  const left = workspace.left - page.left;
  const top = workspace.top - page.top;
  return {
    left,
    top,
    stageWidth: Math.max(1, Math.ceil(workspace.right - workspace.left)),
    stageHeight: Math.max(1, Math.ceil(workspace.bottom - workspace.top)),
    viewport: {
      zoom,
      panX: -left,
      panY: -top
    }
  };
}
/** The transparent surface also routes signed-coordinate hits to the unchanged stage origin. */
export function attachFreeCanvasArtwork({
  canvas,
  engine,
  store,
  paintArtwork
}) {
  const stage = canvas.parentElement;
  const workspace = stage?.closest('[data-testid="editor-pages"]');
  if (!workspace) throw new Error("Free-canvas artwork requires its workspace viewport");
  const styleKeys = ["left", "top", "right", "bottom", "width", "height", "pointerEvents"];
  const originalStyles = styleKeys.map(key => canvas.style[key]);
  const hits = canvas.ownerDocument.createElement("div");
  hits.setAttribute("aria-hidden", "true");
  hits.setAttribute("data-free-canvas-hits", "");
  Object.assign(hits.style, {
    position: "absolute",
    pointerEvents: "auto"
  });
  stage.insertBefore(hits, canvas);
  let pendingFrame = 0;
  let previousDoc, previousPathKey;
  // getBoundingClientRect forces layout and the stage can stay tall for a
  // large layer list. The surface only depends on the element rects and zoom,
  // so pan frames (camera moves, same zoom) reuse it; a resize invalidates it.
  let surfaceCache = null;
  const surfaceFor = (zoom) => {
    if (surfaceCache?.zoom === zoom) return surfaceCache.surface;
    // The workspace element can be millions of pixels tall because canvases
    // used to size themselves from its content height. Only the visible
    // viewport can receive pixels or pointer input, so bound the surface here
    // instead of letting the raster grow with the document.
    const workspaceRect = workspace.getBoundingClientRect();
    const viewport = viewportSize();
    const visibleWorkspace = {
      left: Math.max(0, workspaceRect.left),
      top: Math.max(0, workspaceRect.top),
      right: Math.max(1, Math.min(workspaceRect.right, viewport.width)),
      bottom: Math.max(1, Math.min(workspaceRect.bottom, viewport.height)),
    };
    const surface = freeCanvasSurface(stage.getBoundingClientRect(), visibleWorkspace, zoom);
    surfaceCache = { zoom, surface };
    return surface;
  };
  // While a canvas gesture owns the pointer, the hit plane cannot be queried,
  // so rebuilding its 5k-node path every frame is wasted work. Refresh once
  // when the gesture ends.
  let pointerHeld = false;
  const onPointerDown = (event) => {
    if (event.target?.closest?.('[data-testid="editor-pages"]')) pointerHeld = true;
  };
  const onPointerRelease = () => {
    if (!pointerHeld) return;
    pointerHeld = false;
    schedulePaint();
  };
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerRelease, true);
  window.addEventListener("pointercancel", onPointerRelease, true);
  const picture = paintArtwork ? createArtworkPicture(canvas, engine) : null;
  const paint = (forceExact = false) => {
    const zoom = store.getState?.().editorCamera?.zoom ?? engine.getViewport().zoom;
    const surface = surfaceFor(zoom);
    const style = {
      left: `${surface.left}px`,
      top: `${surface.top}px`,
      right: "auto",
      bottom: "auto",
      width: `${surface.stageWidth}px`,
      height: `${surface.stageHeight}px`
    };
    Object.assign(canvas.style, style, {
      pointerEvents: "none"
    });
    Object.assign(hits.style, style);
    const doc = engine.getPresentedDocument?.() ?? engine.getDocument();
    const tool = engine.getTool?.() ?? TOOL.SELECT;
    const creation = tool !== TOOL.SELECT && tool !== TOOL.HAND;
    const creationPath = creation ? creationHitPath(hits, workspace) : null;
    const selection = tool === TOOL.SELECT ? engine.getSelectedIds?.() : null;
    const pathKey = JSON.stringify([surface, tool, creationPath, selection]);
    if (!pointerHeld && (previousDoc !== doc || previousPathKey !== pathKey)) {
      // Creation tools need the whole workspace, including an empty canvas,
      // except where another page sits. Select/Hand keep artwork hit regions
      // so background panning is preserved.
      hits.style.clipPath = creation ? creationPath :
        artworkHitPath(doc, surface, selection?.length ? engine.getSelectedNodes() : []);
      previousDoc = doc;
      previousPathKey = pathKey;
      if (HIT_PATH_REBUILD_COUNTER) window[HIT_PATH_REBUILD_COUNTER] = (window[HIT_PATH_REBUILD_COUNTER] || 0) + 1;
    }
    if (paintArtwork) {
      picture.paint(surface, forceExact);
    } else if (canvas.width || canvas.height) {
      // React can retain this canvas when a decoded-media document returns to
      // native vectors. Its previous bitmap must not cover the shared GPU pass.
      canvas.width = canvas.height = 0;
    }
  };
  const schedulePaint = () => {
    if (pendingFrame) return;
    // Store listeners also move the artboard DOM. Read geometry after all of
    // them finish, so the raster and pointer plane use the same camera frame.
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = 0;
      paint();
    });
  };
  const unsubscribeEngine = engine.subscribeRender(event => paint(event?.readback === true));
  const unsubscribeTool = engine.subscribeTool?.(() => paint()) ?? (() => {});
  let zoomQueued = false, disposed = false;
  const unsubscribeStore = store.subscribe((state, previous) => {
    if (state.editorCamera === previous.editorCamera) return;
    if (state.editorCamera?.zoom === previous.editorCamera?.zoom) return schedulePaint();
    // Pan is applied synchronously by the shared camera. Waiting for another
    // rAF here can expose that new pan with the previous bitmap's scale.
    if (zoomQueued) return;
    zoomQueued = true;
    queueMicrotask(() => {
      zoomQueued = false;
      if (disposed) return;
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
      pendingFrame = 0;
      surfaceCache = null;
      paint();
    });
  });
  const observer = new ResizeObserver(() => {
    surfaceCache = null;
    schedulePaint();
  });
  observer.observe(workspace);
  observer.observe(stage);
  paint();
  return {
    paint: () => paint(true),
    dispose() {
      disposed = true;
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
      unsubscribeEngine();
      unsubscribeTool();
      unsubscribeStore();
      observer.disconnect();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerRelease, true);
      window.removeEventListener("pointercancel", onPointerRelease, true);
      picture?.dispose();
      hits.remove();
      for (const [index, key] of styleKeys.entries()) canvas.style[key] = originalStyles[index];
    }
  };
}
