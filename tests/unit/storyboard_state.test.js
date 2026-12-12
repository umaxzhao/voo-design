import { describe, expect, it } from "vitest";
import { createShot } from "../../src/canvas/storyboard/storyboard_model.js";
import {
  BOARD_MODE,
  SHOT_STATE,
  applyBoardAction,
  boardReducer,
  boardView,
  canSubmitShot,
  createApproval,
  createBoard,
  createBoardHistory,
  deserializeBoardFromDocument,
  estimateBoardCost,
  isApprovalValid,
  normalizeBoard,
  normalizePricing,
  redoBoard,
  serializeBoardForDocument,
  shotVersionHash,
  undoBoard,
} from "../../src/canvas/storyboard/storyboard_state.js";

const pricing = normalizePricing({
  currency: "USD",
  image: { amount: 0.02, unit: "per still" },
  video: { amount: 0.1, unit: "per second" },
  llm: { available: false, reason: "localCostUnknown" },
});

function readyBoard({ mode = BOARD_MODE.VIDEO_MODEL } = {}) {
  const shot = createShot({
    action: "A runner turns the corner",
    thumbnail: "data:image/png;base64,AAAA",
    duration: 4,
  });
  return createBoard({
    id: "board-1",
    mode,
    pricing,
    shots: [shot],
  });
}

describe("storyboard board state", () => {
  it("maps legacy v1 shot states onto the seven states", () => {
    const board = normalizeBoard({
      shots: [
        { id: "a", state: "draft", action: "x" },
        { id: "b", state: "generated", action: "x" },
        { id: "c", state: "approved", action: "x" },
        { id: "d", state: "generating", action: "x" },
        { id: "e", state: "failed", action: "x" },
        { id: "f", state: "generated", action: "x", videoAsset: { url: "blob:x" } },
      ],
    });
    expect(board.shots.map((shot) => shot.state)).toEqual([
      "draft",
      "ready",
      "ready",
      "failed",
      "failed",
      "completed",
    ]);
  });

  it("binds an approval to the immutable shot version and invalidates only the touched shot", () => {
    let board = readyBoard();
    const [first] = board.shots;
    board = boardReducer(board, { type: "approve", index: 0 });
    expect(board.shots[0].state).toBe(SHOT_STATE.APPROVED);
    expect(isApprovalValid(board, board.shots[0])).toBe(true);
    expect(board.approvals[first.id].versionHash).toBe(shotVersionHash(first, board));

    board = boardReducer(board, {
      type: "shot_add",
      shot: createShot({ action: "Second shot", thumbnail: "data:image/png;base64,BBBB" }),
    });
    expect(isApprovalValid(board, board.shots[0])).toBe(true);
    expect(board.shots[1].state).toBe(SHOT_STATE.DRAFT);

    board = boardReducer(board, {
      type: "shot_patch",
      index: 0,
      patch: { action: "A different action" },
    });
    expect(board.shots[0].state).toBe(SHOT_STATE.OUTDATED);
    expect(isApprovalValid(board, board.shots[0])).toBe(false);
    expect(board.approvalHistory).toHaveLength(1);
  });

  it("normalizes an invalidated stored approval to outdated, not completed", () => {
    let board = readyBoard();
    board = boardReducer(board, { type: "approve", index: 0 });
    const edited = board.shots.map((shot) => ({ ...shot, action: "Edited elsewhere" }));
    board = boardReducer(board, { type: "shots_replace", shots: edited });
    expect(isApprovalValid(board, board.shots[0])).toBe(false);
    expect(board.shots[0].state).toBe(SHOT_STATE.OUTDATED);
  });

  it("keeps completed clips but invalidates approvals on a mode change", () => {
    let board = readyBoard();
    board = boardReducer(board, { type: "approve", index: 0 });
    board = boardReducer(board, {
      type: "generation_result",
      receiptId: "missing",
    });
    const shotId = board.shots[0].id;
    // Simulate a completed clip with a valid approval.
    board = boardReducer(board, {
      type: "submit",
      shotId,
      receipt: {
        id: "r1",
        shotId,
        versionHash: board.shots[0].versionHash,
        mode: BOARD_MODE.VIDEO_MODEL,
        kind: "video",
        outcome: "submitting",
      },
    });
    board = boardReducer(board, {
      type: "generation_result",
      receiptId: "r1",
      asset: { url: "blob:clip" },
    });
    expect(board.shots[0].state).toBe(SHOT_STATE.COMPLETED);

    board = boardReducer(board, { type: "set_mode", mode: BOARD_MODE.LLM_ANIMATION });
    expect(board.mode).toBe(BOARD_MODE.LLM_ANIMATION);
    expect(board.shots[0].state).toBe(SHOT_STATE.OUTDATED);
    expect(board.shots[0].videoAsset.url).toBe("blob:clip");
    expect(board.approvals).toEqual({});

    board = boardReducer(board, { type: "set_mode", mode: BOARD_MODE.VIDEO_MODEL });
    expect(board.shots[0].state).toBe(SHOT_STATE.OUTDATED);
    expect(board.approvals).toEqual({});
    expect(canSubmitShot(board, shotId).ok).toBe(false);
  });

  it("ignores a stale async result and keeps the newer shot content", () => {
    let board = readyBoard();
    const shotId = board.shots[0].id;
    const staleVersion = board.shots[0].versionHash;
    board = boardReducer(board, {
      type: "submit",
      shotId,
      receipt: {
        id: "r1",
        shotId,
        versionHash: staleVersion,
        mode: BOARD_MODE.VIDEO_MODEL,
        kind: "video",
        outcome: "submitting",
      },
    });
    board = boardReducer(board, {
      type: "shot_patch",
      index: 0,
      patch: { action: "Edited while generating" },
    });
    const editedVersion = board.shots[0].versionHash;
    board = boardReducer(board, {
      type: "generation_result",
      receiptId: "r1",
      asset: { url: "blob:stale" },
    });
    expect(board.shots[0].videoAsset).toBeNull();
    expect(board.shots[0].versionHash).toBe(editedVersion);
    expect(board.receipts[0].outcome).toBe("stale");
  });

  it("never re-submits after undo, redo or a document restore", () => {
    let history = createBoardHistory(readyBoard());
    history = applyBoardAction(history, { type: "approve", index: 0 });
    const approved = history.present;
    history = applyBoardAction(history, { type: "set_mode", mode: BOARD_MODE.LLM_ANIMATION });
    history = undoBoard(history);
    expect(history.present.shots[0].state).toBe(SHOT_STATE.APPROVED);
    // Undo restores history only; there is no dispatch side effect anywhere.
    expect(history.present.receipts).toHaveLength(0);
    history = redoBoard(history);
    expect(history.present.receipts).toHaveLength(0);
    expect(approved.receipts).toHaveLength(0);
  });

  it("keeps image, video and LLM estimates separate and explicit when unavailable", () => {
    let board = readyBoard({ mode: BOARD_MODE.VIDEO_MODEL });
    board = boardReducer(board, { type: "approve", index: 0 });
    let estimate = estimateBoardCost(board);
    expect(estimate.video.available).toBe(true);
    expect(estimate.video.amount).toBeCloseTo(0.4);
    expect(estimate.llm.available).toBe(true);
    expect(estimate.llm.amount).toBe(0);

    board = boardReducer(board, { type: "set_mode", mode: BOARD_MODE.LLM_ANIMATION });
    board = boardReducer(board, { type: "approve", index: 0 });
    estimate = estimateBoardCost(board);
    expect(estimate.video.amount).toBe(0);
    expect(estimate.llm.available).toBe(false);
    expect(estimate.llm.amount).toBeNull();
    expect(estimate.llm.reason).toBe("localCostUnknown");
    expect(estimate.total.available).toBe(false);
    expect(estimate.total.amount).toBeNull();
  });

  it("round-trips a board through the .voo document shape without object URLs", () => {
    let board = readyBoard();
    board = boardReducer(board, { type: "approve", index: 0 });
    board.shots[0].videoAsset = { url: "blob:old", assetId: "asset-1", assetHash: "h1" };
    board = boardReducer(board, {
      type: "submit",
      shotId: board.shots[0].id,
      receipt: {
        id: "r1",
        shotId: board.shots[0].id,
        versionHash: board.shots[0].versionHash,
        mode: BOARD_MODE.VIDEO_MODEL,
        kind: "video",
        outcome: "submitting",
      },
    });
    const document = serializeBoardForDocument(board);
    expect(document.shots[0].videoAsset.url).toBeNull();
    expect(document.recovery.pending).toHaveLength(1);

    const restored = deserializeBoardFromDocument(document);
    expect(restored.shots[0].state).toBe(SHOT_STATE.FAILED);
    expect(restored.receipts[0].outcome).toBe("failed");
    expect(restored.recovery.pending).toHaveLength(0);
    expect(restored.shots[0].videoAsset.assetId).toBe("asset-1");
    expect(restored.approvals[board.shots[0].id]).toBeDefined();
  });

  it("exposes ordered stills, timing, references and approval state to the bridge", () => {
    let board = readyBoard();
    board = boardReducer(board, { type: "approve", index: 0 });
    const view = boardView(board);
    expect(view.count).toBe(1);
    expect(view.totalSeconds).toBe(4);
    expect(view.shots[0].approval.valid).toBe(true);
    expect(view.shots[0].still).toContain("data:image/png");
    expect(view.shots[0].references).toEqual([]);
    expect(view.submission.state).toBe("idle");
    expect(view.estimate.image.available).toBe(true);
  });
});
