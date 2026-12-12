import { describe, expect, it, vi } from "vitest";
import {
  VIDEO_GENERATION_MODE,
  VIDEO_SUBMIT_ERROR,
  assertVideoSubmitApproved,
  authorize,
  createVideoApproval,
  readVideoSubmitReceipt,
  recordVideoSubmitTask,
  takeProviderHandoff,
} from "../../src/shared/providers/video_submit_guard.js";

const BOARD = {
  boardId: "board-1",
  shotId: "shot-3",
  versionHash: "version-abc",
  mode: VIDEO_GENERATION_MODE.VIDEO_MODEL,
  kind: "video",
  amount: 276,
  currency: "credits",
  approval: {
    shotId: "shot-3",
    versionHash: "version-abc",
    mode: VIDEO_GENERATION_MODE.VIDEO_MODEL,
    quote: { currency: "credits", video: { available: true, amount: 276 }, total: { amount: 276 } },
    approvedAt: 1,
  },
  providerId: "ark",
  modelId: "doubao-seedance-2-5-260628",
  request: { model: "doubao-seedance-2-5-260628", prompt: "pan over perfume", duration: 5 },
};

/** A submit spy that enforces the boundary exactly like provider_registry. */
function guardedSubmit() {
  return vi.fn((message) => {
    assertVideoSubmitApproved({
      providerId: message.providerId,
      modelId: message.request.model,
      request: message.request,
      authorizationId: message.authorizationId,
      storyboard: message.storyboard,
    });
    return { taskId: "task-1", status: "submitted" };
  });
}

describe("video submit guard", () => {
  it("authorizes one submit for the exact shot version and consumes it", () => {
    const result = authorize(BOARD);
    expect(result).toMatchObject({ allowed: true });
    expect(typeof result.authorizationId).toBe("string");
    const submit = guardedSubmit();
    submit({ authorizationId: result.authorizationId, ...BOARD });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(readVideoSubmitReceipt(result.authorizationId)).toMatchObject({
      shotId: "shot-3",
      versionHash: "version-abc",
      quotedCredits: 276,
      taskId: null,
    });
  });

  it("cannot reauthorize from a serialized receipt", () => {
    const result = authorize(BOARD);
    const submit = guardedSubmit();
    submit({ authorizationId: result.authorizationId, ...BOARD });
    const receipt = readVideoSubmitReceipt(result.authorizationId);
    const serialized = JSON.parse(JSON.stringify(receipt));
    expect(() => submit({ authorizationId: serialized.authorizationId, ...BOARD }))
      .toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED }));
    expect(submit).toHaveBeenCalledTimes(2); // second call rejected inside the spy
  });

  it("rejects double click and replay of the same authorization", () => {
    const { authorizationId } = authorize(BOARD);
    const submit = guardedSubmit();
    submit({ authorizationId, ...BOARD });
    expect(() => submit({ authorizationId, ...BOARD }))
      .toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED }));
  });

  it("rejects a stale version after undo, redo, import or a shot edit", () => {
    const { authorizationId } = authorize(BOARD);
    const submit = guardedSubmit();
    expect(() => submit({
      authorizationId,
      ...BOARD,
      storyboard: { shotId: "shot-3", versionHash: "version-after-undo" },
    })).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH }));
  });

  it("denies a loaded approval whose version no longer matches", () => {
    const result = authorize({ ...BOARD, versionHash: "new-version" });
    expect(result).toMatchObject({
      allowed: false,
      code: VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH,
    });
  });

  it("never submits video for the LLM animation path", () => {
    const submit = guardedSubmit();
    for (const mode of [VIDEO_GENERATION_MODE.LLM_ANIMATION, null, "unknown-mode"]) {
      const result = authorize({
        ...BOARD,
        mode,
        approval: { ...BOARD.approval, mode },
      });
      expect(result.allowed).toBe(false);
      if (result.allowed) submit({ authorizationId: result.authorizationId, ...BOARD });
    }
    expect(submit).not.toHaveBeenCalled();
  });

  it("rejects a tampered modeChosen after the approval", () => {
    const result = authorize({
      ...BOARD,
      mode: VIDEO_GENERATION_MODE.VIDEO_MODEL,
      approval: { ...BOARD.approval, mode: VIDEO_GENERATION_MODE.LLM_ANIMATION },
    });
    expect(result).toMatchObject({
      allowed: false,
      code: VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH,
    });
  });

  it("requires an explicit quote or an explicit unknown reason", () => {
    expect(authorize({
      ...BOARD,
      amount: null,
      approval: { ...BOARD.approval, quote: { currency: "credits" } },
    })).toMatchObject({ allowed: false, code: VIDEO_SUBMIT_ERROR.QUOTE_REQUIRED });
    expect(authorize({
      ...BOARD,
      amount: null,
      approval: {
        ...BOARD.approval,
        quote: { currency: "credits", video: { available: false, amount: null, reason: "modelNotPriced" } },
      },
    })).toMatchObject({ allowed: true });
  });

  it("fails closed when the provider cannot carry the approved reference", () => {
    expect(() => createVideoApproval({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: { prompt: "x", last_frame: "data:image/png;base64,AAA" },
      generationMode: VIDEO_GENERATION_MODE.VIDEO_MODEL,
      quote: { scope: "per_second", estimatedCredits: 10 },
    })).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.REFERENCE_UNSUPPORTED }));
  });

  it("rejects a request whose references were silently dropped", () => {
    const approval = createVideoApproval({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: { model: "doubao-seedance-2-5-260628", prompt: "x", image: "data:image/png;base64,AAA" },
      generationMode: VIDEO_GENERATION_MODE.VIDEO_MODEL,
      quote: { scope: "per_second", estimatedCredits: 10 },
    });
    expect(() => assertVideoSubmitApproved({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: { model: "doubao-seedance-2-5-260628", prompt: "x" },
      approval,
    })).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH }));
  });

  it("expires an authorization that was not used in time", () => {
    const { authorizationId } = authorize({ ...BOARD, now: 1000, ttlMs: 10 });
    expect(() => assertVideoSubmitApproved({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
      authorizationId,
      now: 2000,
    })).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_EXPIRED }));
  });

  it("hands one consumed authorization to the provider exactly once", () => {
    const { authorizationId } = authorize(BOARD);
    // The Storyboard submit boundary consumes it for the exact request.
    assertVideoSubmitApproved({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
      authorizationId,
      storyboard: { shotId: "shot-3", versionHash: "version-abc" },
    });
    expect(takeProviderHandoff({
      authorizationId,
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
      storyboard: { shotId: "shot-3", versionHash: "version-abc" },
    })).toMatchObject({ handedOff: true, authorizationId });
    expect(() => takeProviderHandoff({
      authorizationId,
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
      storyboard: { shotId: "shot-3", versionHash: "version-abc" },
    })).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED }));
  });

  it("refuses a provider handoff for a different request or without a board consumption", () => {
    const { authorizationId } = authorize(BOARD);
    assertVideoSubmitApproved({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
      authorizationId,
      storyboard: { shotId: "shot-3", versionHash: "version-abc" },
    });
    expect(() => takeProviderHandoff({
      authorizationId,
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: { ...BOARD.request, prompt: "different" },
    })).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH }));

    const second = authorize(BOARD);
    // A direct consume without the board boundary is not handoff-eligible.
    assertVideoSubmitApproved({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
      authorizationId: second.authorizationId,
    });
    expect(() => takeProviderHandoff({
      authorizationId: second.authorizationId,
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
    })).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED }));
  });

  it("records the provider task id for reconciliation", () => {
    const { authorizationId } = authorize(BOARD);
    assertVideoSubmitApproved({
      providerId: "ark",
      modelId: "doubao-seedance-2-5-260628",
      request: BOARD.request,
      authorizationId,
    });
    expect(recordVideoSubmitTask(authorizationId, "task-9")).toMatchObject({
      taskId: "task-9",
      status: "submitted",
    });
  });
});
