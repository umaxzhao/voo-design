import { useCallback, useEffect, useRef } from "react";
import { useDesignStore } from "../../../store/design_store.js";
import { TOOL } from "../../editor/editor_constants.js";
import { dragArtboardPosition } from "../../editor/editor_artboard_positions.js";
import { sendCollabCursor } from "../../collab/use_collab.js";
import { shouldDragArtboardBody } from "../artboard-body-gesture.js";
import { adoptEnclosedSiblingsIntoFrame } from "../../editor/reparent-moved-roots.js";
import { canvasClickTarget } from "../../editor/frame-selection-unit.js";
import {
  resolveFreeDrawingStart,
  calculateFreeDrawingBox,
} from "../../editor/shape_snapping.js";

/** Shared-stage pan/selection and artboard title/body pointer ownership. */
const DRAWING_TOOLS = new Set([
  TOOL.FRAME, TOOL.SECTION, TOOL.RECT, TOOL.ELLIPSE, TOOL.LINE, TOOL.ARROW,
  TOOL.POLYGON, TOOL.STAR, TOOL.PEN, TOOL.CURVATURE_PEN, TOOL.FREE_PEN, TOOL.TEXT,
]);

export function isDrawingTool(tool) {
  return DRAWING_TOOLS.has(tool);
}

export function useEditorCanvasGestures({
  multi, visible, freeStageRef, freeMarqueeRef, spaceRef, panGestureRef, enginesRef,
  layoutById, cameraZoom, tool, focusedId, focusEditorPage,
  handleFocusCanvas, setCanvasBackgroundSelected, nodeIds: propNodeIds,
}) {
  const storeNodeIds = useDesignStore((state) => state.editingNodeIds);
  const nodeIds = propNodeIds ?? storeNodeIds ?? [];
  const drawingGestureRef = useRef(null);
  const marqueeGestureRef = useRef(null);
  const welcomeOpen = useDesignStore((state) => state.welcomeOpen);
  const panEditorCamera = useDesignStore((state) => state.panEditorCamera);
  const setEditorArtboardLayout = useDesignStore((state) => state.setEditorArtboardLayout);
  const moveEditorArtboard = useDesignStore((state) => state.moveEditorArtboard);
  const artboardDragRef = useRef(null);
  // Space arms the hand tool over the free canvas.
  useEffect(() => {
    if (!multi || !visible || welcomeOpen) return undefined;
    const isTyping = (t) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const setHand = (active) => {
      spaceRef.current = active;
      if (freeStageRef.current && !active) freeStageRef.current.style.cursor = "default";
    };
    const onKeyDown = (e) => {
      if (e.code !== "Space" || e.target.closest?.("[data-presentation-overlay]") || isTyping(e.target)) return;
      e.preventDefault();
      setHand(true);
    };
    const onKeyUp = (e) => { if (e.code === "Space") setHand(false); };
    const onBlur = () => setHand(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      setHand(false);
    };
  }, [multi, visible, welcomeOpen, freeStageRef, spaceRef]);

  const updateFreeMarqueeBox = useCallback(
    (rect) => {
      const el = freeMarqueeRef?.current;
      if (!el) return;
      if (!rect) {
        el.style.display = "none";
        return;
      }
      el.style.display = "block";
      el.style.left = `${rect.left}px`;
      el.style.top = `${rect.top}px`;
      el.style.width = `${rect.width}px`;
      el.style.height = `${rect.height}px`;
    },
    [freeMarqueeRef],
  );

  const applyFreeMarqueeSelection = useCallback(
    (gesture, clientX, clientY) => {
      const map = enginesRef.current;
      if (!map || typeof map.get !== "function") return false;
      const orderedIds = [];
      if (focusedId) orderedIds.push(focusedId);
      for (const id of nodeIds) {
        if (!orderedIds.includes(id)) orderedIds.push(id);
      }
      if (typeof map.keys === "function") {
        for (const id of map.keys()) {
          if (!orderedIds.includes(id)) orderedIds.push(id);
        }
      }
      let anySelected = false;
      for (const pageId of orderedIds) {
        const eng = map.get(pageId)?.engine;
        if (!eng?.toDocPoint || !eng?.selectWithin) continue;
        const p1 = eng.toDocPoint(gesture.startClientX, gesture.startClientY);
        const p2 = eng.toDocPoint(clientX, clientY);
        if (!p1 || !p2) continue;
        const docRect = {
          x: Math.min(p1.x, p2.x),
          y: Math.min(p1.y, p2.y),
          width: Math.abs(p2.x - p1.x),
          height: Math.abs(p2.y - p1.y),
        };
        const baseIds =
          gesture.additive && pageId === gesture.basePageId ? gesture.baseIds : null;
        eng.selectWithin(docRect, { add: baseIds });
        const selectedIds = eng.getSelectedIds?.() ?? [];
        if (selectedIds.length > 0) {
          anySelected = true;
          if (pageId !== focusedId) {
            focusEditorPage(pageId, { preserveCamera: true });
          }
          break;
        }
      }
      return anySelected;
    },
    [enginesRef, focusedId, focusEditorPage, nodeIds],
  );

  // Free-stage pointer gestures: Space / middle-button / Hand tool pans;
  // left-button drag in Select tool draws a Figma-style marquee selection box.
  const onFreePointerDown = useCallback((event) => {
    const targetId = focusedId || (nodeIds.length > 0 ? nodeIds[0] : null);
    const targetEngine = targetId ? enginesRef.current?.get(targetId)?.engine : null;
    // The tool prop trails the store by a render. A press right after arming
    // Hand (H, toolbar, touch) must pan, not start a marquee or a drawing.
    const liveTool = targetEngine?.getTool?.() ?? tool;
    const isPanTrigger = event.button === 1 || spaceRef.current || liveTool === TOOL.HAND;
    const isLeftClick = event.button === 0;

    if (!isPanTrigger && !isLeftClick) return;

    // Never pan or marquee when interacting with UI panels, menus, dialogs, form controls
    if (
      event.target.closest?.(
        '[role="dialog"], [role="menu"], [data-testid="editor-top-bar"], [data-testid="editor-toolbar"], [data-testid="editor-layers-panel"], [data-testid="editor-properties-panel"], [data-testid="agent-panel"], button, input, textarea, select',
      )
    ) {
      return;
    }

    // For plain left clicks without Space, let artboards handle their own selection/drawing/tools
    if (!isPanTrigger && event.target.closest?.("[data-editor-artboard]")) {
      return;
    }

    if (typeof document !== "undefined" && document.activeElement?.hasAttribute?.("data-canvas-text-overlay")) {
      document.activeElement.blur();
    }

    if (!isPanTrigger && targetEngine?.hasHandleUnder?.({ clientX: event.clientX, clientY: event.clientY })) {
      return;
    }

    // Drawing tools on the free canvas (outside artboards) draw on the primary/focused engine
    if (!isPanTrigger && isDrawingTool(tool)) {
      if (targetId && !focusedId) focusEditorPage(targetId);
      if (targetEngine) {
        event.preventDefault();
        try { freeStageRef.current?.setPointerCapture?.(event.pointerId); } catch {}
        const { point, rawPoint } = resolveFreeDrawingStart({ targetEngine, event });
        const node = tool === TOOL.SECTION ? targetEngine.addSectionAt?.(point)
          : tool === TOOL.FRAME ? targetEngine.addFrameAt(point, { intoFrame: true })
          : tool === TOOL.RECT ? targetEngine.addRectAt(point, { intoFrame: true })
          : tool === TOOL.ELLIPSE ? targetEngine.addEllipseAt(point, { intoFrame: true })
          : tool === TOOL.TEXT ? targetEngine.addTextAt(point, "", { intoFrame: true }) : null;
        if (node) {
          targetEngine.select(node.id);
          drawingGestureRef.current = {
            kind: tool, id: node.id, start: point, rawStart: rawPoint,
            engine: targetEngine, pointerId: event.pointerId,
          };
        }
      }
      return;
    }

    // Select tool left-drag on empty canvas: marquee box selection (never camera pan)
    if (!isPanTrigger && isLeftClick && tool === TOOL.SELECT) {
      event.preventDefault();
      try { freeStageRef.current?.setPointerCapture?.(event.pointerId); } catch {}
      const stageRect = freeStageRef.current?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      marqueeGestureRef.current = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        stageLeft: stageRect.left,
        stageTop: stageRect.top,
        additive: Boolean(event.shiftKey),
        basePageId: targetId,
        baseIds: targetEngine?.getSelectedIds?.() ?? [],
        moved: false,
      };
      return;
    }

    if (!isPanTrigger) return;

    // Middle-button drag, space+drag, or Hand tool: start panning camera
    event.preventDefault();
    event.stopPropagation();

    try { freeStageRef.current?.setPointerCapture?.(event.pointerId); } catch {}
    const stage = freeStageRef.current;
    if (stage) stage.style.cursor = "grabbing";

    panGestureRef.current = {
      pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY,
      startX: event.clientX, startY: event.clientY, moved: false,
      button: event.button, panTrigger: isPanTrigger,
    };
  }, [enginesRef, focusedId, focusEditorPage, freeStageRef, nodeIds, panGestureRef, spaceRef, tool]);
  const lastCollabCursorSentRef = useRef(0);
  const handleCollabCursorMove = useCallback((event) => {
    const now = performance.now();
    if (now - lastCollabCursorSentRef.current < 50) return;
    lastCollabCursorSentRef.current = now;
    const stage = freeStageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cam = useDesignStore.getState().editorCamera || { panX: 0, panY: 0, zoom: 1 };
    const z = cam.zoom || 1;
    const x = (event.clientX - rect.left - (cam.panX || 0)) / z;
    const y = (event.clientY - rect.top - (cam.panY || 0)) / z;
    sendCollabCursor({ x, y });
  }, [freeStageRef]);
  const onFreePointerMove = useCallback(
    (event) => {
      handleCollabCursorMove(event);
      const drawing = drawingGestureRef.current;
      if (drawing && drawing.pointerId === event.pointerId) {
        const box = calculateFreeDrawingBox({ engine: drawing.engine, event, drawing });
        drawing.engine.updateNode(drawing.id, box, { commit: false });
        return;
      }

      const marquee = marqueeGestureRef.current;
      if (marquee && marquee.pointerId === event.pointerId) {
        const dist = Math.hypot(
          event.clientX - marquee.startClientX,
          event.clientY - marquee.startClientY,
        );
        if (!marquee.moved && dist < 3) return;
        marquee.moved = true;
        updateFreeMarqueeBox({
          left: Math.min(marquee.startClientX, event.clientX) - marquee.stageLeft,
          top: Math.min(marquee.startClientY, event.clientY) - marquee.stageTop,
          width: Math.abs(event.clientX - marquee.startClientX),
          height: Math.abs(event.clientY - marquee.startClientY),
        });
        applyFreeMarqueeSelection(marquee, event.clientX, event.clientY);
        return;
      }

      const gesture = panGestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const dx = event.clientX - gesture.lastX;
      const dy = event.clientY - gesture.lastY;
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;

      if (!gesture.moved) {
        const totalDist = Math.hypot(
          event.clientX - (gesture.startX ?? gesture.lastX),
          event.clientY - (gesture.startY ?? gesture.lastY),
        );
        // Middle button or space drag pans immediately (threshold 1px)
        const threshold = gesture.panTrigger || gesture.button === 1 || spaceRef.current ? 1 : 4;
        if (totalDist < threshold) return;
        gesture.moved = true;
      }

      panEditorCamera(dx, dy);
    },
    [applyFreeMarqueeSelection, handleCollabCursorMove, panEditorCamera, panGestureRef, spaceRef, updateFreeMarqueeBox],
  );
  const onFreePointerUp = useCallback(
    (event) => {
      const drawing = drawingGestureRef.current;
      if (drawing && drawing.pointerId === event.pointerId) {
        drawingGestureRef.current = null;
        try { freeStageRef.current?.releasePointerCapture?.(event.pointerId); } catch {}
        const stage = freeStageRef.current;
        if (stage) stage.style.cursor = "default";
        const node = drawing.engine.getDocument()?.nodes?.find?.((n) => n.id === drawing.id);
        const tooSmall = !node || node.width < 4 || node.height < 4;
        if (tooSmall) {
          drawing.engine.removeNode(drawing.id);
          drawing.engine.select(null);
        } else {
          if (node.isSection || node.containerType === "section" || node.isFrame || node.frame) {
            const currentDoc = drawing.engine.getDocument?.();
            const adoptedDoc = currentDoc ? adoptEnclosedSiblingsIntoFrame(currentDoc, drawing.id) : currentDoc;
            if (adoptedDoc && adoptedDoc !== currentDoc) {
              drawing.engine.setDoc?.(adoptedDoc, { commit: false });
            }
          }
          drawing.engine.select(drawing.id);
          drawing.engine.commit?.("editor.pointer.draw");
          drawing.engine.setTool?.(TOOL.SELECT);
        }
        return;
      }

      const marquee = marqueeGestureRef.current;
      if (marquee && marquee.pointerId === event.pointerId) {
        marqueeGestureRef.current = null;
        updateFreeMarqueeBox(null);
        try { freeStageRef.current?.releasePointerCapture?.(event.pointerId); } catch {}
        if (marquee.moved) {
          const selected = applyFreeMarqueeSelection(marquee, event.clientX, event.clientY);
          if (selected) setCanvasBackgroundSelected(false);
        } else if (!marquee.additive) {
          // A plain click still selects what is painted under it: a Frame's
          // empty surface picks the Frame, a visible child picks the child.
          // Only a click on genuinely empty canvas clears the selection.
          const pageId = marquee.basePageId ?? focusedId ?? nodeIds[0] ?? null;
          const engine = pageId ? enginesRef.current.get(pageId)?.engine : null;
          const docPoint = engine?.toDocPoint?.(event.clientX, event.clientY);
          const hit = docPoint ? engine?.nodeAtPoint?.(docPoint) : null;
          if (hit && engine) {
            const target = canvasClickTarget(engine.getDocument(), hit) ?? hit;
            if (typeof engine.selectExactly === "function") engine.selectExactly([target.id]);
            else engine.select?.(target.id);
            setCanvasBackgroundSelected(false);
            if (pageId !== focusedId) focusEditorPage(pageId, { preserveCamera: true });
            return;
          }
          setCanvasBackgroundSelected(true);
          enginesRef.current.get(focusedId)?.engine?.select?.(null);
          if (multi && nodeIds.length > 1) {
            focusEditorPage(null);
          } else if (nodeIds.length > 0 && !focusedId) {
            focusEditorPage(nodeIds[0]);
          }
        }
        return;
      }

      const gesture = panGestureRef.current;
      if (gesture?.pointerId !== event.pointerId) return;
      panGestureRef.current = null;

      try { freeStageRef.current?.releasePointerCapture?.(event.pointerId); } catch {}
      const stage = freeStageRef.current;
      if (stage) stage.style.cursor = "default";

      // A bare left-click on empty canvas (never dragged) deselects the focused
      // page and its selection when there are multiple pages.
      // When there is only one page, clicking empty canvas must not deselect/unfocus
      // the active page, or ensure focusedId falls back to the current artboard.
      if (!gesture.moved && gesture.button === 0 && !gesture.panTrigger && !spaceRef.current) {
        setCanvasBackgroundSelected(true);
        enginesRef.current.get(focusedId)?.engine?.select?.(null);
        if (multi && nodeIds.length > 1) {
          focusEditorPage(null);
        } else if (nodeIds.length > 0 && !focusedId) {
          focusEditorPage(nodeIds[0]);
        }
      }
    },
    [applyFreeMarqueeSelection, enginesRef, focusedId, focusEditorPage, freeStageRef, multi, nodeIds, panGestureRef, setCanvasBackgroundSelected, spaceRef, updateFreeMarqueeBox],
  );

  // Space-drag on a title keeps the camera pan gesture available.
  const onTitlePanDown = useCallback((event) => {
    if (
      event.button !== 0 ||
      event.target.closest?.(
        "button, input, textarea, [role=dialog], [role=menu]",
      )
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    try {
      // Capture on the title label itself so the drag's move/up retarget here,
      // independent of the (non-capturing) free-stage handlers.
      event.currentTarget?.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic pointers cannot be captured; move/up still work.
    }
    panGestureRef.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      button: event.button,
    };
  }, [panGestureRef]);

  const onTitlePointerDown = useCallback(
    (nodeId, event) => {
      if (spaceRef.current) {
        onTitlePanDown(event);
        return;
      }
      if (
        event.button !== 0 ||
        event.target.closest?.(
          "button, input, textarea, [role=dialog], [role=menu]",
        )
      )
        return;
      // The title is Select/Hand chrome. A drawing tool must never turn its
      // press into an artboard move: that move lives in the layout store, not
      // document history, so Undo would skip the Frame the user dragged.
      const liveTool =
        enginesRef.current.get(nodeId)?.engine?.getTool?.() ?? tool;
      if (liveTool === TOOL.HAND) {
        onTitlePanDown(event);
        return;
      }
      if (liveTool !== TOOL.SELECT) return;
      const layout = layoutById.get(nodeId) ?? { x: 0, y: 0 };
      event.preventDefault();
      event.stopPropagation();
      try {
        event.currentTarget?.setPointerCapture?.(event.pointerId);
      } catch {
        // Synthetic pointers can complete through the move/up handlers.
      }
      artboardDragRef.current = {
        pointerId: event.pointerId,
        nodeId,
        start: { x: layout.x, y: layout.y },
        clientX: event.clientX,
        clientY: event.clientY,
        next: { x: layout.x, y: layout.y },
        moved: false,
      };
    },
    [enginesRef, layoutById, onTitlePanDown, spaceRef, tool],
  );

  const onTitlePointerMove = useCallback(
    (event) => {
      const gesture = artboardDragRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) {
        onFreePointerMove(event);
        return;
      }
      const dx = event.clientX - gesture.clientX;
      const dy = event.clientY - gesture.clientY;
      if (!gesture.moved && Math.hypot(dx, dy) < 3) return;
      const next = dragArtboardPosition(
        gesture.start,
        { x: dx, y: dy },
        cameraZoom,
      );
      if (!next) return;
      gesture.moved = true;
      gesture.next = next;
      const board =
        event.currentTarget?.closest?.("[data-editor-artboard]") ??
        document.querySelector(
          `[data-editor-artboard][data-node-id="${gesture.nodeId}"]`,
        );
      if (board) {
        board.style.left = `${next.x * cameraZoom}px`;
        board.style.top = `${next.y * cameraZoom}px`;
      }
      const layout = layoutById.get(gesture.nodeId);
      if (layout)
        setEditorArtboardLayout(gesture.nodeId, { ...layout, ...next });
    },
    [cameraZoom, layoutById, onFreePointerMove, setEditorArtboardLayout],
  );

  const onTitlePointerUp = useCallback(
    (event) => {
      const gesture = artboardDragRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) {
        onFreePointerUp(event);
        return;
      }
      artboardDragRef.current = null;
      try {
        event.currentTarget?.releasePointerCapture?.(event.pointerId);
      } catch {
        // The browser may release capture before pointercancel arrives.
      }
      const cancelled = event.type === "pointercancel";
      if (!gesture.moved) {
        // A plain click on a Frame surface selects the node under the pointer;
        // only a click on genuinely empty canvas falls back to the background.
        if (!cancelled) {
          const engine = enginesRef.current.get(gesture.nodeId)?.engine;
          const docPoint = engine?.toDocPoint?.(event.clientX, event.clientY);
          const hit = docPoint ? engine?.nodeAtPoint?.(docPoint) : null;
          if (hit && engine) {
            const target = canvasClickTarget(engine.getDocument(), hit) ?? hit;
            if (typeof engine.selectExactly === "function") engine.selectExactly([target.id]);
            else engine.select?.(target.id);
          } else {
            handleFocusCanvas(gesture.nodeId);
          }
        }
        return;
      }
      if (cancelled) {
        const board =
          event.currentTarget?.closest?.("[data-editor-artboard]") ??
          document.querySelector(
            `[data-editor-artboard][data-node-id="${gesture.nodeId}"]`,
          );
        if (board) {
          board.style.left = `${gesture.start.x * cameraZoom}px`;
          board.style.top = `${gesture.start.y * cameraZoom}px`;
        }
        const layout = layoutById.get(gesture.nodeId);
        if (layout) setEditorArtboardLayout(gesture.nodeId, { ...layout, ...gesture.start });
        return;
      }
      moveEditorArtboard(gesture.nodeId, gesture.next);
    },
    [
      cameraZoom,
      enginesRef,
      handleFocusCanvas,
      layoutById,
      moveEditorArtboard,
      onFreePointerUp,
      setEditorArtboardLayout,
    ],
  );

  /**
   * Empty frame body can drag the frame; artwork keeps its own pointer events
   * so an unselected object can be selected and moved on the first gesture.
   */
  const onArtboardBodyPointerDown = useCallback(
    (nodeId, event) => {
      if (event.button !== 0 || spaceRef.current) return;
      if (
        event.target.closest?.(
          "[data-editor-artboard-title], button, input, textarea, [role=dialog], [role=menu], [role=separator], [data-interactive]",
        )
      )
        return;
      const targetEngine = enginesRef.current.get(nodeId)?.engine;
      // Read the live engine tool, not only the render-time prop: a page
      // focused by this same press may still show Select until React commits.
      if ((targetEngine?.getTool?.() ?? tool) !== TOOL.SELECT) return;
      if (!shouldDragArtboardBody(targetEngine, event.clientX, event.clientY)) return;
      focusEditorPage(nodeId, { preserveCamera: true });
      const board = event.currentTarget;
      onTitlePointerDown(nodeId, event);
      if (!artboardDragRef.current) return;
      const move = (e) => onTitlePointerMove(e);
      const up = (e) => {
        onTitlePointerUp(e);
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true);
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
    },
    [enginesRef, tool, onTitlePointerDown, onTitlePointerMove, onTitlePointerUp, spaceRef],
  );

  return { onFreePointerDown, onFreePointerMove, onFreePointerUp,
    onTitlePointerDown, onTitlePointerMove, onTitlePointerUp, onArtboardBodyPointerDown };
}
