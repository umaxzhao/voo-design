import { useCallback, useEffect, useRef, useState } from "react";
import { useMobileCanvasGestures } from "../use_mobile_canvas_gestures.js";
import { zoomCameraAt } from "../image_editor_helpers.js";
import { useDesignStore } from "../../../store/design_store.js";

/** Keep touch panel gestures and canvas pinch routing in one lifecycle. */
export function useEditorMobilePanels({
  isNarrow,
  engine,
  multi,
  setEditorCamera,
  freeStageRef,
  editorRootRef,
  panGestureRef,
  spaceRef,
  undo,
  redo,
}) {
  const [mobileLayersExpanded, setMobileLayersExpanded] = useState(false);
  const [mobilePropertiesExpanded, setMobilePropertiesExpanded] = useState(false);
  const pinchMotionRef = useRef({ last: 0, vx: 0, vy: 0, frame: 0 });
  const stopPinchInertia = useCallback(() => {
    const motion = pinchMotionRef.current;
    if (motion.frame) cancelAnimationFrame(motion.frame);
    motion.frame = 0; motion.vx = 0; motion.vy = 0; motion.last = 0;
  }, []);
  const startPinchInertia = useCallback(() => {
    const motion = pinchMotionRef.current;
    let vx = Math.max(-2.5, Math.min(2.5, motion.vx));
    let vy = Math.max(-2.5, Math.min(2.5, motion.vy));
    if (Math.hypot(vx, vy) < 0.12) return;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(48, Math.max(1, now - last));
      last = now;
      const decay = Math.exp(-dt / 140);
      vx *= decay; vy *= decay;
      setEditorCamera((previous) => ({
        ...previous,
        panX: (previous.panX || 0) + vx * dt,
        panY: (previous.panY || 0) + vy * dt,
      }));
      motion.frame = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    motion.frame = requestAnimationFrame(step);
  }, [setEditorCamera]);
  // Touch delivers two pointermove events per frame (one per finger). Compose
  // the camera locally and publish it once per animation frame: the composed
  // camera is identical, but React renders half as often.
  const pinchFrameRef = useRef(null);
  const applyMobilePinch = useCallback(
    ({ isStart, isEnd, cancelled, factor, centerX, centerY, deltaX, deltaY }) => {
      if (isEnd) {
        if (!cancelled && multi) startPinchInertia(); else stopPinchInertia();
        return;
      }
      if (isStart) {
        stopPinchInertia();
        const queued = pinchFrameRef.current;
        if (queued?.frame) {
          cancelAnimationFrame(queued.frame);
          queued.frame = 0;
          if (queued.camera) setEditorCamera(queued.camera);
          queued.camera = null;
        }
        panGestureRef.current = null;
        if (freeStageRef.current) {
          freeStageRef.current.style.cursor = "default";
        }
        return;
      }
      const stage =
        freeStageRef.current ??
        editorRootRef.current?.querySelector('[data-testid="editor-pages"]');
      if (!stage) return;
      const bounds = stage.getBoundingClientRect();
      const point = { x: centerX - bounds.left, y: centerY - bounds.top };
      const now = performance.now();
      const motion = pinchMotionRef.current;
      if (motion.last) {
        const dt = Math.max(8, now - motion.last);
        motion.vx = motion.vx * 0.7 + (deltaX / dt) * 0.3;
        motion.vy = motion.vy * 0.7 + (deltaY / dt) * 0.3;
      }
      motion.last = now;
      if (multi) {
        const queued = pinchFrameRef.current ?? { camera: null, frame: 0 };
        const zoomed = zoomCameraAt(
          queued.camera ?? useDesignStore.getState().editorCamera,
          factor,
          point,
        );
        queued.camera = {
          ...zoomed,
          panX: zoomed.panX + deltaX,
          panY: zoomed.panY + deltaY,
        };
        if (!queued.frame) {
          queued.frame = requestAnimationFrame(() => {
            queued.frame = 0;
            const camera = queued.camera;
            queued.camera = null;
            if (camera) setEditorCamera(camera);
          });
        }
        pinchFrameRef.current = queued;
        return;
      }
      engine?.zoomAt?.(factor, point);
      engine?.panBy?.(deltaX, deltaY);
    },
    [engine, multi, setEditorCamera, freeStageRef, editorRootRef, panGestureRef, spaceRef, startPinchInertia, stopPinchInertia],
  );
  useEffect(() => () => {
    const queued = pinchFrameRef.current;
    if (queued?.frame) cancelAnimationFrame(queued.frame);
  }, []);
  const mobileCanvasGestures = useMobileCanvasGestures(undo, applyMobilePinch, redo);
  const mobilePanelDragRef = useRef(null);
  const suppressPanelClickRef = useRef(false);
  const onMobilePanelPointerDownCapture = useCallback(
    (event) => {
      if (!isNarrow || event.pointerType !== "touch") return;
      const panel = event.target.closest?.(
        '[data-testid="editor-layers-panel"], [data-testid="editor-properties-panel"]',
      );
      if (!panel) return;
      const panelId = panel.getAttribute("data-testid");
      const isExpanded =
        panelId === "editor-layers-panel"
          ? mobileLayersExpanded
          : mobilePropertiesExpanded;
      const bounds = panel.getBoundingClientRect();
      if (isExpanded && event.clientY > bounds.top + 56) return;
      mobilePanelDragRef.current = {
        pointerId: event.pointerId,
        startY: event.clientY,
        panelId,
        isExpanded,
        dragged: false,
      };
    },
    [isNarrow, mobileLayersExpanded, mobilePropertiesExpanded],
  );
  const onMobilePanelPointerMoveCapture = useCallback(
    (event) => {
      const drag = mobilePanelDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const deltaY = event.clientY - drag.startY;
      if (drag.isExpanded) {
        if (deltaY < -10) {
          mobilePanelDragRef.current = null;
          return;
        }
        if (deltaY < 10) return;
        event.preventDefault();
        event.stopPropagation();
        drag.dragged = true;
        if (deltaY < 28) return;
        if (drag.panelId === "editor-layers-panel") {
          setMobileLayersExpanded(false);
        } else {
          setMobilePropertiesExpanded(false);
        }
      } else {
        if (deltaY > 10) {
          mobilePanelDragRef.current = null;
          return;
        }
        if (deltaY > -10) return;
        event.preventDefault();
        event.stopPropagation();
        drag.dragged = true;
        if (deltaY > -28) return;
        if (drag.panelId === "editor-layers-panel") {
          setMobileLayersExpanded(true);
        } else {
          setMobilePropertiesExpanded(true);
        }
      }
    },
    [],
  );
  const onMobilePanelPointerUpCapture = useCallback((event) => {
    const drag = mobilePanelDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    suppressPanelClickRef.current = drag.dragged;
    mobilePanelDragRef.current = null;
  }, []);
  const onMobilePanelPointerCancelCapture = useCallback(() => {
    mobilePanelDragRef.current = null;
    suppressPanelClickRef.current = false;
  }, []);
  const onMobilePanelClickCapture = useCallback((event) => {
    if (!suppressPanelClickRef.current) return;
    suppressPanelClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  return {
    mobileLayersExpanded,
    mobilePropertiesExpanded,
    setMobileLayersExpanded,
    setMobilePropertiesExpanded,
    mobileCanvasGestures,
    onMobilePanelPointerDownCapture,
    onMobilePanelPointerMoveCapture,
    onMobilePanelPointerUpCapture,
    onMobilePanelPointerCancelCapture,
    onMobilePanelClickCapture,
  };
}
