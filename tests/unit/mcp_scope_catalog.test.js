import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { buildMcpTools, isReadOnlyTool } from "../../electron/mcp_server/tool_catalog.js";

// Deliberately explicit: a new tool changes the catalog hash and forces a
// scope audit before the suite passes again.
// 81 tools after merging main's set_instance_property and update_component_layers.
const CATALOG_HASH = "ae908687fbcfc0c07d5c9cd60b61249a0ef91653c35051510a41925b9f876c6e";
const EXPECTED_READ_ONLY = [
  "capture_canvas", "describe_selection", "export_code", "export_layers", "find_empty_space",
  "find_layers", "get_frame_slot", "get_path_nodes", "inspect_layer_tree", "inspect_layout",
  "lint_design", "list_comments", "list_component_variants", "list_instance_variant_properties",
  "list_styles", "list_variables", "voo_status",
];
const WRITE_FAMILIES = [
  "build_layout", "stream_layout", "mutate_layer_layout", "mutate_layer_style", "mutate_layer_text",
  "mutate_auto_layout", "batch_mutate_layers", "create_shape", "delete_layers", "duplicate_layer",
  "fork_frame", "select_layers", "group_layers", "ungroup_layers", "reorder_layer", "rename_layer",
  "create_component", "create_instance", "create_style", "apply_style", "bind_variable", "create_path",
  "place_image", "set_instance_override", "reset_instance_overrides", "swap_instance",
  "create_component_variant", "create_component_variants_batch", "create_component_variant_matrix",
  "set_instance_variant", "create_variable_collection", "add_variable_mode", "create_variable",
  "set_variable_value", "set_active_mode", "set_frame_slot", "set_code_connect", "set_text_range_style",
  "edit_path_nodes", "align_layers", "distribute_layers", "create_frame", "undo", "redo",
  "boolean_combine", "set_constraints", "new_document", "resize_document", "generate_vector",
  "vectorize_image", "edit_image", "upscale_image", "stock_image", "create_icon", "create_comment",
  "reply_comment", "resolve_comment", "delete_comment", "place_model3d", "edit_model3d",
  "storyboard_edit", "clip_edit",
];

describe("MCP scope catalog", () => {
  it("pins the full tool catalog so a new tool requires a scope audit", () => {
    const names = buildMcpTools().map((tool) => tool.name).sort();
    expect(names).toHaveLength(81);
    expect(createHash("sha256").update(names.join("\n")).digest("hex")).toBe(CATALOG_HASH);
  });

  it("classifies every tool and marks only inspection/export tools read-only", () => {
    const tools = buildMcpTools();
    expect(tools.filter((tool) => isReadOnlyTool(tool.name)).map((tool) => tool.name).sort())
      .toEqual([...EXPECTED_READ_ONLY].sort());
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(isReadOnlyTool(tool.name));
    }
  });

  it("requires explicit readOnlyHint and destructiveHint for every tool", () => {
    for (const tool of buildMcpTools()) {
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe("boolean");
      expect(typeof tool.annotations?.destructiveHint, tool.name).toBe("boolean");
      expect(tool.annotations.destructiveHint, tool.name).toBe(!tool.annotations.readOnlyHint);
    }
  });

  it("keeps every mutating family out of the read-only set", () => {
    for (const name of WRITE_FAMILIES) expect(isReadOnlyTool(name), name).toBe(false);
  });

  it("keeps export/inspect/list families read-only", () => {
    for (const name of EXPECTED_READ_ONLY) expect(isReadOnlyTool(name), name).toBe(true);
  });
});
