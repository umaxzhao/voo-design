import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createWebCliBridge } from "../../src/canvas/components/agent-panel/web-cli-bridge.js";
import {
  CLI_BRIDGE_ADVANCE_TIMEOUT_MS,
  CLI_BRIDGE_CHANNEL,
  CLI_BRIDGE_EVENT,
  CLI_BRIDGE_MESSAGE,
} from "../../src/shared/cli_bridge_protocol.js";

/**
 * Deterministic fake clock over a fake loopback socket: a real 180s stream
 * would make this suite unusable, and the question is only when the pending
 * advance settles.
 */
class FakeSocket {
  static last = null;
  constructor() {
    this.readyState = 0;
    this.sent = [];
    this.listeners = new Map();
    FakeSocket.last = this;
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit("open");
    });
  }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  emit(type, event = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.emit("close");
  }
  text(payload) {
    this.emit("message", {
      data: JSON.stringify({ type: CLI_BRIDGE_MESSAGE.EVENT, channel: CLI_BRIDGE_EVENT.TEXT, payload }),
    });
  }
  result(id, { ok = true, value, error } = {}) {
    this.emit("message", { data: JSON.stringify({ type: CLI_BRIDGE_MESSAGE.RESULT, id, ok, value, error }) });
  }
}

async function connected() {
  const bridge = createWebCliBridge({ url: "ws://fake", WebSocketImpl: FakeSocket });
  await bridge.open();
  return bridge;
}

/** Attach the rejection expectation before the clock moves, so nothing is unhandled. */
function expectRejection(promise, message) {
  return expect(promise).rejects.toThrow(message);
}

describe("web CLI bridge advance watchdog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.last = null;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps a pending advance alive while real text streams past the 180s inactivity window", async () => {
    const bridge = await connected();
    const socket = FakeSocket.last;
    const advance = bridge.advance({ requestId: "r1" });
    let settled = false;
    advance.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(CLI_BRIDGE_ADVANCE_TIMEOUT_MS - 10_000);
    socket.text({ requestId: "r1", text: "山" });
    await vi.advanceTimersByTimeAsync(CLI_BRIDGE_ADVANCE_TIMEOUT_MS - 10_000);
    expect(settled).toBe(false);

    socket.result("1", { value: { done: true } });
    await expect(advance).resolves.toEqual({ done: true });
  });

  it("rejects a genuinely idle advance at the inactivity timeout", async () => {
    const bridge = await connected();
    const advance = bridge.advance({ requestId: "r1" });
    const rejection = expectRejection(advance, "cli.bridgeTimeout");
    await vi.advanceTimersByTimeAsync(CLI_BRIDGE_ADVANCE_TIMEOUT_MS - 1);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(1);
    await rejection;
  });

  it("does not treat empty text deltas or stale request ids as progress", async () => {
    const bridge = await connected();
    const socket = FakeSocket.last;
    const advance = bridge.advance({ requestId: "r1" });
    const rejection = expectRejection(advance, "cli.bridgeTimeout");

    await vi.advanceTimersByTimeAsync(CLI_BRIDGE_ADVANCE_TIMEOUT_MS - 10_000);
    socket.text({ requestId: "r1", text: "" });
    socket.text({ requestId: "other-request", text: "not mine" });
    socket.text({ text: "no request id but real text" });
    await vi.advanceTimersByTimeAsync(10_000);
    await rejection;
  });

  it("still ends at the finite hard cap when progress never stops", async () => {
    const bridge = await connected();
    const socket = FakeSocket.last;
    const advance = bridge.advance({ requestId: "r1" });
    const rejection = expectRejection(advance, "cli.bridgeTimeout");

    // 100s of progress at a time: never idle, but the 15 minute ceiling holds.
    for (let elapsed = 0; elapsed < 800_000; elapsed += 100_000) {
      await vi.advanceTimersByTimeAsync(100_000);
      socket.text({ requestId: "r1", text: "still going" });
    }
    await vi.advanceTimersByTimeAsync(100_000);
    await rejection;
  });

  it("rejects on an error result and ignores late progress afterwards", async () => {
    const bridge = await connected();
    const socket = FakeSocket.last;
    const advance = bridge.advance({ requestId: "r1" });
    socket.result("1", { ok: false, error: "cli.failed" });
    await expect(advance).rejects.toThrow("cli.failed");

    socket.text({ requestId: "r1", text: "late" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears pending work and timers when the bridge closes", async () => {
    const bridge = await connected();
    const advance = bridge.advance({ requestId: "r1" });
    // The closing socket reports the pending invoke as disconnected; the point
    // is that it settles immediately and leaves no timer behind.
    const rejection = expectRejection(advance, "cli.bridge");
    bridge.close();
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("submits the invoke once even when many progress frames arrive", async () => {
    const bridge = await connected();
    const socket = FakeSocket.last;
    const advance = bridge.advance({ requestId: "r1" });
    for (let i = 0; i < 20; i++) socket.text({ requestId: "r1", text: `chunk ${i}` });
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0].channel).toBe(CLI_BRIDGE_CHANNEL.ADVANCE);
    socket.result("1", { value: { done: true } });
    await advance;
  });
});
