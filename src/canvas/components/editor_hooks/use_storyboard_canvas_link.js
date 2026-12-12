/**
 * Runtime bridge: Storyboard board <-> editable canvas Frames.
 *
 * Mounted once per focused editor page (editor_page.jsx). All the integration
 * logic lives in storyboard_canvas_controller.js; this hook only binds it to
 * React, to the store board and to the page engine.
 *
 * No new visible control: a plan made in this session places itself, a board
 * restored from an old project waits for the explicit
 * `window.__vooStoryboardCanvas.place()` action, and the result Frame reuses
 * the existing Storyboard preview surface.
 */
import { useCallback, useEffect, useRef } from "react";
import { useDesignStore } from "../../../store/design_store.js";
import {
  createStoryboardCanvasController,
  isFreshStoryboardBoard,
} from "../../storyboard/storyboard_canvas_controller.js";
import { indexStoryboardFrames } from "../../storyboard/storyboard_canvas_link.js";

export function useStoryboardCanvasLink({
  engine,
  doc,
  active = true,
  readOnly = false,
  focused = true,
}) {
  const board = useDesignStore((state) => state.storyboardBoard);
  const setStoryboardBoard = useDesignStore((state) => state.setStoryboardBoard);
  const boardRef = useRef(board);
  boardRef.current = board;
  const engineRef = useRef(engine);
  engineRef.current = engine;
  const sessionStart = useRef(Date.now());
  const observedBoards = useRef(new Set());
  const controllerRef = useRef(null);
  if (!controllerRef.current) {
    controllerRef.current = createStoryboardCanvasController({
      getEngine: () => engineRef.current,
      getBoard: () => boardRef.current,
      setBoard: (next) => setStoryboardBoard(next),
    });
  }
  const controller = controllerRef.current;

  const place = useCallback(() => controller.place(), [controller]);
  const sync = useCallback(() => controller.sync(), [controller]);
  const setMovie = useCallback((movie) => controller.setMovie(movie), [controller]);
  const summary = useCallback(() => controller.summary(), [controller]);

  // A plan made in this session creates its Frames. A board that was already in
  // the document (or restored from an old project) is never placed silently:
  // it waits for the explicit place() action.
  useEffect(() => {
    if (!engine || !active || readOnly || !board?.shots?.length) return;
    if (observedBoards.current.has(board.id)) return;
    observedBoards.current.add(board.id);
    if (!isFreshStoryboardBoard(board, sessionStart.current)) return;
    const index = indexStoryboardFrames(engine.getDocument().nodes, {
      boardId: board.id,
    });
    if (index.byFrame.size > 0 || index.outputs.length > 0) return;
    place();
  }, [board, engine, active, readOnly, place]);

  // Every committed document change reconciles once; the stored content hash
  // makes the second pass a no-op, so there is no update loop.
  useEffect(() => {
    if (!engine || !active || readOnly || !board?.shots?.length) return;
    sync();
  }, [doc, board, engine, active, readOnly, sync]);

  // Imperative contract for the toolbar owner and the E2E driver.
  useEffect(() => {
    if (!focused || !active || readOnly || !engine || typeof window === "undefined") {
      return undefined;
    }
    const api = { place, sync, setMovie, summary };
    window.__vooStoryboardCanvas = api;
    return () => {
      if (window.__vooStoryboardCanvas === api) delete window.__vooStoryboardCanvas;
    };
  }, [focused, active, readOnly, engine, place, sync, setMovie, summary]);
}
