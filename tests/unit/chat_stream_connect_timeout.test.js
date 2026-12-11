import { afterEach, expect, it, vi } from "vitest";
import { streamChatTurn } from "../../src/canvas/agent/chat_stream.js";

afterEach(() => vi.unstubAllGlobals());

/** A fetch that accepts the request but never produces response headers. */
function hangingFetch() {
  return vi.fn((url, init) => new Promise((resolve, reject) => {
    init?.signal?.addEventListener(
      "abort",
      () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
      { once: true },
    );
  }));
}

const config = { apiKey: "mock-only", baseUrl: "http://127.0.0.1:9/v1", model: "qa-mock" };

it("aborts a request that never starts responding and reports a stalled stream", async () => {
  vi.stubGlobal("fetch", hangingFetch());
  const started = Date.now();
  await expect(
    streamChatTurn({ config: { ...config, connectTimeoutMs: 40 }, messages: [], tools: [] }),
  ).rejects.toMatchObject({ code: "agentStreamStalled" });
  expect(Date.now() - started).toBeLessThan(2000);
});

it("keeps a user cancel distinct from a connect timeout", async () => {
  vi.stubGlobal("fetch", hangingFetch());
  const controller = new AbortController();
  const pending = streamChatTurn({
    config: { ...config, connectTimeoutMs: 5000 },
    messages: [],
    tools: [],
    signal: controller.signal,
  });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});

it("does not arm the connect timeout once headers have arrived", async () => {
  const body = new ReadableStream({ start(controller) {
    controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n'));
    controller.close();
  } });
  const fetch = vi.fn(async () => new Response(body));
  vi.stubGlobal("fetch", fetch);
  const reply = await streamChatTurn({ config: { ...config, connectTimeoutMs: 10 }, messages: [], tools: [] });
  expect(reply.text).toBe("ok");
  expect(fetch).toHaveBeenCalledOnce();
});
