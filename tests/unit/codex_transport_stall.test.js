import { describe, expect, it, vi } from "vitest";

const fakeBridge = {
  advance: vi.fn(() => new Promise(() => {})),
  cancel: vi.fn(async () => {}),
  onText: vi.fn(() => () => {}),
};

vi.mock("../../src/canvas/components/agent-panel/local_cli_bridge.js", () => ({
  ensureLocalCliBridge: async () => fakeBridge,
  cliTransport: () => "runnable",
}));

const { streamCodexCompletion } = await import("../../src/canvas/components/agent-panel/codex_transport.js");

describe("CLI transport stall watchdog", () => {
  it("fails a turn that stops producing events instead of waiting forever", async () => {
    const controller = new AbortController();
    const consume = async () => {
      for await (const _chunk of streamCodexCompletion({
        model: "claude:claude-opus-5-5",
        messages: [],
        tools: [],
        signal: controller.signal,
        stallTimeoutMs: 50,
      })) { /* drain */ }
    };
    await expect(consume()).rejects.toMatchObject({ code: "agentStreamStalled" });
    expect(fakeBridge.advance).toHaveBeenCalledTimes(1);
  });

  it("does not fire while the turn is still streaming", async () => {
    let emit;
    fakeBridge.onText.mockImplementationOnce((listener) => { emit = listener; return () => {}; });
    fakeBridge.advance.mockImplementationOnce((options) => new Promise((resolve) => {
      const tick = setInterval(() => emit?.({ requestId: options.requestId, text: "still working", offset: 0 }), 10);
      setTimeout(() => { clearInterval(tick); resolve({ ok: true, text: "done", done: true }); }, 120);
    }));
    const chunks = [];
    for await (const chunk of streamCodexCompletion({
      model: "claude:claude-opus-5-5",
      messages: [],
      tools: [],
      signal: undefined,
      stallTimeoutMs: 80,
    })) { chunks.push(chunk); }
    expect(chunks.length).toBeGreaterThan(0);
  });
});
