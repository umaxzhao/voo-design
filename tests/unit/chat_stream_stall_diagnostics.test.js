import { afterEach, describe, expect, it, vi } from "vitest";
import { streamChatTurn } from "../../src/canvas/agent/chat_stream.js";

afterEach(() => vi.unstubAllGlobals());

const config = { apiKey: "mock-only", baseUrl: "https://qa.invalid/v1", model: "qa-mock" };

function stallLines(spy) {
  return spy.mock.calls
    .map(([line]) => { try { return JSON.parse(line); } catch { return null; } })
    .filter((entry) => entry?.event === "agent_stream_stall");
}

function hangingFetch() {
  return vi.fn((url, init) => new Promise((resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
  }));
}

describe("openai-compatible stall diagnostics", () => {
  it("reports a connect stall for a cloud endpoint", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.stubGlobal("fetch", hangingFetch());
      await expect(streamChatTurn({ config: { ...config, connectTimeoutMs: 30 }, messages: [], tools: [] })).rejects.toMatchObject({ code: "agentStreamStalled" });
      const [diagnostic] = stallLines(warn);
      expect(diagnostic).toMatchObject({ transport: "openai-chat", phase: "connect", model: "qa-mock", lastEventType: "none" });
      expect(diagnostic.timeoutMs).toBe(30);
    } finally { warn.mockRestore(); }
  });

  it("labels the local engine transport for a loopback endpoint", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.stubGlobal("fetch", hangingFetch());
      await expect(streamChatTurn({ config: { ...config, baseUrl: "http://127.0.0.1:1234/v1", connectTimeoutMs: 30 }, messages: [], tools: [] })).rejects.toMatchObject({ code: "agentStreamStalled" });
      expect(stallLines(warn)[0]).toMatchObject({ transport: "local-engine", phase: "connect" });
    } finally { warn.mockRestore(); }
  });

  it("reports an idle stall after a partial stream", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cancel = vi.fn();
    const body = new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n'));
    }, cancel });
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
      await expect(streamChatTurn({ config: { ...config, idleTimeoutMs: 50 }, messages: [], tools: [] })).rejects.toMatchObject({ code: "agentStreamStalled" });
      expect(stallLines(warn)[0]).toMatchObject({ transport: "openai-chat", phase: "stream", lastEventType: "text", textChars: 7 });
      expect(cancel).toHaveBeenCalled();
    } finally { warn.mockRestore(); }
  });
});
