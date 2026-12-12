// The trial balance reaches the store through this window event in the app.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { submitOpenAIImageJob } from "../../src/shared/providers/provider_openai_image.js";
import { PROVIDER_AUTH_MODE } from "../../src/shared/providers/provider_credentials.js";

const route = { mode: PROVIDER_AUTH_MODE.CREDITS, token: "guest-token" };
const request = { model: "gpt-image-2.5-sunburst", prompt: "a red dot" };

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

// A guest's trial also pays for images. A spent trial answers 402 with
// `{ balance, required }`, but the image provider only read the balance after
// a successful render: the balance line and the welcome picker kept claiming
// credits remained, so the guest retried a render that could not succeed.
describe("the trial balance reported by a failed image render", () => {
  it("reports the balance the 402 body carries when the header is missing", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "insufficientCredits", balance: 0, required: 4 }, 402),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(submitOpenAIImageJob({ request, route })).rejects.toMatchObject({
        code: "insufficientCredits",
      });
      expect(seen).toEqual([0]);
    } finally {
      stop();
    }
  });

  it("keeps the response header as the authority when both are present", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "insufficientCredits", balance: 2, required: 4 }, 402, {
        "X-VOO-Credits-Balance": "2",
      }),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(submitOpenAIImageJob({ request, route })).rejects.toMatchObject({
        code: "insufficientCredits",
      });
      expect(seen).toEqual([2]);
    } finally {
      stop();
    }
  });

  it("reports the header even when the failure is not about credits", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ error: "upstreamNotConfigured" }, 503, {
        "X-VOO-Credits-Balance": "6",
      }),
    );
    const { seen, stop } = captureBalances();
    try {
      await expect(submitOpenAIImageJob({ request, route })).rejects.toMatchObject({
        code: "upstreamNotConfigured",
      });
      expect(seen).toEqual([6]);
    } finally {
      stop();
    }
  });

  it("stays quiet when neither the header nor the body carries a balance", async () => {
    vi.stubGlobal("fetch", async () => json({ error: "insufficientCredits" }, 402));
    const { seen, stop } = captureBalances();
    try {
      await expect(submitOpenAIImageJob({ request, route })).rejects.toMatchObject({
        code: "insufficientCredits",
      });
      expect(seen).toEqual([]);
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
      await expect(submitOpenAIImageJob({ request, route })).rejects.toMatchObject({
        code: "insufficientCredits",
      });
      expect(seen).toEqual([]);
    } finally {
      stop();
    }
  });
});
