import { describe, expect, it, vi } from "vitest";
import { runAgentTurn } from "../../src/canvas/agent/canvas_agent.js";
import { isAstraDesign } from "../../src/canvas/agent/astra-design.js";
import { selectToolsForTurn } from "../../src/canvas/agent/design_prejudgment.js";
import { CANVAS_TOOL_SCHEMAS } from "../../src/canvas/agent/canvas_tools.js";
import { handleAgentMcp } from "../../electron/agent_mcp_server.js";

const bytes = (value) =>
  Buffer.byteLength(typeof value === "string" ? value : JSON.stringify(value), "utf8");

describe("actual Astra schema path", () => {
  it("recognizes Astra model ids with and without a provider prefix", () => {
    for (const model of [
      "gpt-6.3-astra",
      "codex:gpt-6.3-astra",
      "credits::gpt-6.3-astra",
      "gpt-6.3-astra-2026-01-01",
    ]) {
      expect(isAstraDesign(model), model).toBe(true);
    }
    expect(isAstraDesign("gpt-6.2-astra")).toBe(false);
  });

  it("bypasses opt-in and forwards the full registry, including storyboard", async () => {
    const seenTools = [];
    const brief = "design a music player card";
    // The same brief is scoped for non-Astra models, which is what makes the
    // Astra bypass observable rather than incidental.
    expect(selectToolsForTurn(CANVAS_TOOL_SCHEMAS, brief).length).toBeLessThan(
      CANVAS_TOOL_SCHEMAS.length,
    );

    const result = await runAgentTurn({
      config: { model: "gpt-6.3-astra" },
      history: [],
      userText: brief,
      tools: CANVAS_TOOL_SCHEMAS,
      htmlPipeline: false,
      executeTool: async () => ({ ok: true }),
      streamStep: async ({ tools }) => {
        seenTools.push(tools);
        return { text: "done", toolCalls: [] };
      },
    });

    expect(result).toBe("done");
    expect(seenTools).toHaveLength(1);
    expect(seenTools[0]).toHaveLength(CANVAS_TOOL_SCHEMAS.length);
    const names = seenTools[0].map((tool) => tool.function.name);
    expect(names).toContain("storyboard_edit");
    expect(names).toContain("build_layout");
  });

  it("serves the same full registry through the Codex MCP bridge without weakening authorization", async () => {
    const callTool = vi.fn(async (name) => ({ ok: true, name }));
    const session = { tools: CANVAS_TOOL_SCHEMAS, callTool };

    const toolsList = await handleAgentMcp(
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      session,
    );
    // tools/list exposes only the two meta-tools; the full registry arrives
    // when the model calls list_tools.
    expect(toolsList.tools.map((tool) => tool.name)).toEqual(["list_tools", "call_tool"]);

    const listed = await handleAgentMcp(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_tools", arguments: {} } },
      session,
    );
    const listedTools = JSON.parse(listed.content[0].text);
    expect(listedTools).toHaveLength(CANVAS_TOOL_SCHEMAS.length);
    expect(listedTools.map((tool) => tool.function.name)).toContain("storyboard_edit");

    const storyboard = await handleAgentMcp(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "call_tool", arguments: { name: "storyboard_edit", arguments: {} } },
      },
      session,
    );
    expect(storyboard).toEqual({ ok: true, name: "storyboard_edit" });
    expect(callTool).toHaveBeenCalledWith("storyboard_edit", {});

    const denied = await handleAgentMcp(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "call_tool", arguments: { name: "not_a_registered_tool", arguments: {} } },
      },
      session,
    );
    expect(denied.isError).toBe(true);
    expect(callTool).toHaveBeenCalledTimes(1);

    console.log(
      `astra schema bytes: tools=${CANVAS_TOOL_SCHEMAS.length} toolsJson=${bytes(CANVAS_TOOL_SCHEMAS)} ` +
        `mcpToolsList=${bytes({ jsonrpc: "2.0", id: 1, result: toolsList })} ` +
        `listToolsText=${bytes(listed.content[0].text)} ` +
        `listToolsRpc=${bytes({ jsonrpc: "2.0", id: 2, result: listed })}`,
    );
  });
});
