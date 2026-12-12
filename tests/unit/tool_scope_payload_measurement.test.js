import { afterEach, describe, expect, it, vi } from "vitest";
import { PassThrough } from "node:stream";
import { streamChatTurn } from "../../src/canvas/agent/chat_stream.js";
import {
  planToolSelection,
  selectToolsForTurn,
} from "../../src/canvas/agent/design_prejudgment.js";
import { CANVAS_TOOL_SCHEMAS } from "../../src/canvas/agent/canvas_tools.js";
import { createMcpStdioServer } from "../../electron/mcp_server/stdio_server.js";

const sse = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
const CLOUD_CONFIG = {
  apiKey: "offline-measurement",
  baseUrl: "https://cloud.invalid/v1",
  model: "measure-model",
};
const BRIEFS = {
  "simple creation": "design a dark music player card",
  edit: "把标题改成红色",
  undo: "撤销刚才的修改",
  storyboard: "create a storyboard for a product launch",
};

const bytes = (text) => Buffer.byteLength(text, "utf8");
const namesOf = (tools) => tools.map((tool) => tool.function?.name ?? tool.name);

/** Intercepts the exact body chat_stream serializes, before any network call. */
async function captureCloudBody(tools) {
  const bodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      bodies.push(String(init?.body ?? ""));
      return new Response(
        sse({ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }),
      );
    }),
  );
  await streamChatTurn({
    config: CLOUD_CONFIG,
    messages: [{ role: "user", content: "measure" }],
    tools,
  });
  vi.unstubAllGlobals();
  expect(bodies).toHaveLength(1);
  return bodies[0];
}

/** Intercepts the exact newline-delimited JSON-RPC line the MCP server writes. */
async function captureMcpToolsList() {
  const input = new PassThrough();
  const output = new PassThrough();
  const server = createMcpStdioServer({ input, output, callTool: async () => ({}) });
  const line = await new Promise((resolve) => {
    let buffered = "";
    output.on("data", (chunk) => {
      buffered += chunk.toString("utf8");
      const newline = buffered.indexOf("\n");
      if (newline >= 0) resolve(buffered.slice(0, newline));
    });
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n`);
  });
  await server.close();
  input.end();
  output.end();
  return line;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("transmitted payload measurement (offline intercept)", () => {
  it("measures the actual serialized Cloud payload before and after opt-in", async () => {
    const before = await captureCloudBody(CANVAS_TOOL_SCHEMAS);
    const beforeJson = JSON.parse(before);
    expect(beforeJson.tools).toHaveLength(CANVAS_TOOL_SCHEMAS.length);

    const rows = {};
    for (const [label, brief] of Object.entries(BRIEFS)) {
      const after = await captureCloudBody(selectToolsForTurn(CANVAS_TOOL_SCHEMAS, brief));
      const afterJson = JSON.parse(after);
      // Only the tools field changes; model, messages and stream stay identical.
      expect(afterJson.model).toBe(beforeJson.model);
      expect(afterJson.messages).toEqual(beforeJson.messages);
      expect(afterJson.stream).toBe(true);
      expect(namesOf(afterJson.tools)).toEqual(
        namesOf(planToolSelection(CANVAS_TOOL_SCHEMAS, brief).tools),
      );
      rows[label] = {
        beforeTools: beforeJson.tools.length,
        afterTools: afterJson.tools.length,
        beforeBytes: bytes(before),
        afterBytes: bytes(after),
        savedBytes: bytes(before) - bytes(after),
      };
    }
    console.log(`cloud payload bytes: ${JSON.stringify(rows)}`);

    expect(rows["simple creation"].afterTools).toBeLessThan(rows["simple creation"].beforeTools);
    expect(rows.edit.afterTools).toBe(rows.edit.beforeTools);
    expect(rows.undo.afterTools).toBe(rows.undo.beforeTools);
  });

  it("intercepts the actual MCP tools/list and reports it unchanged for every brief", async () => {
    const line = await captureMcpToolsList();
    const tools = JSON.parse(line).result.tools;
    expect(tools.length).toBeGreaterThan(0);

    const rows = {};
    for (const [label, brief] of Object.entries(BRIEFS)) {
      // tools/list carries no user brief, so opt-in is not reachable here:
      // the actual after payload is the same line. The projection is labelled
      // as not wired and only quantifies the gap.
      const projected = JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { tools: planToolSelection(tools, brief).tools },
      });
      rows[label] = {
        wired: false,
        actualTools: tools.length,
        actualBytes: bytes(line),
        projectedTools: JSON.parse(projected).result.tools.length,
        projectedBytes: bytes(projected),
      };
    }
    console.log(`mcp tools/list bytes: ${JSON.stringify(rows)}`);

    for (const row of Object.values(rows)) expect(row.actualBytes).toBe(bytes(line));
    expect(rows["simple creation"].projectedTools).toBeLessThan(
      rows["simple creation"].actualTools,
    );
    expect(rows.edit.projectedTools).toBe(rows.edit.actualTools);
    expect(rows.undo.projectedTools).toBe(rows.undo.actualTools);
  });
});
