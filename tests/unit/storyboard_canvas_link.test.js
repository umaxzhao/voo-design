import { describe, expect, it } from "vitest";
import { NOIR_PERFUME_SHOTS } from "../fixtures/storyboard_planning_noir.js";
import {
  STORYBOARD_FRAME_FIELD as F,
  STORYBOARD_FRAME_ROLE as R,
  applyStoryboardCanvasPlan,
  consumeCanvasEdits,
  contentBounds,
  formatTimecode,
  frameMetadataForShot,
  indexStoryboardFrames,
  markShotFrameEdited,
  markShotFrameSynced,
  moveShotFrame,
  nearestShotFrame,
  outputFrameNodeId,
  planExplicitStoryboardPlacement,
  planStoryboardCanvasSync,
  shotFrameNodeId,
  shotIdsForSelection,
  shotTimeline,
  storyboardFrameSummary,
} from "../../src/canvas/storyboard/storyboard_canvas_link.js";
import {
  SHOT_STATE,
  applyBoardAction,
  boardReducer,
  createBoard,
  createBoardHistory,
  deserializeBoardFromDocument,
  isApprovalValid,
  redoBoard,
  serializeBoardForDocument,
  undoBoard,
} from "../../src/canvas/storyboard/storyboard_state.js";

const BOARD_ID = "noir-board";
const CAMERA_MOVES = ["pushIn", "orbit", "static", "follow", "pullOut"];

function noirBoard() {
  return createBoard({
    id: BOARD_ID,
    mode: "video_model",
    shots: NOIR_PERFUME_SHOTS.map((shot, index) => ({
      ...shot,
      cameraMove: CAMERA_MOVES[index],
      moveSpeed: "slow",
      state: "ready",
      thumbnail: `data:image/png;base64,NOIR${index}`,
    })),
  });
}

function existing() {
  return { id: "page-title", kind: "text", x: 0, y: 0, width: 200, height: 40, text: "NOIR" };
}

function placed(board = noirBoard(), nodes = [existing()]) {
  const plan = planExplicitStoryboardPlacement({ board, nodes });
  return { plan, nodes: applyStoryboardCanvasPlan(nodes, plan) };
}

describe("storyboard canvas link", () => {
  it("places NOIR 2/4/3/3/3 as one Frame per shot plus one film Frame, outside existing content", () => {
    const board = noirBoard();
    const { plan, nodes } = placed(board);
    expect(plan.inserts).toHaveLength(5);
    expect(plan.output?.id).toBe(outputFrameNodeId(BOARD_ID));

    const index = indexStoryboardFrames(nodes, { boardId: BOARD_ID });
    expect(index.byShot.size).toBe(5);
    expect(index.outputs).toHaveLength(1);
    expect(index.duplicates).toEqual([]);
    expect(index.byShot.get("noir-01").id).toBe(shotFrameNodeId(BOARD_ID, "noir-01"));

    const first = index.byShot.get("noir-01");
    expect(first.name).toBe("01 · 00:02");
    expect(first[F.START]).toBe(0);
    expect(first[F.END]).toBe(2);
    expect(index.byShot.get("noir-02")[F.START]).toBe(2);
    expect(index.byShot.get("noir-02")[F.END]).toBe(6);
    expect(index.byShot.get("noir-05")[F.END]).toBe(15);
    expect(shotTimeline(board.shots).at(-1).end).toBe(15);

    // The storyboard lands to the right of the page content, never on top.
    const bounds = contentBounds(nodes, { boardId: BOARD_ID });
    expect(bounds.x).toBe(0);
    expect(first.x).toBeGreaterThan(200);
    // Existing content is untouched by reference.
    expect(nodes.find((node) => node.id === "page-title")).toBe(nodes[0]);
    expect(nodes[0]).toEqual(existing());
  });

  it("indexes Frame containers only, never child layers that inherit the shot id", () => {
    const { nodes } = placed();
    const frame = nodes.find((node) => node.id === shotFrameNodeId(BOARD_ID, "noir-01"));
    const children = ["preview", "logo", "caption"].map((role) => ({
      id: `${frame.id}-${role}`,
      parentId: frame.id,
      kind: "text",
      isFrame: false,
      [F.BOARD]: BOARD_ID,
      [F.SHOT]: "noir-01",
      [F.ROLE]: R.SHOT,
    }));
    const index = indexStoryboardFrames([frame, ...children], { boardId: BOARD_ID });
    expect(index.byShot.get("noir-01").id).toBe(frame.id);
    expect(index.duplicates).toEqual([]);
  });

  it("never places Frames implicitly: opening a board only reports missing shots", () => {
    const board = noirBoard();
    const nodes = [existing()];
    const plan = planStoryboardCanvasSync({ board, nodes });
    expect(plan.inserts).toEqual([]);
    expect(plan.missing).toHaveLength(5);
    expect(applyStoryboardCanvasPlan(nodes, plan)).toBe(nodes);
  });

  it("is idempotent: a second sync inserts and updates nothing", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const again = planStoryboardCanvasSync({ board, nodes, placeMissing: true });
    expect(again.inserts).toEqual([]);
    expect(again.updates).toEqual([]);
    expect(again.output).toBeNull();
    expect(applyStoryboardCanvasPlan(nodes, again)).toBe(nodes);
  });

  it("resolves child layers to their shot Frame and leaves ordinary Frames alone", () => {
    const { nodes: base } = placed();
    const shotFrame = indexStoryboardFrames(base, { boardId: BOARD_ID }).byShot.get("noir-03");
    const nodes = [
      ...base,
      { id: "logo-layer", kind: "image", parentId: shotFrame.id },
      { id: "nested-text", kind: "text", parentId: "logo-layer" },
      { id: "plain-frame", kind: "group", isFrame: true, frame: true },
      { id: "plain-child", kind: "text", parentId: "plain-frame" },
    ];
    expect(nearestShotFrame(nodes, "nested-text")?.id).toBe(shotFrame.id);
    expect(nearestShotFrame(nodes, "plain-child")).toBeNull();
    expect(shotIdsForSelection(nodes, ["nested-text", "logo-layer", shotFrame.id, "plain-child"])).toEqual([
      "noir-03",
    ]);
  });

  it("moves a Frame without touching shot order or timing", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const frameId = indexStoryboardFrames(nodes, { boardId: BOARD_ID }).byShot.get("noir-01").id;
    const moved = moveShotFrame(nodes, frameId, { x: 999, y: 123 });
    expect(moved.find((node) => node.id === frameId)).toMatchObject({ x: 999, y: 123 });
    expect(board.shots.map((shot) => shot.duration)).toEqual([2, 4, 3, 3, 3]);
    expect(shotTimeline(board.shots).map((entry) => entry.start)).toEqual([0, 2, 6, 9, 12]);
    // Geometry is not metadata, so the next sync has nothing to fix.
    expect(planStoryboardCanvasSync({ board, nodes: moved, placeMissing: true }).updates).toEqual([]);
  });

  it("reorders by shot id, keeping every Frame on its own shot", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const reordered = boardReducer(board, { type: "shot_move", from: 0, to: 2 });
    const plan = planStoryboardCanvasSync({ board: reordered, nodes, placeMissing: true });
    expect(plan.inserts).toEqual([]);
    const next = applyStoryboardCanvasPlan(nodes, plan);
    const index = indexStoryboardFrames(next, { boardId: BOARD_ID });
    expect(index.byShot.get("noir-01").id).toBe(shotFrameNodeId(BOARD_ID, "noir-01"));
    expect(index.byShot.get("noir-01")[F.INDEX]).toBe(2);
    expect(index.byShot.get("noir-03")[F.INDEX]).toBe(1);
    expect(reordered.shots.map((shot) => shot.duration)).toEqual([4, 3, 2, 3, 3]);
    expect(shotTimeline(reordered.shots).at(-1).end).toBe(15);
  });

  it("keeps the old Frame when a shot is deleted, without touching other shots", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const removed = boardReducer(board, { type: "shot_remove", index: 1 });
    const plan = planStoryboardCanvasSync({ board: removed, nodes, placeMissing: true });
    expect(plan.inserts).toEqual([]);
    expect(plan.orphans).toEqual([{ shotId: "noir-02", frameId: shotFrameNodeId(BOARD_ID, "noir-02") }]);
    const next = applyStoryboardCanvasPlan(nodes, plan);
    const index = indexStoryboardFrames(next, { boardId: BOARD_ID });
    expect(index.byShot.get("noir-02").id).toBe(shotFrameNodeId(BOARD_ID, "noir-02"));
    expect(index.byShot.get("noir-01").id).toBe(shotFrameNodeId(BOARD_ID, "noir-01"));
    expect(index.byShot.get("noir-03").id).toBe(shotFrameNodeId(BOARD_ID, "noir-03"));
  });

  it("copies a shot into a new id and a new Frame without crossing wires", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const copied = { ...board.shots[0], id: "noir-01-copy" };
    const extended = boardReducer(board, {
      type: "shots_replace",
      shots: [...board.shots, copied],
    });
    const plan = planStoryboardCanvasSync({ board: extended, nodes, placeMissing: true });
    expect(plan.inserts.map((entry) => entry.shotId)).toEqual(["noir-01-copy"]);
    expect(plan.inserts[0].id).not.toBe(shotFrameNodeId(BOARD_ID, "noir-01"));
    const next = applyStoryboardCanvasPlan(nodes, plan);
    const index = indexStoryboardFrames(next, { boardId: BOARD_ID });
    expect(index.byShot.get("noir-01").id).toBe(shotFrameNodeId(BOARD_ID, "noir-01"));
    expect(index.byShot.get("noir-01-copy").id).toBe(plan.inserts[0].id);
    expect(index.duplicates).toEqual([]);
  });

  it("undo and redo restore board metadata without duplicating Frames", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    let history = createBoardHistory(board);
    history = applyBoardAction(history, { type: "shot_move", from: 0, to: 4 });
    history = applyBoardAction(history, { type: "shot_remove", index: 2 });
    let current = applyStoryboardCanvasPlan(nodes, planStoryboardCanvasSync({ board: history.present, nodes, placeMissing: true }));

    history = undoBoard(history);
    const undoPlan = planStoryboardCanvasSync({ board: history.present, nodes: current, placeMissing: true });
    expect(undoPlan.inserts).toEqual([]);
    current = applyStoryboardCanvasPlan(current, undoPlan);
    let index = indexStoryboardFrames(current, { boardId: BOARD_ID });
    expect(index.byShot.get("noir-01")[F.INDEX]).toBe(4);
    expect(index.byShot.get("noir-03")[F.INDEX]).toBe(1);

    history = redoBoard(history);
    const redoPlan = planStoryboardCanvasSync({ board: history.present, nodes: current, placeMissing: true });
    expect(redoPlan.inserts).toEqual([]);
    current = applyStoryboardCanvasPlan(current, redoPlan);
    index = indexStoryboardFrames(current, { boardId: BOARD_ID });
    expect(index.byShot.get("noir-01")[F.INDEX]).toBe(3);
    expect(index.byShot.get("noir-03").id).toBe(shotFrameNodeId(BOARD_ID, "noir-03"));
    expect(index.duplicates).toEqual([]);
  });

  it("keeps the old film, marks it outdated, drops the approval and ignores the old async result", () => {
    const oldAsset = { url: "blob:old-film", assetHash: "old-hash", duration: 2 };
    let board = createBoard({
      id: BOARD_ID,
      mode: "video_model",
      shots: [{ id: "noir-01", duration: 2, action: "first", state: "completed", videoAsset: oldAsset }],
    });
    board = boardReducer(board, { type: "approve", index: 0 });
    expect(isApprovalValid(board, board.shots[0])).toBe(true);

    board = boardReducer(board, {
      type: "submit",
      shotId: "noir-01",
      receipt: {
        id: "receipt-1",
        shotId: "noir-01",
        versionHash: board.shots[0].versionHash,
        outcome: "submitting",
      },
    });
    expect(board.shots[0].state).toBe(SHOT_STATE.GENERATING);

    // Edit while generating: the old film is kept, the approval becomes history.
    board = boardReducer(board, { type: "shot_patch", shotId: "noir-01", patch: { action: "second" } });
    expect(board.shots[0].state).toBe(SHOT_STATE.OUTDATED);
    expect(board.shots[0].videoAsset).toEqual(oldAsset);
    expect(board.approvals["noir-01"]).toBeUndefined();
    expect(board.approvalHistory.some((approval) => approval.shotId === "noir-01")).toBe(true);

    // The in-flight result for the old version must not overwrite the edit.
    board = boardReducer(board, {
      type: "generation_result",
      receiptId: "receipt-1",
      asset: { url: "blob:stale" },
      assetHash: "stale-hash",
    });
    expect(board.shots[0].videoAsset).toEqual(oldAsset);
    expect(board.receipts.find((receipt) => receipt.id === "receipt-1").outcome).toBe("stale");
    // Nothing was submitted automatically.
    expect(board.receipts).toHaveLength(1);
  });

  it("turns a canvas edit into one signal that disappears once the board consumes it", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const frameId = shotFrameNodeId(BOARD_ID, "noir-01");
    const edited = markShotFrameEdited(nodes, frameId);
    const plan = planStoryboardCanvasSync({ board, nodes: edited, placeMissing: true });
    expect(plan.canvasEdits).toEqual([{ shotId: "noir-01", frameId, edit: 1, synced: 0 }]);
    const synced = markShotFrameSynced(edited, frameId);
    expect(planStoryboardCanvasSync({ board, nodes: synced, placeMissing: true }).canvasEdits).toEqual([]);
  });

  it("retires a canvas edit drawn against an older board version instead of applying it", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const frameId = shotFrameNodeId(BOARD_ID, "noir-01");
    const edited = markShotFrameEdited(nodes, frameId);
    const newer = boardReducer(board, {
      type: "shot_patch",
      shotId: "noir-01",
      patch: { duration: 7 },
    });
    expect(newer.shots[0].versionHash).not.toBe(board.shots[0].versionHash);
    const plan = planStoryboardCanvasSync({ board: newer, nodes: edited, placeMissing: true });
    expect(plan.canvasEdits).toEqual([]);
    expect(plan.staleEdits).toHaveLength(1);
    expect(plan.staleEdits[0].shotId).toBe("noir-01");
    const retired = applyStoryboardCanvasPlan(edited, plan);
    const frame = retired.find((node) => node.id === frameId);
    expect(frame[F.SYNCED_EDIT]).toBe(frame[F.EDIT]);
    // A stale signal is never consumed as a board patch.
    const consumed = consumeCanvasEdits({ board: newer, nodes: retired, plan });
    expect(consumed.board).toBe(newer);
    expect(consumed.actions).toEqual([]);
  });

  it("applies a canvas edit to the board preview without repeating it", () => {
    const board = noirBoard();
    const { nodes } = placed(board);
    const frameId = shotFrameNodeId(BOARD_ID, "noir-01");
    const edited = markShotFrameEdited(nodes, frameId);
    const plan = planStoryboardCanvasSync({ board, nodes: edited, placeMissing: true });
    const consumed = consumeCanvasEdits({
      board,
      nodes: edited,
      plan,
      patchForShot: () => ({ thumbnail: "data:image/png;base64,EDITED" }),
    });
    expect(consumed.actions).toEqual([
      { type: "shot_patch", shotId: "noir-01", patch: { thumbnail: "data:image/png;base64,EDITED" } },
    ]);
    expect(consumed.board.shots[0].thumbnail).toBe("data:image/png;base64,EDITED");
    expect(consumed.board.shots[0].versionHash).not.toBe(board.shots[0].versionHash);
    expect(planStoryboardCanvasSync({ board: consumed.board, nodes: consumed.nodes, placeMissing: true }).canvasEdits).toEqual([]);
    // Second consume is a no-op and keeps references.
    const again = consumeCanvasEdits({ board: consumed.board, nodes: consumed.nodes, plan });
    expect(again.board).toBe(consumed.board);
    expect(again.nodes).toBe(consumed.nodes);
  });

  it("survives a .voo cold reopen with the mapping and layers, but no resumed permission", () => {
    let board = noirBoard();
    board = boardReducer(board, { type: "approve", index: 0 });
    board = boardReducer(board, {
      type: "submit",
      shotId: board.shots[0].id,
      receipt: {
        id: "receipt-reopen",
        shotId: board.shots[0].id,
        versionHash: board.shots[0].versionHash,
        outcome: "submitting",
      },
    });
    const { nodes } = placed(board);
    const child = { id: "noir-logo", kind: "text", parentId: shotFrameNodeId(BOARD_ID, "noir-01"), text: "NOIR" };
    const savedNodes = JSON.parse(JSON.stringify([...nodes, child]));
    const savedBoard = JSON.parse(JSON.stringify(serializeBoardForDocument(board)));

    const reopenedBoard = deserializeBoardFromDocument(savedBoard);
    const reopenedNodes = savedNodes;
    const index = indexStoryboardFrames(reopenedNodes, { boardId: BOARD_ID });
    expect(index.byShot.get("noir-01").id).toBe(shotFrameNodeId(BOARD_ID, "noir-01"));
    expect(index.byShot.size).toBe(5);
    expect(nearestShotFrame(reopenedNodes, "noir-logo")?.id).toBe(shotFrameNodeId(BOARD_ID, "noir-01"));
    expect(reopenedBoard.shots[0].state).toBe(SHOT_STATE.FAILED);
    expect(reopenedBoard.recovery.pending).toEqual([]);
    expect(reopenedBoard.receipts.find((receipt) => receipt.id === "receipt-reopen").outcome).toBe("failed");
    expect(planStoryboardCanvasSync({ board: reopenedBoard, nodes: reopenedNodes, placeMissing: true }).inserts).toEqual([]);
  });

  it("never overwrites unrelated content or deletes a duplicate Frame", () => {
    const board = noirBoard();
    const nodes = [existing()];
    const colliding = { id: shotFrameNodeId(BOARD_ID, "noir-01"), kind: "rect", x: 5000, y: 5000, width: 10, height: 10 };
    const plan = planExplicitStoryboardPlacement({ board, nodes: [...nodes, colliding] });
    const inserted = plan.inserts.find((entry) => entry.shotId === "noir-01");
    expect(inserted.id).not.toBe(colliding.id);
    const next = applyStoryboardCanvasPlan([...nodes, colliding], plan);
    expect(next.find((node) => node.id === colliding.id)).toBe(colliding);

    const duplicate = { ...indexStoryboardFrames(next, { boardId: BOARD_ID }).byShot.get("noir-01"), id: "manual-duplicate" };
    const withDuplicate = [...next, duplicate];
    const duplicatePlan = planStoryboardCanvasSync({ board, nodes: withDuplicate, placeMissing: true });
    expect(duplicatePlan.duplicates).toHaveLength(1);
    expect(duplicatePlan.inserts).toEqual([]);
    expect(applyStoryboardCanvasPlan(withDuplicate, duplicatePlan).some((node) => node.id === "manual-duplicate")).toBe(true);
  });

  it("formats timecode and summarises the board for the taskbar", () => {
    expect(formatTimecode(0)).toBe("00:00:00");
    expect(formatTimecode(2)).toBe("00:02:00");
    expect(formatTimecode(65.5)).toBe("01:05:15");
    const board = noirBoard();
    const { nodes } = placed(board);
    const summary = storyboardFrameSummary(nodes, board);
    expect(summary.boardId).toBe(BOARD_ID);
    expect(summary.totalSeconds).toBe(15);
    expect(summary.shots.map((shot) => shot.frameId)).toEqual(
      ["noir-01", "noir-02", "noir-03", "noir-04", "noir-05"].map((id) => shotFrameNodeId(BOARD_ID, id)),
    );
    expect(summary.outputFrameId).toBe(outputFrameNodeId(BOARD_ID));
    expect(summary.orphans).toEqual([]);
  });

  it("describes metadata outside the output rect", () => {
    const board = noirBoard();
    const meta = frameMetadataForShot(board.shots[1], 1, board);
    expect(meta.number).toBe("02");
    expect(meta.startTimecode).toBe("00:02:00");
    expect(meta.endTimecode).toBe("00:06:00");
    expect(meta.camera).toContain("orbits");
    expect(meta.state).toBe(SHOT_STATE.READY);
    expect(meta.label).toContain("02");
    expect(meta.label).toContain("00:04");
    expect(meta.startTimecode).toBe("00:02:00");
    expect(meta.endTimecode).toBe("00:06:00");
  });
});
