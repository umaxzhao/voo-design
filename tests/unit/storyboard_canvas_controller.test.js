import { describe, expect, it } from "vitest";
import { NOIR_PERFUME_SHOTS } from "../fixtures/storyboard_planning_noir.js";
import {
  STORYBOARD_FRAME_FIELD as F,
  indexStoryboardFrames,
  outputFrameNodeId,
  shotFrameNodeId,
} from "../../src/canvas/storyboard/storyboard_canvas_link.js";
import {
  STORYBOARD_CHILD_ROLE,
  shotChildNodeId,
} from "../../src/canvas/storyboard/storyboard_canvas_scene.js";
import {
  createStoryboardCanvasController,
  isFreshStoryboardBoard,
} from "../../src/canvas/storyboard/storyboard_canvas_controller.js";
import {
  boardReducer,
  createBoard,
  deserializeBoardFromDocument,
  serializeBoardForDocument,
} from "../../src/canvas/storyboard/storyboard_state.js";

const BOARD_ID = "noir-board";

function noirBoard() {
  return createBoard({
    id: BOARD_ID,
    mode: "video_model",
    shots: NOIR_PERFUME_SHOTS.map((shot, index) => ({
      ...shot,
      state: "ready",
      thumbnail: `data:image/png;base64,NOIR${index}`,
    })),
  });
}

/**
 * Minimal engine: a document, a linear history and the writes it received.
 * `commit` is what a user canvas edit does; `undo`/`redo` are the editor's.
 */
function fakeEngine(nodes = []) {
  let doc = { nodes, pages: [{ id: "page-1" }] };
  const past = [];
  const future = [];
  const writes = [];
  return {
    getDocument: () => doc,
    setDoc: (next, options = {}) => {
      past.push(doc);
      future.length = 0;
      doc = next;
      writes.push(options.name ?? null);
    },
    commit: (fn) => {
      past.push(doc);
      future.length = 0;
      doc = { ...doc, nodes: fn(doc.nodes) };
    },
    undo: () => {
      if (!past.length) return;
      future.push(doc);
      doc = past.pop();
    },
    redo: () => {
      if (!future.length) return;
      past.push(doc);
      doc = future.pop();
    },
    writes,
    historyDepth: () => past.length,
  };
}

function harness({ board = noirBoard(), nodes = [] } = {}) {
  const engine = fakeEngine(nodes);
  let current = board;
  const controller = createStoryboardCanvasController({
    getEngine: () => engine,
    getBoard: () => current,
    setBoard: (next) => {
      current = next;
    },
  });
  return { engine, controller, board: () => current };
}

describe("storyboard canvas controller", () => {
  it("places a new plan as editable Frames plus one separate result Frame", () => {
    const { engine, controller } = harness();
    const plan = controller.place();
    expect(plan.inserts).toHaveLength(5);
    expect(engine.writes).toEqual(["storyboard.place"]);
    const nodes = engine.getDocument().nodes;
    const index = indexStoryboardFrames(nodes, { boardId: BOARD_ID });
    expect(index.byShot.size).toBe(5);
    expect(index.outputs).toEqual([outputFrameNodeId(BOARD_ID)]);
    const shotFrame = index.byShot.get("noir-01");
    expect(shotFrame.isFrame).toBe(true);
    const children = nodes.filter((node) => node.parentId === shotFrame.id);
    expect(children.map((child) => child.storyboardChildRole)).toEqual([
      STORYBOARD_CHILD_ROLE.PREVIEW,
    ]);
    expect(
      children.find((child) => child.storyboardChildRole === STORYBOARD_CHILD_ROLE.PREVIEW).src,
    ).toBe("data:image/png;base64,NOIR0");
    // Idempotent: placing twice writes nothing new.
    controller.place();
    expect(engine.writes).toHaveLength(1);
  });

  it("never places an old document on open: only the explicit action does", () => {
    const board = noirBoard();
    expect(isFreshStoryboardBoard(board, Date.now() + 60_000)).toBe(false);
    const { engine, controller } = harness({ board });
    controller.sync();
    expect(engine.writes).toEqual([]);
    controller.place();
    expect(engine.writes).toEqual(["storyboard.place"]);
  });

  it("folds a canvas edit into one board patch and clears the signal", () => {
    const { engine, controller, board } = harness();
    controller.place();
    const nodes = engine.getDocument().nodes;
    const frameId = shotFrameNodeId(BOARD_ID, "noir-01");
    const previewId = shotChildNodeId(frameId, STORYBOARD_CHILD_ROLE.PREVIEW);
    engine.commit((list) =>
      list.map((node) =>
        node.id === previewId ? { ...node, src: "data:image/png;base64,EDITED" } : node,
      ),
    );
    controller.sync();
    const next = board();
    expect(next.shots[0].thumbnail).toBe("data:image/png;base64,EDITED");
    const frame = engine.getDocument().nodes.find((node) => node.id === frameId);
    expect(frame[F.EDIT]).toBe(1);
    expect(frame[F.SYNCED_EDIT]).toBe(1);
    const writes = engine.writes.length;
    controller.sync();
    expect(engine.writes).toHaveLength(writes);
    expect(board().shots[0].thumbnail).toBe("data:image/png;base64,EDITED");
  });

  it("treats undo as a known state, not a new edit, and retires a stale signal", () => {
    const { engine, controller, board } = harness();
    controller.place();
    const frameId = shotFrameNodeId(BOARD_ID, "noir-01");
    const previewId = shotChildNodeId(frameId, STORYBOARD_CHILD_ROLE.PREVIEW);
    engine.commit((list) =>
      list.map((node) =>
        node.id === previewId ? { ...node, src: "data:image/png;base64,EDITED" } : node,
      ),
    );
    controller.sync();
    const patched = board();
    engine.undo();
    controller.sync();
    // The board is newer than the undone Frame: the old signal never reapplies.
    expect(board()).toBe(patched);
    const frame = engine.getDocument().nodes.find((node) => node.id === frameId);
    expect(frame[F.SYNCED_EDIT]).toBe(frame[F.EDIT]);
    engine.redo();
    const writes = engine.writes.length;
    controller.sync();
    expect(engine.writes).toHaveLength(writes);
  });

  it("lets the board win on a version change and refreshes the Frame layers", () => {
    const { engine, controller, board } = harness();
    controller.place();
    const frameId = shotFrameNodeId(BOARD_ID, "noir-01");
    const before = engine.getDocument().nodes.find((node) => node.id === frameId);
    controller.sync();
    expect(board().shots[0].versionHash).toBe(before[F.VERSION]);
    // Board edited elsewhere (duration changes the version hash).
    const engineRef = engine;
    const current = board();
    const updated = boardReducer(current, {
      type: "shot_patch",
      shotId: "noir-01",
      patch: { duration: 7 },
    });
    expect(updated.shots[0].versionHash).not.toBe(current.shots[0].versionHash);
    const setBoard = updated;
    // Same controller, new board value through the getter.
    const controller2 = createStoryboardCanvasController({
      getEngine: () => engineRef,
      getBoard: () => setBoard,
      setBoard: () => {},
    });
    controller2.sync();
    const after = engine.getDocument().nodes.find((node) => node.id === frameId);
    expect(after[F.VERSION]).toBe(updated.shots[0].versionHash);
    expect(after.name).toBe("01 · 00:07");
  });

  it("keeps the mapping and layers through a .voo cold reopen", () => {
    const { engine, controller } = harness();
    controller.place();
    controller.setMovie({ assetId: "storyboard-movie:noir", url: "blob:movie" });
    const savedNodes = JSON.parse(JSON.stringify(engine.getDocument().nodes));
    const savedBoard = deserializeBoardFromDocument(
      JSON.parse(JSON.stringify(serializeBoardForDocument(noirBoard()))),
    );
    const reopened = harness({ board: savedBoard, nodes: savedNodes });
    reopened.controller.sync();
    expect(reopened.engine.writes).toEqual([]);
    const index = indexStoryboardFrames(reopened.engine.getDocument().nodes, {
      boardId: BOARD_ID,
    });
    expect(index.byShot.size).toBe(5);
    expect(index.outputs).toHaveLength(1);
    const outputChildren = reopened.engine
      .getDocument()
      .nodes.filter((node) => node.parentId === index.outputs[0]);
    expect(outputChildren.some((node) => node.kind === "video")).toBe(true);
    // Runtime state, not a resumed permission: reopening writes nothing, and
    // re-setting the same movie is a no-op.
    expect(reopened.engine.writes).toEqual([]);
    reopened.controller.setMovie({ assetId: "storyboard-movie:noir", url: "blob:movie" });
    expect(reopened.engine.writes).toEqual([]);
    reopened.controller.setMovie({ assetId: "storyboard-movie:noir2", url: "blob:movie2" });
    const withMovie = reopened.engine
      .getDocument()
      .nodes.filter((node) => node.parentId === index.outputs[0]);
    expect(withMovie.some((node) => node.kind === "video" && node.src === "blob:movie2")).toBe(true);
  });

  it("keeps the original shot Frames when a result movie is set", () => {
    const { engine, controller } = harness();
    controller.place();
    const before = engine.getDocument().nodes.filter((node) => node[F.ROLE] === "shot");
    controller.setMovie({ assetId: "storyboard-movie:noir", url: "blob:movie" });
    const after = engine.getDocument().nodes.filter((node) => node[F.ROLE] === "shot");
    expect(after.map((node) => node.id)).toEqual(before.map((node) => node.id));
    expect(engine.writes).toEqual(["storyboard.place", "storyboard.result"]);
  });

  it("never generates, submits or spends while placing and syncing", () => {
    const board = noirBoard();
    const { engine, controller, board: current } = harness({ board });
    controller.place();
    controller.sync();
    controller.setMovie({ assetId: "storyboard-movie:noir", url: "blob:movie" });
    controller.sync();
    for (const call of engine.writes) {
      expect(["storyboard.place", "storyboard.sync", "storyboard.result"]).toContain(call);
    }
    expect(current().receipts ?? []).toEqual(board.receipts ?? []);
    expect(current().shots.map((shot) => shot.state)).toEqual(
      board.shots.map((shot) => shot.state),
    );
  });
});
