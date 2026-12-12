// The trial balance reaches the store through this window event in the app.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { streamChatTurn } from "../../src/canvas/agent/chat_stream.js";
import { streamGoogleVertexChatTurn } from "../../src/canvas/agent/google_vertex_chat_stream.js";

const config = { apiKey: "voo-trial", baseUrl: "https://example.test/v1", model: "voo-trial" };

const json = (body, status, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

function captureBalances() {
  const seen = [];
  const listener = (event) => seen.push(event.detail?.balance);
  window.addEventListener("voo-credits-balance", listener);
  return { seen, stop: () => window.removeEventListener("voo-credits-balance", listener) };
}

afterEach(() => vi.unstubAllGlobals());

// A spent trial comes back as 402 with `{ balance, required }` in the body. The
// panel prints those amounts in the error, but the balance line and the welcome
// picker only know the cached number: when the header is missing they keep
// claiming credits remain, so the guest retries a request that cannot succeed.
describe("the trial balance reported by a credits failure", () => {
  it("reports the balance the 402 body carries when the header is missing", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "insufficientCredits", balance: 0, required: 3 }, 402),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(
        streamChatTurn({ config, messages: [{ role: "user", content: "hi" }] }),
      ).rejects.toMatchObject({ code: "insufficientCredits", balance: 0 });
      expect(seen).toEqual([0]);
    } finally {
      stop();
    }
  });

  it("keeps the response header as the authority when both are present", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "insufficientCredits", balance: 2, required: 3 }, 402, {
        "X-VOO-Credits-Balance": "2",
      }),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(
        streamChatTurn({ config, messages: [] }),
      ).rejects.toMatchObject({ code: "insufficientCredits" });
      expect(seen).toEqual([2]);
    } finally {
      stop();
    }
  });

  it("stays quiet when neither the header nor the body carries a balance", async () => {
    vi.stubGlobal("fetch", async () => json({ error: "insufficientCredits" }, 402));
    const { seen, stop } = captureBalances();
    try {
      await expect(streamChatTurn({ config, messages: [] })).rejects.toMatchObject({
        code: "insufficientCredits",
      });
      expect(seen).toEqual([]);
    } finally {
      stop();
    }
  });

  // The gateway answers 403 when the model has no price. That is the same
  // credits failure as a 402: the hint table, the error copy and the image
  // provider all already treat modelNotPriced that way, but the stream only
  // recognised 402, so the guest read a generic HTTP error with no next step
  // and the balance was never cached.
  it("treats an unpriced model as the credits failure it is", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "modelNotPriced", balance: 0, required: 4 }, 403),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(
        streamChatTurn({ config, messages: [] }),
      ).rejects.toMatchObject({ code: "modelNotPriced", balance: 0 });
      expect(seen).toEqual([0]);
    } finally {
      stop();
    }
  });

  it("treats it the same way on the Vertex stream", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "modelNotPriced", balance: 1, required: 4 }, 403),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(
        streamGoogleVertexChatTurn({
          config: { apiKey: "tok", baseUrl: "https://example.test", model: "gemini-4-neon" },
          messages: [],
          tools: [],
        }),
      ).rejects.toMatchObject({ code: "modelNotPriced" });
      expect(seen).toEqual([1]);
    } finally {
      stop();
    }
  });

  it("ignores a body balance that cannot be a trial balance", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "insufficientCredits", balance: -4 }, 402),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(streamChatTurn({ config, messages: [] })).rejects.toMatchObject({
        code: "insufficientCredits",
      });
      expect(seen).toEqual([]);
    } finally {
      stop();
    }
  });
});
