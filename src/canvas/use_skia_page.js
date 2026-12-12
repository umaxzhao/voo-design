import { useDesignStore } from "../store/design_store.js";
import { useEffect, useRef, useState } from "react";
import { createSkiaHost } from "./editor/skia_host.js";
import { WORKSPACE_BACKGROUND } from "./editor/render_canvas_base.js";
import { THEME_CHANGED_EVENT } from "./theme_events.js";
import { createLiveWorkspaceDocuments } from "./editor/workspace-live-documents.js";
import { sameWorkspacePaint } from "./editor/workspace-render-identity.js";
import { isCameraMoving, subscribeCameraSettled } from "./editor/camera_motion.js";

/**
 * Paints one editor page through Skia instead of the 2D canvas (full mode / single page).
 *
 * Only the painting moves. The engine still owns the document, the tools, the
 * viewport and hit-testing, and still reports every change — this hook just
 * draws what it reports.
 */
export function useSkiaPage({
  enabled,
  engine,
  doc,
  canvasRef,
  stageRef,
  revision,
}) {
  const hostRef = useRef(null);
  const [status, setStatus] = useState("idle");
  const lastDimensionsRef = useRef({ width: 0, height: 0, dpr: 0 });

  // Bring the renderer up once per canvas, and take it down with the page.
  useEffect(() => {
    if (!enabled || !canvasRef.current) return undefined;
    let cancelled = false;
    setStatus("loading");
    createSkiaHost(canvasRef.current)
      .then((host) => {
        if (cancelled) {
          host.dispose();
          return;
        }
        hostRef.current = host;
        setStatus("ready");
      })
      .catch((error) => {
        console.warn(
          "Skia renderer unavailable; staying on the 2D path",
          error,
        );
        if (!cancelled) setStatus("unavailable");
      });
    return () => {
      cancelled = true;
      hostRef.current?.dispose();
      hostRef.current = null;
      lastDimensionsRef.current = { width: 0, height: 0, dpr: 0 };
      setStatus("idle");
    };
  }, [enabled, canvasRef]);

  // Repaint whenever the engine reports the document or the camera moved.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || status !== "ready" || !engine || !doc) return;
    const paint = () => {
      const stage = stageRef.current;
      if (!stage) return;
      const dpr = window.devicePixelRatio || 1;
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const last = lastDimensionsRef.current;
      if (last.width !== width || last.height !== height || last.dpr !== dpr) {
        lastDimensionsRef.current = { width, height, dpr };
        host.resize(width, height, dpr);
      }
      // doc/revision trigger React resubscription, but may lag engine edits.
      // Read document and camera together from the live engine in this rAF so
      // artwork stays in sync with chrome, even before React receives the update.
      const camera = engine.getViewport();
      void host.draw({
        docs: [engine.getDocument()],
        axis: "horizontal",
        revision,
        hiddenNodeId: engine.getEditingTextId?.() ?? null,
        viewport: {
          x: camera.panX, y: camera.panY, ...camera,
          width, height, devicePixelRatio: dpr,
        },
        resolveImageUrl: (node) => engine.getNodeBitmap(node)?.src ?? null,
      }).catch(error => console.warn("Skia frame failed", error));
    };
    // The engine calls listeners after painting chrome, inside the same rAF.
    // Camera-only frames deliberately do not notify React while moving.
    const unsubscribe = engine.subscribeRender(paint);
    const onWindowResize = () => paint();
    // jsdom-style harnesses expose a partial window; the listeners are opt-in.
    window.addEventListener?.("resize", onWindowResize);
    let dprQuery = null;
    const watchDpr = () => {
      if (typeof window.matchMedia !== "function") return;
      dprQuery?.removeEventListener?.("change", onDprChange);
      dprQuery = window.matchMedia(
        `(resolution: ${window.devicePixelRatio || 1}dppx)`,
      );
      dprQuery?.addEventListener?.("change", onDprChange);
    };
    const onDprChange = () => {
      watchDpr();
      paint();
    };
    watchDpr();
    paint();
    return () => {
      unsubscribe();
      window.removeEventListener?.("resize", onWindowResize);
      dprQuery?.removeEventListener?.("change", onDprChange);
    };
  }, [status, engine, doc, stageRef, revision]);

  return { status, host: hostRef.current };
}

/**
 * Unified Single Workspace Skia hook.
 *
 * Renders all artboards and documents into a single WebGL/Skia surface backed
 * by @voo/canvas-core. Camera pan/zoom is driven purely by 3x3 matrix transforms
 * in Skia viewport without recreating GPU surfaces.
 */
export function useWorkspaceSkia({
  enabled = true,
  canvasRef,
  stageRef,
  docs = [],
  layouts = null,
  camera = null,
  subscribeCamera = false,
  revision = 0,
  spatialIndex = null,
  resolveImageUrl = null,
  backgroundColor = null,
  liveEngine = null,
  livePageId = null,
}) {
  const hostRef = useRef(null);
  const [status, setStatus] = useState("idle");
  const lastDimensionsRef = useRef({ width: 0, height: 0, dpr: 0 });

  // Initialize single Skia host on the workspace canvas (1 WebGL context)
  useEffect(() => {
    if (!enabled || !canvasRef.current) return undefined;
    let cancelled = false;
    let contextLost = false;
    const canvas = canvasRef.current;
    const onContextLost = (event) => {
      event.preventDefault();
      contextLost = true;
      if (!cancelled) setStatus("unavailable");
    };
    canvas.addEventListener?.("webglcontextlost", onContextLost);
    setStatus("loading");
    createSkiaHost(canvas)
      .then((host) => {
        if (cancelled || contextLost) {
          host.dispose();
          return;
        }
        hostRef.current = host;
        setStatus("ready");
      })
      .catch((error) => {
        console.warn(
          "Workspace Skia renderer unavailable; fallback to individual rendering",
          error,
        );
        if (!cancelled) setStatus("unavailable");
      });
    return () => {
      cancelled = true;
      canvas.removeEventListener?.("webglcontextlost", onContextLost);
      hostRef.current?.dispose();
      hostRef.current = null;
      lastDimensionsRef.current = { width: 0, height: 0, dpr: 0 };
      setStatus("idle");
    };
  }, [enabled, canvasRef]);

  const latestRef = useRef(null);
  latestRef.current = { docs, layouts, camera, revision, spatialIndex, resolveImageUrl, backgroundColor, liveEngine, livePageId };
  const scheduleRef = useRef(null);
  const pointerRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    const stage = stageRef.current;
    if (!host || status !== "ready" || !stage) return;
    let frame = null;
    let disposed = false;
    const resolveLiveDocuments = createLiveWorkspaceDocuments();
    let previousPaint = null;
    const fail = (error) => {
      if (disposed) return;
      console.warn("Workspace Skia draw failed; using Canvas2D artwork", error);
      setStatus("unavailable");
    };
    // clientWidth/clientHeight force layout and the stage can be tall for a
    // large layer list, so measure only when the ResizeObserver reports a
    // change instead of on every camera frame.
    const cachedDimensions = { width: 0, height: 0, dpr: 1 };
    // getComputedStyle forces a style/layout flush; the editor ground colour
    // only changes when the theme does (THEME_CHANGED_EVENT below).
    let themeBackground = null;
    let themeBackgroundEditor = null;
    const themeBackgroundOf = (editor) => {
      if (editor !== themeBackgroundEditor) {
        themeBackgroundEditor = editor;
        themeBackground = editor ? window.getComputedStyle?.(editor).backgroundColor ?? null : null;
      }
      return themeBackground;
    };
    const measure = () => {
      const liveStage = stageRef.current;
      if (!liveStage) return;
      cachedDimensions.width = liveStage.clientWidth || 1024;
      cachedDimensions.height = liveStage.clientHeight || 768;
      cachedDimensions.dpr = window.devicePixelRatio || 1;
    };
    measure();
    // `cameraOverride` is the exact camera the store just published, so the
    // canvas and the DOM overlay (synced from the same store event) share it.
    const paint = (cameraOverride) => {
      if (disposed) return;
      try {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        const liveStage = stageRef.current;
        if (!liveStage) return;
        const latest = latestRef.current;
        // Without a ResizeObserver nothing can invalidate the cache, so unit
        // environments and old browsers keep reading the live size.
        if (typeof ResizeObserver === "undefined") measure();
        const { dpr, width, height } = cachedDimensions;
        const last = lastDimensionsRef.current;
        if (last.width !== width || last.height !== height || last.dpr !== dpr) {
          lastDimensionsRef.current = { width, height, dpr };
          host.resize(width, height, dpr);
        }
        const live = cameraOverride?.zoom !== undefined ? cameraOverride : null;
        const cam = (live ?? (subscribeCamera ? useDesignStore.getState().editorCamera : latest.camera)) ?? {};
        const { panX = 0, panY = 0, zoom = 1 } = cam;
        const editor = liveStage.closest?.('[data-testid="design-editor"]');
        const themeGround = themeBackgroundOf(editor);
        // The properties swatch sets the workspace colour. Checkerboard is only
        // the explicit Transparent swatch — a picked colour must stay solid.
        const transparencyGrid = latest.backgroundColor === "transparent";
        const ground = transparencyGrid
          ? WORKSPACE_BACKGROUND
          : (latest.backgroundColor ??
            (themeGround && themeGround !== "rgba(0, 0, 0, 0)" ? themeGround : WORKSPACE_BACKGROUND));
        // Drag previews replace the engine document without a React notification.
        // Read the same live document that paints selection chrome in this frame.
        const liveDoc = latest.liveEngine?.getDocument?.();
        const priorDoc = latest.docs.find((doc) => doc.id === latest.livePageId);
        const liveDocs = resolveLiveDocuments(latest.docs, latest.livePageId, liveDoc);
        const liveIndex = liveDoc && priorDoc?.nodes !== liveDoc.nodes ? null : latest.spatialIndex;
        const layoutSignature = JSON.stringify(latest.layouts instanceof Map ? [...latest.layouts] : latest.layouts);
        const hiddenNodeId = latest.liveEngine?.getEditingTextId?.() ?? null;
        const pointer = pointerRef.current;
        if (pointer) {
          pointer.x = (pointer.qx * 2 - panX) / (zoom > 0 ? zoom : 1);
          pointer.y = (pointer.qy * 2 - panY) / (zoom > 0 ? zoom : 1);
        }
        // The moving frame may drop sub-pixel layers, so the settled repaint
        // must not be skipped as "the same paint".
        const cameraMoving = isCameraMoving();
        const paintIdentity = { docs: liveDocs, layouts: layoutSignature, panX, panY, zoom,
          width, height, dpr, backgroundColor: ground, transparencyGrid,
          pointerX: pointer?.x ?? null, pointerY: pointer?.y ?? null,
          revision: latest.revision,
          spatialIndex: liveIndex, resolveImageUrl: latest.resolveImageUrl, hiddenNodeId, cameraMoving };
        if (sameWorkspacePaint(previousPaint, paintIdentity)) return;
        previousPaint = paintIdentity;
        void host.draw({ ...latest, docs: liveDocs, spatialIndex: liveIndex, backgroundColor: ground, transparencyGrid, hiddenNodeId, cameraMoving,
          pointerPos: pointer ? { x: pointer.x, y: pointer.y } : null, viewport: {
          x: panX, y: panY, panX, panY, zoom, width, height, devicePixelRatio: dpr,
        } }).catch(fail);
      } catch (error) {
        fail(error);
      }
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(() => paint());
    };
    scheduleRef.current = schedule;
    // The mint grid focus follows the cursor. Positions are quantized to 2px
    // so the full scene is not redrawn for every subpixel move.
    const onPointerMove = (event) => {
      const liveStage = stageRef.current;
      if (!liveStage) return;
      const rect = liveStage.getBoundingClientRect();
      const cam = useDesignStore.getState().editorCamera ?? {};
      const zoom = cam.zoom > 0 ? cam.zoom : 1;
      const screenX = event.clientX - rect.left;
      const screenY = event.clientY - rect.top;
      const qx = Math.round(screenX / 2);
      const qy = Math.round(screenY / 2);
      const prev = pointerRef.current;
      if (prev && prev.qx === qx && prev.qy === qy) return;
      pointerRef.current = {
        qx, qy,
        x: (qx * 2 - (cam.panX || 0)) / zoom,
        y: (qy * 2 - (cam.panY || 0)) / zoom,
      };
      schedule();
    };
    const onPointerLeave = () => {
      if (!pointerRef.current) return;
      pointerRef.current = null;
      schedule();
    };
    stage.addEventListener?.("pointermove", onPointerMove);
    stage.addEventListener?.("pointerleave", onPointerLeave);
    // Camera changes already arrive coalesced to one per frame (camera_raf.js),
    // and the DOM overlay transform is applied in its own store subscriber in
    // the same tick. Paint synchronously here: deferring to another rAF would
    // show the artboard one frame behind the frame outline, labels and handles.
    const unsubscribe = subscribeCamera ? useDesignStore.subscribe((state, previous) => {
      if (state.editorCamera !== previous.editorCamera) paint(state.editorCamera);
    }) : null;
    // The last moving frame can be missing sub-pixel layers; repaint exactly
    // once the camera settles so a still view never keeps the shortcut.
    const unsubscribeSettle = subscribeCamera ? subscribeCameraSettled(() => paint()) : null;
    const unsubscribeEngine = liveEngine?.subscribeRender?.(() => paint());
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      measure();
      schedule();
    }) : null;
    observer?.observe(stage);
    // A DPR change (moving the window between displays) and a plain window
    // resize must resize the surface even when neither the document nor the
    // camera changed.
    const onWindowResize = () => schedule();
    window.addEventListener?.("resize", onWindowResize);
    const onThemeChanged = () => {
      themeBackgroundEditor = null;
      schedule();
    };
    window.addEventListener?.(THEME_CHANGED_EVENT, onThemeChanged);
    let dprQuery = null;
    const onDprChange = () => {
      watchDpr();
      schedule();
    };
    const watchDpr = () => {
      if (typeof window.matchMedia !== "function") return;
      dprQuery?.removeEventListener?.("change", onDprChange);
      dprQuery = window.matchMedia(
        `(resolution: ${window.devicePixelRatio || 1}dppx)`,
      );
      dprQuery?.addEventListener?.("change", onDprChange);
    };
    watchDpr();
    schedule();
    return () => {
      disposed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      scheduleRef.current = null;
      unsubscribe?.();
      unsubscribeSettle?.();
      unsubscribeEngine?.();
      observer?.disconnect();
      stage.removeEventListener?.("pointermove", onPointerMove);
      stage.removeEventListener?.("pointerleave", onPointerLeave);
      window.removeEventListener?.("resize", onWindowResize);
      window.removeEventListener?.(THEME_CHANGED_EVENT, onThemeChanged);
      dprQuery?.removeEventListener?.("change", onDprChange);
    };
  }, [status, stageRef, subscribeCamera, liveEngine]);

  useEffect(() => {
    scheduleRef.current?.();
  }, [docs, layouts, camera, revision, spatialIndex, resolveImageUrl, backgroundColor]);

  return { status, host: hostRef.current };
}
