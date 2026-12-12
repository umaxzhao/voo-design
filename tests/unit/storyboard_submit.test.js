import { describe, expect, it, vi } from "vitest";
import { createShot } from "../../src/canvas/storyboard/storyboard_model.js";
import {
  BOARD_MODE,
  SHOT_STATE,
  boardReducer,
  createBoard,
  normalizePricing,
} from "../../src/canvas/storyboard/storyboard_state.js";
import {
  STORYBOARD_SUBMIT_ERROR,
  confirmShot,
  submissionGate,
  submitStoryboardShot,
} from "../../src/canvas/storyboard/storyboard_submit.js";
import { VIDEO_SUBMIT_ERROR } from "../../src/shared/providers/video_submit_guard.js";

const pricing = normalizePricing({
  image: { amount: 0.02 },
  video: { amount: 0.1 },
  llm: { available: false, reason: "localCostUnknown" },
});

const request = { prompt: "A door opens", duration: 4 };

function approvedBoard(mode = BOARD_MODE.VIDEO_MODEL) {
  let board = createBoard({
    id: "board-1",
    mode,
    pricing,
    shots: [
      {
        ...createShot({
          action: "A door opens",
          duration: 4,
          thumbnail: "data:image/png;base64,AA",
        }),
        id: "shot-1",
      },
    ],
  });
  board = boardReducer(board, { type: "approve", index: 0 });
  return board;
}

describe("storyboard submit guard integration", () => {
  it("requires an explicit mode before any generation", () => {
    const board = createBoard({ shots: [{ ...createShot({ action: "x" }), id: "shot-1" }] });
    expect(() => confirmShot({ board, shotId: "shot-1" })).toThrow(
      STORYBOARD_SUBMIT_ERROR.MODE_REQUIRED,
    );
  });

  it("requires a valid approval bound to the current version", () => {
    const board = createBoard({
      mode: BOARD_MODE.VIDEO_MODEL,
      shots: [{ ...createShot({ action: "x" }), id: "shot-1" }],
    });
    expect(() => confirmShot({ board, shotId: "shot-1" })).toThrow(
      STORYBOARD_SUBMIT_ERROR.APPROVAL_REQUIRED,
    );
  });

  it("authorizes the exact version/request/quote and consumes the ticket once", async () => {
    const board = approvedBoard();
    const ticket = confirmShot({
      board,
      shotId: "shot-1",
      providerId: "local",
      modelId: "m",
      request,
      now: 1000,
    });
    expect(ticket.authorizationId).toMatch(/^vsz-/);
    expect(ticket.localOnly).toBe(false);

    const dispatch = vi.fn(async () => ({ taskId: "task-1" }));
    const result = await submitStoryboardShot({
      board,
      shotId: "shot-1",
      ticket,
      providerId: "local",
      modelId: "m",
      request,
      dispatch,
      now: 1001,
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(result.board.shots[0].state).toBe(SHOT_STATE.GENERATING);
    expect(result.receipt.outcome).toBe("submitting");
    expect(result.receipt.kind).toBe("video");

    await expect(
      submitStoryboardShot({
        board,
        shotId: "shot-1",
        ticket,
        providerId: "local",
        modelId: "m",
        request,
        dispatch,
        now: 1002,
      }),
    ).rejects.toMatchObject({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("blocks a video submit without a confirmation ticket, even for a local provider", async () => {
    const board = approvedBoard();
    const dispatch = vi.fn(async () => ({ taskId: "task-1" }));
    await expect(
      submitStoryboardShot({
        board,
        shotId: "shot-1",
        ticket: null,
        providerId: "local",
        modelId: "m",
        request,
        dispatch,
      }),
    ).rejects.toMatchObject({ code: STORYBOARD_SUBMIT_ERROR.APPROVAL_OUTDATED });
    await expect(
      submitStoryboardShot({
        board,
        shotId: "shot-1",
        ticket: { shotId: "shot-1", versionHash: board.shots[0].versionHash, localOnly: false },
        providerId: "local",
        modelId: "m",
        request,
        dispatch,
      }),
    ).rejects.toMatchObject({ code: STORYBOARD_SUBMIT_ERROR.CONFIRMATION_REQUIRED });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("never submits paid media on the llm_animation path", async () => {
    const board = approvedBoard(BOARD_MODE.LLM_ANIMATION);
    expect(() =>
      confirmShot({ board, shotId: "shot-1", providerId: "local", modelId: "m", request }),
    ).toThrow(STORYBOARD_SUBMIT_ERROR.LLM_MUST_NOT_SUBMIT_VIDEO);

    const ticket = confirmShot({ board, shotId: "shot-1", now: 1000 });
    expect(ticket.localOnly).toBe(true);
    expect(ticket.authorizationId).toBeNull();
    const dispatch = vi.fn(async () => ({ url: "blob:animated" }));
    await expect(
      submitStoryboardShot({
        board,
        shotId: "shot-1",
        ticket,
        providerId: "local",
        modelId: "m",
        dispatch,
      }),
    ).rejects.toMatchObject({ code: STORYBOARD_SUBMIT_ERROR.LLM_MUST_NOT_SUBMIT_VIDEO });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("runs the local renderer for llm_animation and records an unknown LLM cost", async () => {
    const board = approvedBoard(BOARD_MODE.LLM_ANIMATION);
    const ticket = confirmShot({ board, shotId: "shot-1", now: 1000 });
    const dispatch = vi.fn(async () => ({ url: "blob:animated" }));
    const result = await submitStoryboardShot({
      board,
      shotId: "shot-1",
      ticket,
      dispatch,
      now: 1001,
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(result.receipt.kind).toBe("llm");
    expect(result.receipt.cost.estimated).toBeNull();
    expect(result.receipt.cost.unknownReason).toBe("localCostUnknown");
  });

  it("invalidates the approval on a mode switch, so no ticket can be made", () => {
    let board = approvedBoard();
    board = boardReducer(board, { type: "set_mode", mode: BOARD_MODE.LLM_ANIMATION });
    expect(board.approvals).toEqual({});
    expect(() => confirmShot({ board, shotId: "shot-1" })).toThrow(
      STORYBOARD_SUBMIT_ERROR.APPROVAL_REQUIRED,
    );
    board = boardReducer(board, { type: "set_mode", mode: BOARD_MODE.VIDEO_MODEL });
    expect(() => confirmShot({ board, shotId: "shot-1" })).toThrow(
      STORYBOARD_SUBMIT_ERROR.APPROVAL_REQUIRED,
    );
  });

  it("settles a failed dispatch without retrying it", async () => {
    const board = approvedBoard();
    const ticket = confirmShot({
      board,
      shotId: "shot-1",
      providerId: "local",
      modelId: "m",
      request,
      now: 1000,
    });
    const dispatch = vi.fn(async () => {
      throw new Error("provider down");
    });
    await expect(
      submitStoryboardShot({
        board,
        shotId: "shot-1",
        ticket,
        providerId: "local",
        modelId: "m",
        request,
        dispatch,
        now: 1001,
      }),
    ).rejects.toMatchObject({ code: STORYBOARD_SUBMIT_ERROR.DISPATCH_FAILED });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("reports the submission gate for the UI and bridge", () => {
    const board = approvedBoard();
    const gate = submissionGate(board, "shot-1");
    expect(gate.ok).toBe(true);
    expect(gate.stillHash).toMatch(/^[0-9a-f]{16}$/);
    const edited = boardReducer(board, {
      type: "shot_patch",
      index: 0,
      patch: { action: "changed" },
    });
    expect(submissionGate(edited, "shot-1")).toMatchObject({ ok: false, reason: "approvalRequired" });
  });
});
