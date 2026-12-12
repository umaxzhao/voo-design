import { useCallback, useEffect, useRef } from "react";
import { useDesignStore } from "../../../store/design_store.js";
import { ZOOM_STEP, wheelPanDelta, wheelZoomFactor } from "../../editor/editor_constants.js";
import { artboardContentBounds } from "../../editor/content-bounds.js";
import { zoomCameraAt } from "../image_editor_helpers.js";
import { editorPanelLayout, fitEditorPageCamera, shouldReserveBothPanelInsets } from "../editor_panel_layout.js";
import { cameraFitDecision } from "./editor_camera_restore.js";
import { createCameraRafBatcher } from "../../camera_raf.js";

export const CANVAS_DOT_GRID_IMAGE =
  "radial-gradient(circle, rgba(255, 255, 255, 0.16) 0.75px, transparent 0.75px)";

/** Keeps dot-grid spacing crisp at any zoom level (always visible, never muddy). */
export function resolveDotGridStep(zoom) {
  let step = 20 * (Number.isFinite(zoom) && zoom > 0 ? zoom : 1);
  while (step < 14) step *= 2;
  while (step > 48) step /= 2;
  return step;
}

/** Shared workspace camera: fit/zoom, wheel input, DOM sync and remembered views. */
export function useEditorSharedCamera({
  multi, visible, freeStageRef, artboardLayerRef, freeGridRef,
  freeLayouts, layoutById, nodeIds, focusedId, presentationId, swapPanels,
  layersPanelShown, propertiesOpen, historyOpen, compactRail, commentsOpen, enginesRef, readySignature,
  editorRememberCamera, editingGroupId, getGroupCamera, saveGroupCamera,
  pendingArtboardFitId, pendingNavigationRef, setEditorCamera,
}) {
  const panEditorCamera = useDesignStore((state) => state.panEditorCamera);
  const setEditorArtboardLayouts = useDesignStore((state) => state.setEditorArtboardLayouts);
  const setEditorViewport = useDesignStore((state) => state.setEditorViewport);
  const pendingEditorCameraRestore = useDesignStore((state) => state.pendingEditorCameraRestore);
  /** The free stage's centre in stage coordinates, for cursor-anchored zoom. */
  const stageCentre = useCallback(() => {
    const stage = freeStageRef.current;
    return {
      x: (stage?.clientWidth ?? 0) / 2,
      y: (stage?.clientHeight ?? 0) / 2,
    };
  }, [freeStageRef]);

  /** Fits the whole artboard row into the free stage. */
  const fitAll = useCallback(() => {
    const stage = freeStageRef.current;
    if (!stage || freeLayouts.length === 0) return;
    const fittingLayouts = presentationId
      ? [layoutById.get(focusedId) ?? freeLayouts[0]]
      : freeLayouts;
    // Measure what each artboard shows, not its page envelope: an imported
    // canvas can be much larger than the artwork on it.
    const box = artboardContentBounds(fittingLayouts, (nodeId) => {
      const state = enginesRef.current.get(nodeId);
      return state?.ready ? state.engine?.getDocument?.() : null;
    });
    if (!box) return;
    const panel = editorPanelLayout({
      stageWidth: stage.clientWidth,
      swapped: swapPanels,
      compactRail,
      commentsOpen,
      // Multi-page actions must remain clear when Properties opens after the
      // first Fit. Reserve its band so selection never moves the camera.
      reserveBothPanels:
        multi ||
        shouldReserveBothPanelInsets({
          layersPanelShown,
          propertiesOpen,
          historyOpen,
        }),
    });
    const insets = panel.insets;
    const camera = fitEditorPageCamera({
      stageWidth: stage.clientWidth,
      stageHeight: stage.clientHeight,
      layout: box,
      insets,
    });
    if (!camera) return;
    setEditorCamera(camera);
  }, [
    freeLayouts,
    freeStageRef,
    enginesRef,
    multi,
    setEditorCamera,
    presentationId,
    focusedId,
    layoutById,
    swapPanels,
    layersPanelShown,
    propertiesOpen,
    historyOpen,
    compactRail,
    commentsOpen,
  ]);

  const zoomSharedStep = useCallback(
    (direction) =>
      setEditorCamera((prev) =>
        zoomCameraAt(prev, ZOOM_STEP ** direction, stageCentre()),
      ),
    [stageCentre, setEditorCamera],
  );
  const zoomSharedHundred = useCallback(
    () =>
      setEditorCamera((prev) => {
        const stage = freeStageRef.current;
        const focusedLayout = layoutById.get(focusedId);
        if (stage && focusedLayout) {
          return {
            zoom: 1,
            panX:
              (stage.clientWidth - focusedLayout.width) / 2 - focusedLayout.x,
            panY:
              (stage.clientHeight - focusedLayout.height) / 2 - focusedLayout.y,
          };
        }
        return zoomCameraAt(prev, 1 / prev.zoom, stageCentre());
      }),
    [stageCentre, setEditorCamera, focusedId, layoutById, freeStageRef],
  );

  // Sync artboard layouts and viewport dimensions into workflow store for target resolution.
  useEffect(() => {
    if (!multi || freeLayouts.length === 0) return;
    const stage = freeStageRef.current;
    if (stage) {
      setEditorViewport({
        width: stage.clientWidth || 1440,
        height: stage.clientHeight || 900,
      });
    }
    setEditorArtboardLayouts(layoutById);
  }, [
    multi,
    freeStageRef,
    freeLayouts,
    layoutById,
    setEditorArtboardLayouts,
    setEditorViewport,
  ]);

  // Fine-grained hardware-accelerated transform sync for multi-artboard canvas pan.
  // Directly updates layer transform so pan operations do not trigger React re-renders
  // or individual artboard DOM mutations.
  useEffect(() => {
    if (!multi) return undefined;
    const syncTransform = (cam) => {
      const el = artboardLayerRef.current;
      if (!cam) return;
      if (freeGridRef.current) {
        const z = Number.isFinite(cam.zoom) ? cam.zoom : 1;
        const step = resolveDotGridStep(z);
        freeGridRef.current.style.backgroundPosition = `${cam.panX || 0}px ${cam.panY || 0}px`;
        freeGridRef.current.style.backgroundSize = `${step}px ${step}px`;
        freeGridRef.current.style.opacity = "1";
      }
      if (!el) return;
      el.style.transform = `translate3d(${cam.panX || 0}px, ${cam.panY || 0}px, 0)`;
    };
    syncTransform(useDesignStore.getState().editorCamera);
    let lastCamera = useDesignStore.getState().editorCamera;
    return useDesignStore.subscribe((state) => {
      const cam = state.editorCamera;
      if (cam && cam !== lastCamera) {
        lastCamera = cam;
        syncTransform(cam);
      }
    });
  }, [multi, artboardLayerRef, freeGridRef]);

  // Wheel over the free stage: scroll pans, ⌘/Ctrl+wheel zooms around the
  // cursor. Attached natively because React's onWheel is passive and would
  // swallow preventDefault.
  useEffect(() => {
    if (!multi || !visible) return undefined;
    const stage = freeStageRef.current;
    if (!stage) return undefined;
    // Commit one complete camera per frame while preserving each cursor anchor.
    const wheel = createCameraRafBatcher({
      getCamera: () => useDesignStore.getState().editorCamera,
      setCamera: setEditorCamera,
      setCameraUpdater: true,
    });
    const onWheel = (event) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const bounds = stage.getBoundingClientRect();
        const anchor = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
        const factor = wheelZoomFactor(event.deltaY, event.deltaMode);
        if (factor !== 1) wheel.zoom(prev => zoomCameraAt(prev, factor, anchor));
        return;
      }
      wheel.flush();
      const { dx, dy } = wheelPanDelta(event);
      panEditorCamera(dx, dy);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stage.removeEventListener("wheel", onWheel);
      wheel.dispose();
    };
  }, [multi, visible, panEditorCamera, setEditorCamera, freeStageRef]);

  // Fit the whole row once every page has finished opening.
  const fittedRef = useRef(null);
  useEffect(() => {
    if (!multi) return;
    const allReady = presentationId
      ? enginesRef.current.get(focusedId)?.ready
      : nodeIds.every((id) => enginesRef.current.get(id)?.ready);
    if (!allReady) return;
    const signature = (presentationId ? nodeIds : [...nodeIds].sort()).join(
      "|",
    );
    const decision = cameraFitDecision({
      pendingRestore: pendingEditorCameraRestore,
      fittedSignature: fittedRef.current,
      signature,
    });
    if (decision === "restore") {
      // The tab switch put this document's camera into the store; keep it and
      // mark the page set as fitted so a later re-render cannot fit over it.
      fittedRef.current = signature;
      useDesignStore.setState({ pendingEditorCameraRestore: false });
      return;
    }
    if (decision === "skip") return;
    const firstFit = fittedRef.current === null;
    fittedRef.current = signature;
    // A remembered group reopens exactly where its user left it; a hand
    // multi-select (or a first group edit with no saved view) fits the pages.
    const saved =
      editorRememberCamera && (!presentationId || firstFit)
        ? getGroupCamera(editingGroupId)
        : null;
    if (saved && saved.panX !== undefined && saved.panY !== undefined) {
      setEditorCamera({
        zoom: saved.zoom ?? 1,
        panX: saved.panX,
        panY: saved.panY,
      });
    } else {
      fitAll();
    }
  }, [
    multi,
    nodeIds,
    readySignature,
    enginesRef,
    fitAll,
    setEditorCamera,
    editorRememberCamera,
    editingGroupId,
    getGroupCamera,
    presentationId,
    focusedId,
    pendingEditorCameraRestore,
  ]);

  // Focus an unseen artboard after the initial row fit, using its world position.
  useEffect(() => {
    if (!pendingArtboardFitId || pendingArtboardFitId !== focusedId) return;
    if (multi) {
      const stage = freeStageRef.current;
      const layout = layoutById.get(focusedId);
      const allReady = presentationId
        ? enginesRef.current.get(focusedId)?.ready
        : nodeIds.every((id) => enginesRef.current.get(id)?.ready);
      if (!stage || !layout || !allReady) return;
      const camera = fitEditorPageCamera({
        stageWidth: stage.clientWidth,
        stageHeight: stage.clientHeight,
        layout,
        insets: editorPanelLayout({ stageWidth: stage.clientWidth, swapped: swapPanels, compactRail, commentsOpen, reserveBothPanels: true }).insets,
      });
      if (!camera) return;
      setEditorCamera(camera);
    }
    useDesignStore.setState({ pendingArtboardFitId: null });
  }, [pendingArtboardFitId, focusedId, multi, nodeIds, presentationId, layoutById, readySignature, swapPanels, compactRail, commentsOpen, setEditorCamera, enginesRef, freeStageRef]);

  // A component jump is complete when its live page and visible stage are
  // ready. The normal multi-page fit runs first; this then focuses the target.
  useEffect(() => {
    const navigation = pendingNavigationRef.current;
    if (!navigation || navigation.pageId !== focusedId) return;
    const targetEngine = enginesRef.current.get(focusedId);
    if (!targetEngine?.ready) return;

    if (multi) {
      const stage = freeStageRef.current;
      const layout = layoutById.get(focusedId);
      if (!stage || !layout) return;
      if (navigation.kind === "enter") {
        const panel = editorPanelLayout({
          stageWidth: stage.clientWidth,
          swapped: swapPanels,
          compactRail,
          commentsOpen,
        });
        const insets = panel.insets;
        const camera = fitEditorPageCamera({
          stageWidth: stage.clientWidth,
          stageHeight: stage.clientHeight,
          layout,
          insets,
        });
        if (!camera) return;
        setEditorCamera(camera);
      } else if (navigation.camera) {
        const camera = navigation.camera;
        setEditorCamera(
          navigation.cameraMode === "shared"
            ? camera
            : {
                zoom: camera.zoom,
                panX: camera.panX - layout.x * camera.zoom,
                panY: camera.panY - layout.y * camera.zoom,
              },
        );
      }
    } else if (navigation.kind === "enter") {
      targetEngine.engine.zoomToFit?.();
    } else if (navigation.cameraMode === "local" && navigation.camera) {
      targetEngine.engine.setViewport?.(navigation.camera);
    }

    if (navigation.kind === "return") {
      const current = targetEngine.engine.getDocument();
      const ids = navigation.selectedIds.filter((id) =>
        current.nodes.some((node) => node.id === id),
      );
      targetEngine.engine.selectExactly(ids);
      if (navigation.playback) {
        targetEngine.engine.seekToTime(navigation.playback.time);
        if (navigation.playback.playing) targetEngine.engine.play();
      }
    }
    pendingNavigationRef.current = null;
  }, [
    focusedId,
    multi,
    enginesRef,
    freeStageRef,
    pendingNavigationRef,
    readySignature,
    layoutById,
    swapPanels,
    compactRail,
    commentsOpen,
    setEditorCamera,
  ]);

  // Remember the free-canvas view for a group: when the editor closes (or the
  // set of pages changes), write the camera back onto the group node so the
  // next open restores it. A hand multi-select (no group) is never written.
  const cameraRef = useRef(useDesignStore.getState().editorCamera);
  cameraRef.current = useDesignStore.getState().editorCamera;
  useEffect(() => useDesignStore.subscribe((state) => {
    cameraRef.current = state.editorCamera;
  }), []);
  const rememberedRef = useRef({ groupId: null, active: false });
  useEffect(() => {
    if (multi && editorRememberCamera && editingGroupId) {
      rememberedRef.current = { groupId: editingGroupId, active: true };
      return;
    }
    const prev = rememberedRef.current;
    if (prev.active && prev.groupId) {
      saveGroupCamera(prev.groupId, cameraRef.current);
    }
    rememberedRef.current = { groupId: null, active: false };
  }, [multi, editorRememberCamera, editingGroupId, nodeIds, saveGroupCamera]);

  // Focus & center a document-space rectangle inside the unobstructed shared stage
  // (used by AI generation, Unlimited-SVG streaming, and layer focus actions).
  useEffect(() => {
    if (!visible || typeof window === "undefined") return undefined;
    const handleFocusRect = (event) => {
      const rect = event?.detail;
      const stage = freeStageRef.current;
      if (!stage || !rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const base = layoutById.get(focusedId) ?? { x: 0, y: 0 };
      const worldRect = {
        x: (Number(base.x) || 0) + (Number(rect.x) || 0),
        y: (Number(base.y) || 0) + (Number(rect.y) || 0),
        width: rect.width,
        height: rect.height,
      };
      const stageRect = stage.getBoundingClientRect();
      const stageCenter = stageRect.left + stageRect.width / 2;
      let left = 24;
      let right = 24;
      const panelSelectors = [
        '[data-testid="editor-layers-panel"]',
        '[data-testid="editor-properties-panel"]',
        '[data-testid="agent-panel"]',
      ];
      for (const sel of panelSelectors) {
        const panel = document.querySelector?.(sel);
        const pr = panel?.getBoundingClientRect?.();
        if (!pr || pr.width <= 40 || pr.height <= 40) continue;
        const pc = pr.left + pr.width / 2;
        if (pc < stageCenter && pr.right > stageRect.left) {
          left = Math.max(left, Math.round(pr.right - stageRect.left + 20));
        } else if (pc >= stageCenter && pr.left < stageRect.right) {
          right = Math.max(right, Math.round(stageRect.right - pr.left + 20));
        }
      }
      const camera = fitEditorPageCamera({
        stageWidth: stage.clientWidth,
        stageHeight: stage.clientHeight,
        layout: worldRect,
        insets: { left, right, top: 76, bottom: 76 },
      });
      if (camera) setEditorCamera(camera);
    };
    window.addEventListener("voo:focus-canvas-rect", handleFocusRect);
    return () => window.removeEventListener("voo:focus-canvas-rect", handleFocusRect);
  }, [visible, freeStageRef, layoutById, focusedId, setEditorCamera]);

  return { fitAll, zoomSharedStep, zoomSharedHundred };
}
