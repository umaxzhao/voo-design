import { afterEach, describe, expect, it, vi } from "vitest";
import { startCanvasMcpLink } from "../../src/canvas/mcp/canvas_mcp_link.js";
import { CLI_BRIDGE_CHANNEL as C, CLI_BRIDGE_EVENT as E } from "../../src/shared/cli_bridge_protocol.js";

function fakeSockets() {
  const sockets = [];
  class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    constructor(url) {
      this.url = url;
      this.readyState = Socket.CONNECTING;
      this.listeners = {};
      this.sent = [];
      sockets.push(this);
    }
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() {
      if (this.readyState === Socket.CLOSED) return;
      this.readyState = Socket.CLOSED;
      this.fire("close");
    }
    fire(type, event = {}) { for (const listener of this.listeners[type] ?? []) listener(event); }
    open() { this.readyState = Socket.OPEN; this.fire("open"); }
    drop() { this.readyState = Socket.CLOSED; this.fire("close"); }
    message(frame) { this.fire("message", { data: JSON.stringify(frame) }); }
  }
  return { Socket, sockets };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("canvas MCP link resilience", () => {
  it("times out a handshake that never opens and retries", () => {
    vi.useFakeTimers();
    const { Socket, sockets } = fakeSockets();
    vi.stubGlobal("WebSocket", Socket);
    const stop = startCanvasMcpLink({
      url: "ws://127.0.0.1:1", executeTool: vi.fn(),
      retryBaseMs: 100, retryMaxMs: 400, connectTimeoutMs: 50,
    });
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(50);
    expect(sockets[0].readyState).toBe(Socket.CLOSED);
    vi.advanceTimersByTime(100);
    expect(sockets).toHaveLength(2);
    stop();
  });

  it("registers on open and reconnects with the base delay after a drop", () => {
    vi.useFakeTimers();
    const { Socket, sockets } = fakeSockets();
    vi.stubGlobal("WebSocket", Socket);
    const stop = startCanvasMcpLink({ url: "ws://127.0.0.1:1", executeTool: vi.fn(), retryBaseMs: 100, retryMaxMs: 400 });
    sockets[0].open();
    expect(sockets[0].sent[0]).toMatchObject({ channel: C.MCP_REGISTER_CANVAS });
    sockets[0].drop();
    vi.advanceTimersByTime(99);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
    stop();
  });

  it("reconnects when an open socket stops answering heartbeats", () => {
    vi.useFakeTimers();
    const { Socket, sockets } = fakeSockets();
    vi.stubGlobal("WebSocket", Socket);
    const stop = startCanvasMcpLink({
      url: "ws://127.0.0.1:1", executeTool: vi.fn(),
      retryBaseMs: 10, retryMaxMs: 40, heartbeatIntervalMs: 100, heartbeatTimeoutMs: 50,
    });
    sockets[0].open();
    vi.advanceTimersByTime(100);
    expect(sockets[0].sent.some((frame) => frame.channel === C.MCP_STATUS)).toBe(true);
    vi.advanceTimersByTime(50);
    expect(sockets[0].readyState).toBe(Socket.CLOSED);
    vi.advanceTimersByTime(10);
    expect(sockets).toHaveLength(2);
    stop();
  });

  it("keeps the socket when a heartbeat is answered", () => {
    vi.useFakeTimers();
    const { Socket, sockets } = fakeSockets();
    vi.stubGlobal("WebSocket", Socket);
    const stop = startCanvasMcpLink({
      url: "ws://127.0.0.1:1", executeTool: vi.fn(),
      retryBaseMs: 10, retryMaxMs: 40, heartbeatIntervalMs: 100, heartbeatTimeoutMs: 50,
    });
    sockets[0].open();
    vi.advanceTimersByTime(100);
    const beat = sockets[0].sent.find((frame) => frame.channel === C.MCP_STATUS);
    sockets[0].message({ type: "result", id: beat.id, ok: true, value: {} });
    vi.advanceTimersByTime(50);
    expect(sockets[0].readyState).toBe(Socket.OPEN);
    vi.advanceTimersByTime(100);
    expect(sockets[0].sent.filter((frame) => frame.channel === C.MCP_STATUS)).toHaveLength(2);
    stop();
  });

  it("stops reconnecting after cancel", () => {
    vi.useFakeTimers();
    const { Socket, sockets } = fakeSockets();
    vi.stubGlobal("WebSocket", Socket);
    const stop = startCanvasMcpLink({ url: "ws://127.0.0.1:1", executeTool: vi.fn(), retryBaseMs: 100, retryMaxMs: 400 });
    sockets[0].open();
    stop();
    expect(sockets[0].readyState).toBe(Socket.CLOSED);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(1);
  });

  it("answers concurrent tool calls with matching ids and isolated errors", async () => {
    const { Socket, sockets } = fakeSockets();
    vi.stubGlobal("WebSocket", Socket);
    const resolvers = new Map();
    const executeTool = vi.fn((name) => new Promise((resolve, reject) => resolvers.set(name, { resolve, reject })));
    const stop = startCanvasMcpLink({ url: "ws://127.0.0.1:1", executeTool });
    sockets[0].open();
    sockets[0].message({ type: "event", channel: E.MCP_TOOL_CALL, payload: { id: "a", name: "one", args: {} } });
    sockets[0].message({ type: "event", channel: E.MCP_TOOL_CALL, payload: { id: "b", name: "two", args: {} } });
    resolvers.get("one").resolve({ value: 1 });
    resolvers.get("two").reject(new Error("boom"));
    await vi.waitFor(() => {
      expect(sockets[0].sent.filter((frame) => frame.channel === C.MCP_TOOL_RESULT)).toHaveLength(2);
    });
    const results = sockets[0].sent
      .filter((frame) => frame.channel === C.MCP_TOOL_RESULT)
      .map((frame) => frame.args[0]);
    expect(results).toEqual(expect.arrayContaining([
      { id: "a", ok: true, value: { value: 1 } },
      { id: "b", ok: false, error: "boom" },
    ]));
    stop();
  });
});
