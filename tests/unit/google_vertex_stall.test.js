import { afterEach, describe, expect, it, vi } from "vitest";
import { streamGoogleVertexChatTurn } from "../../src/canvas/agent/google_vertex_chat_stream.js";

afterEach(() => vi.unstubAllGlobals());

const config = { apiKey: "mock-only", baseUrl: "https://qa.invalid", model: "gemini-4-neon" };

describe("gemini/vertex stall diagnostics", () => {
  it("stops a stream that goes silent and reports the transport", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cancel = vi.fn();
    const body = new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"candidates":[{"content":{"parts":[{"text":"partial"}]}}]}\n'));
    }, cancel });
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
      await expect(
        streamGoogleVertexChatTurn({ config: { ...config, idleTimeoutMs: 50 }, messages: [], tools: [], signal: new AbortController().signal }),
      ).rejects.toMatchObject({ code: "agentStreamStalled" });
      const diagnostics = warn.mock.calls
        .map(([line]) => { try { return JSON.parse(line); } catch { return null; } })
        .filter((entry) => entry?.event === "agent_stream_stall");
      expect(diagnostics[0]).toMatchObject({ transport: "google-vertex", phase: "stream", lastEventType: "text", textChars: 7 });
      expect(cancel).toHaveBeenCalled();
    } finally { warn.mockRestore(); }
  });

  it("keeps a user cancel distinct from a stall", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const controller = new AbortController();
    const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("data: {}\n")); } });
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
      const pending = streamGoogleVertexChatTurn({ config: { ...config, idleTimeoutMs: 5000 }, messages: [], tools: [], signal: controller.signal });
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(warn.mock.calls.some(([line]) => String(line).includes("agent_stream_stall"))).toBe(false);
    } finally { warn.mockRestore(); }
  });

  it("reports a connect stall when the endpoint never answers", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.stubGlobal("fetch", vi.fn((url, init) => new Promise((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
      })));
      await expect(
        streamGoogleVertexChatTurn({ config: { ...config, connectTimeoutMs: 30 }, messages: [], tools: [], signal: new AbortController().signal }),
      ).rejects.toMatchObject({ code: "agentStreamStalled" });
      const diagnostics = warn.mock.calls
        .map(([line]) => { try { return JSON.parse(line); } catch { return null; } })
        .filter((entry) => entry?.event === "agent_stream_stall");
      expect(diagnostics[0]).toMatchObject({ transport: "google-vertex", phase: "connect", lastEventType: "none", timeoutMs: 30 });
    } finally { warn.mockRestore(); }
  });
});
