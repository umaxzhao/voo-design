import { describe, expect, it, vi } from "vitest";
import { PassThrough } from "node:stream";
import { createMcpStdioServer } from "../../electron/mcp_server/stdio_server.js";

function stdio(options) {
  const input = new PassThrough();
  const output = new PassThrough();
  const replies = [];
  output.on("data", (chunk) => replies.push(...chunk.toString().trim().split("\n").map(JSON.parse)));
  const server = createMcpStdioServer({ input, output, ...options });
  let id = 0;
  return {
    async request(method, params) {
      const callId = ++id;
      input.write(JSON.stringify({ jsonrpc: "2.0", id: callId, method, params }) + "\n");
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const reply = replies.find((item) => item.id === callId);
        if (reply) return reply;
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
      throw new Error("Missing stdio reply");
    },
    close: server.close,
  };
}

describe("MCP canvas reconnect grace", () => {
  it("waits for a reconnecting canvas instead of failing the first tool call", async () => {
    let clock = 0;
    let canvasUp = false;
    const callTool = vi.fn(async (name) => {
      if (name === "voo_status") return { canvasConnected: canvasUp };
      if (!canvasUp) throw new Error("mcp.noCanvas");
      return { id: "frame" };
    });
    const s = stdio({
      callTool,
      canvasWaitMs: 1000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        if (clock >= 400) canvasUp = true;
      },
    });
    const reply = await s.request("tools/call", { name: "create_frame", arguments: {} });
    expect(reply.result.content[0].text).toBe('{"id":"frame"}');
    expect(callTool.mock.calls.filter(([name]) => name === "create_frame")).toHaveLength(2);
    await s.close();
  });

  it("returns a canvas error after the grace budget expires", async () => {
    let clock = 0;
    const callTool = vi.fn(async (name) => {
      if (name === "voo_status") return { canvasConnected: false };
      throw new Error("mcp.noCanvas");
    });
    const s = stdio({ callTool, canvasWaitMs: 300, now: () => clock, sleep: async (ms) => { clock += ms; } });
    const reply = await s.request("tools/call", { name: "create_frame", arguments: {} });
    expect(reply.result.isError).toBe(true);
    expect(reply.result.content[0].text).toContain("No VOO canvas is connected");
    expect(clock).toBeGreaterThanOrEqual(300);
    await s.close();
  });
});
