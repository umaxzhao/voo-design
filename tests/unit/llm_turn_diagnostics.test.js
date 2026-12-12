import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyLlmTurn,
  isLoopbackBaseUrl,
  logLlmTurn,
  redactHost,
} from "../../src/canvas/agent/llm_turn_diagnostics.js";
import { streamChatTurn } from "../../src/canvas/agent/chat_stream.js";

const sse = (obj) => `data: ${JSON.stringify(obj)}\n\n`;

describe("LLM turn diagnostics", () => {
  it("classifies ok, empty, overflow, http and parse failures", () => {
    expect(classifyLlmTurn({ textChars: 10, finishReason: "stop" })).toBe("ok");
    expect(classifyLlmTurn({ textChars: 0, toolCallCount: 1 })).toBe("ok");
    expect(classifyLlmTurn({ textChars: 10, toolCallCount: 0, finishReason: null })).toBe("incomplete_stream");
    expect(classifyLlmTurn({ textChars: 10, toolCallCount: 1, finishReason: null })).toBe("ok");
    expect(classifyLlmTurn({ textChars: 0, finishReason: "stop" })).toBe("empty_output");
    expect(classifyLlmTurn({ textChars: 0, finishReason: "length" })).toBe("context_overflow");
    expect(classifyLlmTurn({ textChars: 0, promptTokens: 33000, contextLimit: 32768 })).toBe("context_overflow");
    expect(classifyLlmTurn({ aborted: true })).toBe("aborted");
    expect(classifyLlmTurn({ httpStatus: 500 })).toBe("http_error");
    expect(classifyLlmTurn({ parseError: "bad json" })).toBe("parse_error");
  });

  it("redacts the endpoint to a host and detects loopback", () => {
    expect(redactHost("http://127.0.0.1:1234/v1")).toBe("127.0.0.1:1234");
    expect(isLoopbackBaseUrl("http://127.0.0.1:1234/v1")).toBe(true);
    expect(isLoopbackBaseUrl("https://api.example.com/v1")).toBe(false);
  });

  it("logs only counters, never prompt text", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logLlmTurn({
      model: "qwen",
      requestChars: 1234,
      promptTokens: 900,
      completionTokens: 0,
      finishReason: "length",
      textChars: 0,
    });
    const line = spy.mock.calls[0][0];
    expect(line).toContain('"outcome":"context_overflow"');
    expect(line).not.toContain("Yunling");
    spy.mockRestore();
  });
});

describe("streamChatTurn empty-output handling", () => {
  const config = { apiKey: "k", baseUrl: "http://127.0.0.1:1234/v1", model: "qwen" };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("raises a clear error when the local model stops on length with no content", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(sse({ choices: [{ delta: {}, finish_reason: "length" }] }))));
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(streamChatTurn({ config, messages: [], tools: [] })).rejects.toMatchObject({
      code: "agentContextOverflow",
    });
    expect(spy.mock.calls[0][0]).toContain("context_overflow");
  });

  it("retries once on an empty local turn and returns the retry's text", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(sse({ choices: [{ delta: {}, finish_reason: "stop" }] })))
      .mockResolvedValueOnce(new Response(sse({ choices: [{ delta: { content: "hello" }, finish_reason: "stop" }] })));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "info").mockImplementation(() => {});
    const out = await streamChatTurn({ config, messages: [], tools: [] });
    expect(out.text).toBe("hello");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("retries a truncated text-only authoring turn once", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(sse({ choices: [{ delta: { content: "half a design" }, finish_reason: null }] })))
      .mockResolvedValueOnce(new Response(sse({ choices: [{ delta: { content: "done" }, finish_reason: "stop" }] })));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "info").mockImplementation(() => {});
    const out = await streamChatTurn({ config, messages: [], tools: [{ name: "build_layout" }] });
    expect(out.text).toBe("done");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry a truncated chat reply without tools", async () => {
    const fetch = vi.fn(async () => new Response(sse({ choices: [{ delta: { content: "hi" }, finish_reason: null }] })));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "info").mockImplementation(() => {});
    const out = await streamChatTurn({ config, messages: [], tools: [] });
    expect(out.text).toBe("hi");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("aborts a stalled local stream with a clear error instead of hanging", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(sse({ choices: [{ delta: { content: "a" }, finish_reason: null }] })));
        // and never closes
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
    vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(
      streamChatTurn({ config: { ...config, idleTimeoutMs: 60 }, messages: [], tools: [] }),
    ).rejects.toMatchObject({ code: "agentStreamStalled" });
  });

  it("does not retry an empty cloud turn", async () => {
    const fetch = vi.fn(async () => new Response(sse({ choices: [{ delta: {}, finish_reason: "stop" }] })));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "info").mockImplementation(() => {});
    const out = await streamChatTurn({ config: { ...config, baseUrl: "https://api.example.com/v1" }, messages: [], tools: [] });
    expect(out.text).toBe("");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
