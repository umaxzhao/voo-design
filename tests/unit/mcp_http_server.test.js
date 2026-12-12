import { afterEach, describe, expect, it, vi } from "vitest";
import { createMcpHttpServer, startMcpHttpServer } from "../../scripts/mcp-http-server.mjs";

const TOKEN = "test-token";
const TOOLS = [{ name: "echo", description: "Echo the arguments", inputSchema: { type: "object" } }];
const openGateways = [];

async function startGateway({ token = TOKEN, callTool, listTools, getScope, getToken, onToolCall } = {}) {
  const gateway = createMcpHttpServer({
    token,
    callTool: callTool ?? (async (name, args) => ({ name, args })),
    listTools: listTools ?? (async () => TOOLS),
    ...(getScope ? { getScope } : {}),
    ...(getToken ? { getToken } : {}),
    ...(onToolCall ? { onToolCall } : {}),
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
    const { post } = await startGateway({ getScope: () => "write", callTool: async (name, args) => { calls.push([name, args]); return { ok: true, args }; } });
    const headers = { authorization: `Bearer ${TOKEN}` };
    const listed = await (await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, headers)).json();
    expect(listed.result.tools).toEqual(TOOLS);
    const called = await (await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { value: 7 } } }, headers)).json();
    expect(calls).toEqual([["echo", { value: 7 }]]);
    expect(called.result.content[0].type).toBe("text");
    expect(JSON.parse(called.result.content[0].text)).toEqual({ ok: true, args: { value: 7 } });
  });

  it("rejects write tools in read-only scope and still allows reads", async () => {
    const calls = [];
    const { post } = await startGateway({
      getScope: () => "read",
      callTool: async (name) => { calls.push(name); return { name }; },
      listTools: async () => [{ name: "inspect_layer_tree" }, { name: "create_shape" }, { name: "undo" }],
    });
    const headers = { authorization: `Bearer ${TOKEN}` };
    const read = await (await post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "inspect_layer_tree", arguments: {} } }, headers)).json();
    expect(read.result.isError).toBeUndefined();
    for (const [id, name] of [[2, "create_shape"], [3, "undo"]]) {
      const denied = await (await post({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: {} } }, headers)).json();
      expect(denied.result.isError).toBe(true);
      expect(denied.result.content[0].text).toContain("read-only");
      expect(denied.result.content[0].text).toContain(name);
    }
    expect(calls).toEqual(["inspect_layer_tree"]);
  });

  it("allows write tools in read/write scope", async () => {
    const calls = [];
    const { post } = await startGateway({
      getScope: () => "write",
      callTool: async (name) => { calls.push(name); return {}; },
      listTools: async () => [{ name: "create_shape" }],
    });
    const response = await (await post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_shape", arguments: {} } }, { authorization: `Bearer ${TOKEN}` })).json();
    expect(response.result.isError).toBeUndefined();
    expect(calls).toEqual(["create_shape"]);
  });

  it("rotates the token in place and lets an in-flight call finish", async () => {
    let current = "old-token";
    let release;
    let started = false;
    const pending = new Promise((resolve) => { release = resolve; });
    const { post } = await startGateway({
      getToken: () => current,
      getScope: () => "write",
      callTool: async () => { started = true; return pending; },
      listTools: async () => [{ name: "inspect_layer_tree" }],
    });
    const oldHeaders = { authorization: "Bearer old-token" };
    const inFlight = post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "inspect_layer_tree", arguments: {} } }, oldHeaders);
    await vi.waitFor(() => expect(started).toBe(true));
    current = "new-token";
    release({ ok: true });
    const finished = await (await inFlight).json();
    expect(finished.result.isError).toBeUndefined();
    expect(finished.result.content[0].text).toBe('{"ok":true}');
    expect((await post({ jsonrpc: "2.0", id: 2, method: "ping" }, oldHeaders)).status).toBe(401);
    expect((await post({ jsonrpc: "2.0", id: 3, method: "ping" }, { authorization: "Bearer new-token" })).status).toBe(200);
  });

  it("audits tool name, scope, outcome and duration without arguments or token", async () => {
    const entries = [];
    const secret = "DOCUMENT-CONTENT";
    const { post } = await startGateway({
      getScope: () => "read",
      onToolCall: (entry) => entries.push(entry),
      callTool: async (name, args) => {
        if (name === "inspect_layer_tree") return { seen: args };
        throw new Error(`boom ${args?.secret ?? ""}`);
      },
      listTools: async () => [{ name: "inspect_layer_tree" }, { name: "create_shape" }, { name: "inspect_layout" }],
    });
    const headers = { authorization: `Bearer ${TOKEN}` };
    await post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "inspect_layer_tree", arguments: { secret } } }, headers);
    await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "create_shape", arguments: { secret } } }, headers);
    await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "inspect_layout", arguments: { secret } } }, headers);
    expect(entries.map((entry) => [entry.tool, entry.scope, entry.ok, entry.errorCode])).toEqual([
      ["inspect_layer_tree", "read", true, null],
      ["create_shape", "read", false, "readOnly"],
      ["inspect_layout", "read", false, "toolError"],
    ]);
    for (const entry of entries) expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(TOKEN);
    entries.length = 0;
    await post({ jsonrpc: "2.0", id: 4, method: "ping" }, { authorization: "Bearer wrong" });
    expect(entries).toEqual([]);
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
