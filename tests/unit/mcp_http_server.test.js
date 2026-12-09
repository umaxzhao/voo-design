import { afterEach, describe, expect, it } from "vitest";
import { createMcpHttpServer, startMcpHttpServer } from "../../scripts/mcp-http-server.mjs";

const TOKEN = "test-token";
const TOOLS = [{ name: "echo", description: "Echo the arguments", inputSchema: { type: "object" } }];
const openGateways = [];

async function startGateway({ token = TOKEN, callTool, listTools } = {}) {
  const gateway = createMcpHttpServer({
    token,
    callTool: callTool ?? (async (name, args) => ({ name, args })),
    listTools: listTools ?? (async () => TOOLS),
  });
  await new Promise((resolve) => gateway.server.listen(0, "127.0.0.1", resolve));
  const { port } = gateway.server.address();
  const url = `http://127.0.0.1:${port}/mcp`;
  const post = (body, headers = {}) => fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const close = async () => {
    await new Promise((resolve) => gateway.server.close(resolve));
    await gateway.close();
  };
  openGateways.push(close);
  return { gateway, post, url };
}

afterEach(async () => {
  while (openGateways.length) await openGateways.pop()();
});

describe("MCP HTTP gateway", () => {
  it("answers initialize with VOO server info", async () => {
    const { post } = await startGateway();
    const response = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, { authorization: `Bearer ${TOKEN}` });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", serverInfo: { name: "voo" } } });
    expect(response.headers.get("mcp-session-id")).toBe("voo");
  });

  it("lists tools and runs one through the injected canvas call", async () => {
    const calls = [];
    const { post } = await startGateway({ callTool: async (name, args) => { calls.push([name, args]); return { ok: true, args }; } });
    const headers = { authorization: `Bearer ${TOKEN}` };
    const listed = await (await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, headers)).json();
    expect(listed.result.tools).toEqual(TOOLS);
    const called = await (await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { value: 7 } } }, headers)).json();
    expect(calls).toEqual([["echo", { value: 7 }]]);
    expect(called.result.content[0].type).toBe("text");
    expect(JSON.parse(called.result.content[0].text)).toEqual({ ok: true, args: { value: 7 } });
  });

  it("rejects requests without the bearer token", async () => {
    const { post } = await startGateway();
    const response = await post({ jsonrpc: "2.0", id: 1, method: "ping" });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthorized" });
  });

  it("accepts notifications without waiting for a reply", async () => {
    const { post } = await startGateway();
    const response = await post({ jsonrpc: "2.0", method: "notifications/initialized" }, { authorization: `Bearer ${TOKEN}` });
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
  });

  it("binds loopback by default", async () => {
    const started = await startMcpHttpServer({ port: 0, token: "loopback-token" });
    try {
      expect(started.server.address().address).toBe("127.0.0.1");
      expect(started.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    } finally {
      await started.close();
    }
  });

  it("answers a batch and keeps the order of replies", async () => {
    const { post } = await startGateway();
    const response = await post([
      { jsonrpc: "2.0", id: 10, method: "ping" },
      { jsonrpc: "2.0", id: 11, method: "tools/list" },
    ], { authorization: `Bearer ${TOKEN}` });
    const body = await response.json();
    expect(body.map((frame) => frame.id)).toEqual([10, 11]);
    expect(body[1].result.tools).toEqual(TOOLS);
  });
});
