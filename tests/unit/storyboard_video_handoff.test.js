/**
 * End-to-end hand-off with mocked HTTP only: the same immutable request is
 * prepared, confirmed by the human step, consumed once by the Storyboard submit
 * boundary, handed to the provider registry once, and sent to the adapter as
 * exactly one HTTP request. No real provider is called and nothing is charged.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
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
  submitStoryboardShot,
} from "../../src/canvas/storyboard/storyboard_submit.js";
import {
  clearShotAuthorizations,
  registerShotAuthorization,
  takeShotAuthorization,
} from "../../src/canvas/storyboard/storyboard_authority.js";
import { prepareStoryboardSubmission } from "../../src/canvas/agent/storyboard_submission.js";
import { submitRegisteredProviderJob } from "../../src/shared/providers/provider_registry.js";
import {
  VIDEO_SUBMIT_ERROR,
  readVideoSubmitReceipt,
} from "../../src/shared/providers/video_submit_guard.js";
import { API_MEDIA_TYPE, PROVIDER_ID } from "../../src/shared/providers.js";
import { AUTH_TOKEN_STORAGE_KEY } from "../../src/shared/auth_storage_keys.js";

const NOW = 1_700_000_000_000;
const route = { providerId: PROVIDER_ID.VOLCENGINE, modelId: "doubao-seedance-2-5-260628" };
const catalog = {
  items: [{ id: route.modelId, kind: "video", priceUnit: "second", priceCredits: 2 }],
  cachedAt: NOW,
};
const pricing = normalizePricing({ currency: "credits", video: { amount: 2 } });
const STILL = "data:image/png;base64,AA";

function installMemoryStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

function approvedBoard() {
  let board = createBoard({
    id: "board-1",
    mode: BOARD_MODE.VIDEO_MODEL,
    pricing,
    shots: [
      {
        ...createShot({ action: "A door opens", duration: 4, thumbnail: STILL }),
        id: "shot-1",
      },
    ],
  });
  board = boardReducer(board, { type: "approve", index: 0 });
  return board;
}

async function confirmedShot(board = approvedBoard()) {
  const submission = await prepareStoryboardSubmission({
    board,
    shotId: "shot-1",
    resolveRoute: async () => route,
    readCatalog: () => catalog,
    now: NOW,
  });
  const ticket = confirmShot({
    board,
    shotId: "shot-1",
    providerId: submission.providerId,
    modelId: submission.modelId,
    request: submission.request,
    quote: submission.quote,
    now: NOW,
  });
  return { board, submission, ticket };
}

function mockFetch(payload = { id: "cgt-20260628-test", status: "queued" }) {
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  const original = globalThis.fetch;
  globalThis.fetch = fetchMock;
  return { fetchMock, restore: () => { globalThis.fetch = original; } };
}

describe("Storyboard video hand-off to the provider registry", () => {
  beforeEach(() => {
    installMemoryStorage();
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_handoff");
    clearShotAuthorizations();
  });

  it("prepares, confirms, consumes once and sends exactly one mocked HTTP request", async () => {
    const { fetchMock, restore } = mockFetch();
    try {
      const { board, submission, ticket } = await confirmedShot();
      expect(submission).toMatchObject({
        providerId: route.providerId,
        modelId: route.modelId,
        quote: { available: true, amount: 8, currency: "credits" },
      });

      registerShotAuthorization(ticket, { boardId: board.id });
      const handed = takeShotAuthorization("shot-1", {
        versionHash: board.shots[0].versionHash,
        boardId: board.id,
      });
      expect(handed?.authorizationId).toBe(ticket.authorizationId);

      const dispatch = vi.fn(async ({ receipt }) =>
        submitRegisteredProviderJob({
          providerId: route.providerId,
          mediaType: API_MEDIA_TYPE.VIDEO,
          request: submission.request,
          authorizationId: receipt.authorizationId,
        }),
      );
      const result = await submitStoryboardShot({
        board,
        shotId: "shot-1",
        ticket: handed,
        providerId: route.providerId,
        modelId: route.modelId,
        request: submission.request,
        dispatch,
        now: NOW + 1,
      });

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://voo.run/v1/ai/ark/api/v3/contents/generations/tasks");
      expect(init.method).toBe("POST");
      expect(init.headers.Authorization).toBe("Bearer tok_handoff");
      expect(JSON.parse(init.body)).toEqual({
        model: route.modelId,
        content: [
          { type: "text", text: "A door opens" },
          { type: "image_url", image_url: { url: STILL } },
        ],
        duration: 4,
      });
      expect(result.taskId).toBe("ark:cgt-20260628-test");
      expect(result.board.shots[0].state).toBe(SHOT_STATE.GENERATING);

      const receipt = readVideoSubmitReceipt(ticket.authorizationId);
      expect(receipt).toMatchObject({
        status: "submitted",
        taskId: "ark:cgt-20260628-test",
        providerDispatched: true,
        quotedCredits: 8,
        shotId: "shot-1",
      });
    } finally {
      restore();
    }
  });

  it("rejects a replayed ticket at both boundaries with no second request", async () => {
    const { fetchMock, restore } = mockFetch();
    try {
      const { board, submission, ticket } = await confirmedShot();
      const dispatch = vi.fn(async ({ receipt }) =>
        submitRegisteredProviderJob({
          providerId: route.providerId,
          mediaType: API_MEDIA_TYPE.VIDEO,
          request: submission.request,
          authorizationId: receipt.authorizationId,
        }),
      );
      const args = {
        board,
        shotId: "shot-1",
        ticket,
        providerId: route.providerId,
        modelId: route.modelId,
        request: submission.request,
        dispatch,
        now: NOW + 1,
      };
      await submitStoryboardShot(args);
      await expect(submitStoryboardShot({ ...args, now: NOW + 2 })).rejects.toMatchObject({
        code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED,
      });
      // Even a direct provider replay of the same authorization is refused.
      expect(() =>
        submitRegisteredProviderJob({
          providerId: route.providerId,
          mediaType: API_MEDIA_TYPE.VIDEO,
          request: submission.request,
          authorizationId: ticket.authorizationId,
        }),
      ).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED }));
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it("never dispatches an expired authorization", async () => {
    const { fetchMock, restore } = mockFetch();
    try {
      const { board, submission, ticket } = await confirmedShot();
      const dispatch = vi.fn();
      await expect(
        submitStoryboardShot({
          board,
          shotId: "shot-1",
          ticket,
          providerId: route.providerId,
          modelId: route.modelId,
          request: submission.request,
          dispatch,
          now: NOW + 11 * 60 * 1000,
        }),
      ).rejects.toMatchObject({ code: VIDEO_SUBMIT_ERROR.APPROVAL_EXPIRED });
      expect(dispatch).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("refuses a changed approved frame before any confirmation", async () => {
    const { fetchMock, restore } = mockFetch();
    try {
      const board = approvedBoard();
      const edited = boardReducer(board, {
        type: "shot_patch",
        index: 0,
        patch: { thumbnail: "data:image/png;base64,BB" },
      });
      const submission = await prepareStoryboardSubmission({
        board: edited,
        shotId: "shot-1",
        resolveRoute: async () => route,
        readCatalog: () => catalog,
        now: NOW,
      });
      let code = null;
      try {
        confirmShot({
          board: edited,
          shotId: "shot-1",
          providerId: submission.providerId,
          modelId: submission.modelId,
          request: submission.request,
          quote: submission.quote,
          now: NOW,
        });
      } catch (error) {
        code = error.code;
      }
      expect([
        STORYBOARD_SUBMIT_ERROR.APPROVAL_OUTDATED,
        STORYBOARD_SUBMIT_ERROR.APPROVAL_REQUIRED,
      ]).toContain(code);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("blocks every unapproved video submit, including a local provider", async () => {
    const { fetchMock, restore } = mockFetch();
    try {
      expect(() =>
        submitRegisteredProviderJob({
          providerId: route.providerId,
          mediaType: API_MEDIA_TYPE.VIDEO,
          request: { model: route.modelId, prompt: "no ticket" },
        }),
      ).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED }));
      expect(() =>
        submitRegisteredProviderJob({
          providerId: PROVIDER_ID.LOCAL,
          mediaType: API_MEDIA_TYPE.VIDEO,
          request: { model: "local-video", prompt: "no ticket" },
        }),
      ).toThrow(expect.objectContaining({ code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED }));
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("settles a failed dispatch and never retries it automatically", async () => {
    const { board, submission, ticket } = await confirmedShot();
    const dispatch = vi.fn(async () => {
      throw new Error("provider down");
    });
    const args = {
      board,
      shotId: "shot-1",
      ticket,
      providerId: route.providerId,
      modelId: route.modelId,
      request: submission.request,
      dispatch,
      now: NOW + 1,
    };
    await expect(submitStoryboardShot(args)).rejects.toMatchObject({
      code: STORYBOARD_SUBMIT_ERROR.DISPATCH_FAILED,
    });
    await expect(submitStoryboardShot({ ...args, now: NOW + 2 })).rejects.toMatchObject({
      code: VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED,
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
