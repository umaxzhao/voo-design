import { describe, expect, it, vi } from "vitest";

const fakeBridge = {
  isOpen: () => true,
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

  it("reports a diagnostic payload when the watchdog fires", async () => {
    const stalls = [];
    const consume = async () => {
      for await (const _chunk of streamCodexCompletion({
        model: "claude:claude-opus-5-5",
        messages: [],
        tools: [],
        stallTimeoutMs: 50,
        onStall: (diagnostic) => stalls.push(diagnostic),
      })) { /* drain */ }
    };
    await expect(consume()).rejects.toMatchObject({ code: "agentStreamStalled" });
    expect(stalls).toHaveLength(1);
    const diagnostic = stalls[0];
    expect(diagnostic).toMatchObject({
      event: "agent_cli_stall",
      cliId: "claude",
      model: "claude:claude-opus-5-5",
      stallTimeoutMs: 50,
      lastEventType: "none",
      signalAborted: false,
      bridge: { open: true, transport: "runnable" },
      cliChild: { observable: false, pendingAdvance: true },
    });
    expect(typeof diagnostic.requestId).toBe("string");
    expect(diagnostic.advanceElapsedMs).toBeGreaterThanOrEqual(50);
  });

  it("remembers the last event type before the stall", async () => {
    let emit;
    const stalls = [];
    fakeBridge.onText.mockImplementationOnce((listener) => { emit = listener; return () => {}; });
    fakeBridge.advance.mockImplementationOnce((options) => new Promise(() => {
      setTimeout(() => emit?.({ requestId: options.requestId, text: "one event", offset: 0 }), 10);
    }));
    const consume = async () => {
      for await (const _chunk of streamCodexCompletion({
        model: "claude:claude-opus-5-5",
        messages: [],
        tools: [],
        stallTimeoutMs: 80,
        onStall: (diagnostic) => stalls.push(diagnostic),
      })) { /* drain */ }
    };
    await expect(consume()).rejects.toMatchObject({ code: "agentStreamStalled" });
    expect(stalls[0].lastEventType).toBe("text");
    expect(stalls[0].lastEventAgeMs).toBeGreaterThanOrEqual(40);
  });

  it("times out a pending advance after the shared bridge timeout", async () => {
    vi.useFakeTimers();
    try {
      const { createWebCliBridge } = await import("../../src/canvas/components/agent-panel/web-cli-bridge.js");
      const { CLI_BRIDGE_ADVANCE_TIMEOUT_MS } = await import("../../src/shared/cli_bridge_protocol.js");
      const openHandlers = [];
      const FakeWebSocket = function () {
        this.readyState = 1;
        this.send = () => {};
        this.close = () => {};
        this.addEventListener = (event, handler) => {
          if (event === "open") openHandlers.push(handler);
        };
      };
      const bridge = createWebCliBridge({ url: "ws://127.0.0.1:9999", WebSocketImpl: FakeWebSocket });
      const opening = bridge.open();
      openHandlers.forEach((handler) => handler());
      await vi.advanceTimersByTimeAsync(0);
      await opening;
      const pending = bridge.advance({ prompt: "x" });
      const assertion = expect(pending).rejects.toThrow("cli.bridgeTimeout");
      await vi.advanceTimersByTimeAsync(CLI_BRIDGE_ADVANCE_TIMEOUT_MS + 1);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
