import { beforeEach, describe, expect, it } from "vitest";
import { boardReducer, createBoard } from "../../src/canvas/storyboard/storyboard_state.js";
import { normalizeShot } from "../../src/canvas/storyboard/storyboard_model.js";
import { confirmShot } from "../../src/canvas/storyboard/storyboard_submit.js";
import {
  LLM_ANIMATION_ERROR,
  consumeLocalAnimationTicket,
  failLocalAnimationRender,
  resetLocalAnimationTickets,
  settleLocalAnimationRender,
} from "../../src/canvas/storyboard/storyboard_llm_animation.js";

const still = "data:image/png;base64,c3ludGhldGlj";

function approvedBoard(overrides = {}) {
  const shot = normalizeShot({
    id: "shot-1",
    duration: 3,
    thumbnail: still,
    state: "ready",
    action: "Synthetic pan",
    ...overrides,
  });
  const board = createBoard({
    id: "project-1",
    mode: "llm_animation",
    shots: [shot],
  });
  return boardReducer(board, { type: "approve", index: 0 });
}

const ticketFor = (board, shotId = "shot-1") => confirmShot({ board, shotId });

const code = (run) => {
  try {
    run();
  } catch (error) {
    return error.code;
  }
  return null;
};

beforeEach(() => {
  resetLocalAnimationTickets();
});

describe("llm_animation local ticket", () => {
  it("is localOnly with no provider, model or authorization id", () => {
    const board = approvedBoard();
    const ticket = ticketFor(board);
    expect(ticket.localOnly).toBe(true);
    expect(ticket.authorizationId).toBeNull();
    expect(ticket.providerId ?? null).toBeNull();
    expect(ticket.modelId ?? null).toBeNull();
  });

  it("consumes once and writes a submitting receipt", () => {
    const board = approvedBoard();
    const ticket = ticketFor(board);
    const consumed = consumeLocalAnimationTicket({ board, shotId: "shot-1", ticket });
    expect(consumed.board.receipts).toHaveLength(1);
    expect(consumed.board.receipts[0]).toMatchObject({ shotId: "shot-1", outcome: "submitting" });
    expect(consumed.board.receipts[0].providerId ?? null).toBeNull();
    expect(consumed.board.shots[0].state).toBe("generating");
    expect(consumed.receipt.id).toBe(consumed.board.receipts[0].id);
    expect(consumed.shot.id).toBe("shot-1");

    // The same ticket cannot reach the renderer twice.
    expect(code(() => consumeLocalAnimationTicket({ board: consumed.board, shotId: "shot-1", ticket }))).toBe(
      LLM_ANIMATION_ERROR.TICKET_USED,
    );
  });

  it("survives no board edit that reuses a stale approval", () => {
    const board = approvedBoard();
    const ticket = ticketFor(board);
    consumeLocalAnimationTicket({ board, shotId: "shot-1", ticket });
    // A serialized copy or an undo cannot re-authorize the render.
    const copy = JSON.parse(JSON.stringify(board));
    expect(code(() => consumeLocalAnimationTicket({ board: copy, shotId: "shot-1", ticket }))).toBe(
      LLM_ANIMATION_ERROR.TICKET_USED,
    );
  });

  it("refuses a ticket whose approval no longer matches the shot", () => {
    const board = approvedBoard();
    const ticket = ticketFor(board);
    const changed = boardReducer(board, {
      type: "shots_replace",
      shots: [{ ...board.shots[0], action: "Different shot content" }],
    });
    expect(code(() => consumeLocalAnimationTicket({ board: changed, shotId: "shot-1", ticket }))).not.toBeNull();
  });

  it("refuses in video_model mode and without an approval", () => {
    const board = approvedBoard();
    const ticket = ticketFor(board);
    const video = boardReducer(board, { type: "set_mode", mode: "video_model" });
    expect(code(() => consumeLocalAnimationTicket({ board: video, shotId: "shot-1", ticket }))).toBe(
      LLM_ANIMATION_ERROR.MODE_REQUIRED,
    );
    const unapproved = boardReducer(board, { type: "unapprove", index: 0 });
    expect(code(() => consumeLocalAnimationTicket({ board: unapproved, shotId: "shot-1", ticket }))).toBe(
      LLM_ANIMATION_ERROR.APPROVAL_OUTDATED,
    );
  });

  it("refuses a ticket that carries spending authority", () => {
    const board = approvedBoard();
    const ticket = ticketFor(board);
    expect(
      code(() =>
        consumeLocalAnimationTicket({
          board,
          shotId: "shot-1",
          ticket: { ...ticket, localOnly: false },
        }),
      ),
    ).toBe(LLM_ANIMATION_ERROR.PROVIDER_FORBIDDEN);
    expect(
      code(() =>
        consumeLocalAnimationTicket({
          board,
          shotId: "shot-1",
          ticket: { ...ticket, authorizationId: "auth-1" },
        }),
      ),
    ).toBe(LLM_ANIMATION_ERROR.PROVIDER_FORBIDDEN);
  });

  it("settles and fails the local render with typed receipts", () => {
    const board = approvedBoard();
    const ticket = ticketFor(board);
    const consumed = consumeLocalAnimationTicket({ board, shotId: "shot-1", ticket });
    const settled = settleLocalAnimationRender({
      board: consumed.board,
      receiptId: consumed.receipt.id,
      movie: { duration: 3, frames: 72, width: 1280, height: 720 },
      assetUrl: "blob:local",
      assetHash: "hash-1",
    });
    expect(settled.receipts.at(-1)).toMatchObject({ outcome: "completed" });
    expect(settled.shots[0].videoAsset.assetHash).toBe("hash-1");
    expect(settled.shots[0].state).toBe("completed");
    expect(settled.shots[0].videoAsset.url).toBe("blob:local");

    const second = approvedBoard();
    const secondTicket = ticketFor(second);
    const secondConsumed = consumeLocalAnimationTicket({ board: second, shotId: "shot-1", ticket: secondTicket });
    const failed = failLocalAnimationRender({ board: secondConsumed.board, receiptId: secondConsumed.receipt.id });
    expect(failed.receipts.at(-1).outcome).toBe("failed");
    expect(failed.shots[0].state).not.toBe("completed");
  });
});
