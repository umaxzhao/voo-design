import { afterEach, describe, expect, it, vi } from "vitest";
import { streamChatTurn } from "../../src/canvas/agent/chat_stream.js";

const config = { apiKey: "test", baseUrl: "https://example.test/v1", model: "test-model" };

const sse = (chunks, init = {}) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        init.fail ? controller.error(new Error("network broke")) : controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );

afterEach(() => vi.unstubAllGlobals());

describe("chat stream errors", () => {
  it("maps a proxy-reported interruption to streamInterrupted", async () => {
    vi.stubGlobal("fetch", async () => sse(['data: {"error":"streamInterrupted"}\n\n']));
    await expect(
      streamChatTurn({ config, messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toMatchObject({ code: "streamInterrupted" });
  });

  it("maps a dropped connection to networkInterrupted, keeping the cause", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode('data: {"choices":[{"delta":{"content":"半"}}]}\n\n'),
              );
              setTimeout(() => controller.error(new Error("network broke")), 0);
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    const error = await streamChatTurn({ config, messages: [] }).catch((caught) => caught);
    expect(error.code).toBe("networkInterrupted");
    expect(error.message).toBe("networkInterrupted");
    expect(String(error.cause?.message)).toContain("network broke");
  });

  it("carries the Retry-After header into the HTTP error", async () => {
    vi.stubGlobal(
      "fetch",
      async () => new Response("busy", { status: 429, headers: { "retry-after": "7" } }),
    );
    const error = await streamChatTurn({ config, messages: [] }).catch((caught) => caught);
    expect(error.code).toBe("agentHttpError");
    expect(error.retryAfterMs).toBe(7000);
  });

  it("does not wrap a user cancel", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          new ReadableStream({
            start(stream) {
              controller.abort();
              setTimeout(() => stream.error(new DOMException("Aborted", "AbortError")), 0);
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    await expect(
      streamChatTurn({ config, messages: [], signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
