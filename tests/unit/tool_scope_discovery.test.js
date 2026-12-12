import { describe, expect, it } from "vitest";
import {
  planToolSelection,
  selectToolsForTurn,
  toolSchemaName,
} from "../../src/canvas/agent/design_prejudgment.js";
import { CANVAS_TOOL_SCHEMAS } from "../../src/canvas/agent/canvas_tools.js";
import { buildMcpTools } from "../../electron/mcp_server/tool_catalog.js";

const OPTIONAL_NAMES = [
  "place_model3d",
  "generate_model3d",
  "list_comments",
  "add_comment",
  "reply_comment",
  "resolve_comment",
  "get_path_nodes",
  "edit_path_nodes",
  "boolean_combine",
  "create_variable",
  "bind_variable",
  "list_variables",
  "create_component",
  "create_instance",
  "export_code",
  "export_layers",
  "export_handoff",
];

const CORE_NAMES = [
  "build_layout",
  "create_frame",
  "create_shape",
  "mutate_layer_style",
  "mutate_layer_layout",
  "mutate_layer_text",
  "create_icon",
  "generate_image",
  "inspect_layer_tree",
  "capture_canvas",
  "align_layers",
  "delete_layer",
];

const mkTool = (name) => ({ type: "function", function: { name } });
const ELIGIBLE = [...CORE_NAMES, ...OPTIONAL_NAMES].map(mkTool);
const names = (tools) => tools.map(toolSchemaName);

describe("task-scoped tool discovery (conservative opt-in)", () => {
  it("scopes one clear creation brief and keeps every core tool", () => {
    const plan = planToolSelection(ELIGIBLE, "design a dark music player card");
    expect(plan.scoped).toBe(true);
    expect(plan.recovered).toBe(false);
    expect(plan.reason).toBe("scope:core");
    for (const name of CORE_NAMES) expect(names(plan.tools)).toContain(name);
    for (const name of ["place_model3d", "list_comments", "create_variable", "export_code"]) {
      expect(names(plan.tools)).not.toContain(name);
    }
  });

  it("keeps only the matched optional group for a single specialized intent", () => {
    const plan = planToolSelection(ELIGIBLE, "create a color variable named brand");
    expect(plan.scoped).toBe(true);
    expect(plan.matchedGroups).toEqual(["systems"]);
    expect(names(plan.tools)).toContain("create_variable");
    expect(names(plan.tools)).toContain("bind_variable");
    expect(names(plan.tools)).not.toContain("place_model3d");
    expect(names(plan.tools)).not.toContain("export_code");
  });

  it("recovers the full eligible set for multi-intent briefs (English and Chinese)", () => {
    for (const brief of [
      "draw a 3D model and export React code",
      "放一个 3D 模型并导出 React code",
      "做一个落地页，然后添加评论并导出代码",
    ]) {
      const plan = planToolSelection(ELIGIBLE, brief);
      expect(plan.scoped, brief).toBe(false);
      expect(plan.recovered, brief).toBe(true);
      expect(plan.reason, brief).toBe("multi-intent");
      expect(names(plan.tools), brief).toEqual(names(ELIGIBLE));
    }
  });

  it("recovers the full eligible set for Chinese edits and follow-ups", () => {
    for (const brief of [
      "把标题改成红色",
      "调整一下刚才的卡片间距",
      "再优化一下这个页面",
      "继续刚才的设计",
    ]) {
      const plan = planToolSelection(ELIGIBLE, brief);
      expect(plan.scoped, brief).toBe(false);
      expect(plan.recovered, brief).toBe(true);
      expect(plan.reason, brief).toBe("follow-up");
      expect(names(plan.tools), brief).toEqual(names(ELIGIBLE));
    }
  });

  it("recovers the full eligible set for cancellations", () => {
    for (const brief of ["取消刚才的 3D 模型", "算了，不要导出代码了", "never mind, stop"]) {
      const plan = planToolSelection(ELIGIBLE, brief);
      expect(plan.scoped, brief).toBe(false);
      expect(plan.recovered, brief).toBe(true);
      expect(plan.reason, brief).toBe("cancellation");
      expect(names(plan.tools), brief).toEqual(names(ELIGIBLE));
    }
  });

  it("never adds a tool outside the eligible input and never resurrects a denied tool", () => {
    const eligibleSubset = ELIGIBLE.filter((tool) => ["build_layout", "create_frame", "place_model3d", "export_code"].includes(toolSchemaName(tool)));
    expect(eligibleSubset.length).toBe(4);
    const plan = planToolSelection(eligibleSubset, "放一个 3D 模型", { deniedTools: ["place_model3d"] });
    expect(names(plan.tools)).toEqual(["build_layout", "create_frame", "export_code"]);
    for (const tool of plan.tools) expect(names(eligibleSubset)).toContain(toolSchemaName(tool));
  });

  it("applies denied tools to a recovered full set without dropping other tools", () => {
    const plan = planToolSelection(ELIGIBLE, "draw a 3D model and export React code", {
      deniedTools: ["place_model3d"],
    });
    expect(plan.recovered).toBe(true);
    expect(names(plan.tools)).not.toContain("place_model3d");
    expect(names(plan.tools)).toContain("generate_model3d");
    expect(names(plan.tools)).toContain("export_code");
    expect(plan.tools.length).toBe(ELIGIBLE.length - 1);
  });

  it("leaves small toolsets untouched and reports why", () => {
    const small = ELIGIBLE.slice(0, 4);
    const plan = planToolSelection(small, "取消刚才的 3D 模型");
    expect(plan.reason).toBe("small-toolset");
    expect(plan.tools).toEqual(small);
    expect(selectToolsForTurn(small, "取消刚才的 3D 模型")).toEqual(small);
  });

  it("understands MCP-shaped tools as well as API function schemas", () => {
    const mcpTool = { name: "place_model3d", description: "x", inputSchema: { type: "object" } };
    const apiTool = mkTool("place_model3d");
    expect(toolSchemaName(mcpTool)).toBe("place_model3d");
    expect(toolSchemaName(apiTool)).toBe("place_model3d");

    const mcpEligible = ELIGIBLE.map((tool) => ({
      name: toolSchemaName(tool),
      description: "test tool",
      inputSchema: { type: "object", properties: {} },
    }));
    const plan = planToolSelection(mcpEligible, "design a dark music player card");
    expect(plan.scoped).toBe(true);
    expect(names(plan.tools)).not.toContain("place_model3d");
    expect(names(plan.tools)).toContain("build_layout");
  });

  it("measures transmitted schema shapes separately for Cloud and Codex MCP", () => {
    const cloud = CANVAS_TOOL_SCHEMAS;
    const codexMcp = buildMcpTools();
    const cloudJson = JSON.stringify(cloud);
    const mcpJson = JSON.stringify(codexMcp);

    // Cloud sends OpenAI function schemas; Codex reaches the same canvas through MCP tools/list.
    for (const tool of cloud) {
      expect(tool.type).toBe("function");
      expect(typeof tool.function?.name).toBe("string");
      expect(tool.function?.parameters).toBeTypeOf("object");
    }
    for (const tool of codexMcp) {
      expect(typeof tool.name).toBe("string");
      expect(tool.inputSchema).toBeTypeOf("object");
      expect(tool.function).toBeUndefined();
    }

    // Chars and UTF-8 bytes are exact; token counts are not measurable in this
    // repository (no model tokenizer is installed), so they are not asserted.
    console.log(
      `schema measurement: cloud tools=${cloud.length} chars=${cloudJson.length} bytes=${Buffer.byteLength(cloudJson, "utf8")}; ` +
        `codex-mcp tools=${codexMcp.length} chars=${mcpJson.length} bytes=${Buffer.byteLength(mcpJson, "utf8")}`,
    );
    expect(cloudJson.length).toBeGreaterThan(0);
    expect(mcpJson.length).toBeGreaterThan(0);
  });
});
