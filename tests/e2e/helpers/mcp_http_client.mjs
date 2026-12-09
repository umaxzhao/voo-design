/**
 * MCP HTTP acceptance: initialize, tools/list, read canvas, create a shape,
 * inspect it, undo, inspect again. Also checks concurrency, error recovery,
 * bearer rejection and session close.
 *
 * Usage: node tests/e2e/helpers/mcp_http_client.mjs http://127.0.0.1:8787/mcp <bearer-token>
 * Requires the VOO app (or bridge + canvas) and the MCP gateway to be running.
 */
const url = process.argv[2] || "http://127.0.0.1:8789/mcp";
const token = process.argv[3] || "test-token";
let nextId = 0;
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), detail });
  if (!ok) console.error(`FAIL ${name}: ${JSON.stringify(detail)}`);
};

async function send(frame, tok = token) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(tok === null ? {} : { authorization: `Bearer ${tok}` }),
    },
    body: JSON.stringify(frame),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function rpc(method, params, tok) {
  return send({ jsonrpc: "2.0", id: ++nextId, method, params }, tok);
}

const toolText = (reply) => {
  const content = reply?.body?.result?.content;
  const text = Array.isArray(content) ? content.find((item) => item.type === "text")?.text : "";
  try { return JSON.parse(text); } catch { return text; }
};

const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "voo-acceptance", version: "1" } });
check("initialize", init.status === 200 && init.body?.result?.serverInfo?.name === "voo", init.body?.result?.serverInfo);

const listed = await rpc("tools/list", {});
const toolNames = (listed.body?.result?.tools ?? []).map((tool) => tool.name);
check("tools/list", ["inspect_layer_tree", "create_shape", "undo", "find_layers"].every((name) => toolNames.includes(name)), { count: toolNames.length });

const before = await rpc("tools/call", { name: "inspect_layer_tree", arguments: { depth: 3 } });
const beforeTree = toolText(before);
check("read canvas", beforeTree?.totalCount === 0, beforeTree);

const created = await rpc("tools/call", {
  name: "create_shape",
  arguments: { kind: "rect", x: 120, y: 90, width: 160, height: 100, fill: "#ff3366", name: "MCP Acceptance Rect" },
});
check("create test object", !created.body?.result?.isError, toolText(created));

const after = await rpc("tools/call", { name: "inspect_layer_tree", arguments: { depth: 3 } });
const afterTree = toolText(after);
const afterText = JSON.stringify(afterTree);
check("canvas reflects create", afterTree?.totalCount === 1 && afterText.includes("MCP Acceptance Rect"), { totalCount: afterTree?.totalCount });

const undone = await rpc("tools/call", { name: "undo", arguments: {} });
check("undo", !undone.body?.result?.isError, toolText(undone));

const restored = await rpc("tools/call", { name: "inspect_layer_tree", arguments: { depth: 3 } });
const restoredTree = toolText(restored);
check("canvas reflects undo", restoredTree?.totalCount === 0, { totalCount: restoredTree?.totalCount });

const concurrentFrames = [
  { jsonrpc: "2.0", id: ++nextId, method: "tools/call", params: { name: "find_layers", arguments: {} } },
  { jsonrpc: "2.0", id: ++nextId, method: "tools/call", params: { name: "describe_selection", arguments: {} } },
];
const concurrent = await Promise.all(concurrentFrames.map((frame) => send(frame)));
check(
  "concurrent calls keep ids",
  concurrent.length === 2 && concurrent[0].body?.id === concurrentFrames[0].id && concurrent[1].body?.id === concurrentFrames[1].id &&
    concurrent.every((reply) => !reply.body?.result?.isError),
  concurrent.map((reply) => ({ id: reply.body?.id, error: reply.body?.result?.isError })),
);

const badTool = await rpc("tools/call", { name: "does_not_exist", arguments: {} });
const ping = await rpc("ping", {});
check("error recovery", badTool.body?.result?.isError === true && ping.body?.result !== undefined, {
  badToolError: badTool.body?.result?.isError,
  pingOk: ping.status === 200,
});

const noToken = await rpc("ping", {}, null);
const wrongToken = await rpc("ping", {}, "wrong-token");
check("bearer required", noToken.status === 401 && wrongToken.status === 401, { noToken: noToken.status, wrongToken: wrongToken.status });

const closed = await fetch(url, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
check("session close", closed.status === 200, { status: closed.status });

const failed = results.filter((entry) => !entry.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results }, null, 1));
process.exit(failed.length ? 1 : 0);
