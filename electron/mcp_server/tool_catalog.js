/**
 * Builds the MCP tool catalog from canvas tool schemas.
 * Filters out direct image/video generation tools and formats MCP definitions.
 */

import { CANVAS_TOOL_SCHEMAS } from "../../src/canvas/agent/canvas_tools.js";

import { READ_ONLY_PREVIEW_OPTION } from "./editor_handoff.js";

const EXCLUDED_TOOLS = new Set([
  "generate_image",
  "generate_image_web",
  "update_plan",
  "get_plan",
]);

/**
 * Builds the MCP tools list from CANVAS_TOOL_SCHEMAS.
 * @returns {Array} MCP tool definitions {name, description, inputSchema}
 */
export function buildMcpTools() {
  const tools = [];

  // Add canvas tools
  for (const item of CANVAS_TOOL_SCHEMAS) {
    if (item.type === "function" && item.function) {
      const fn = item.function;
      if (!EXCLUDED_TOOLS.has(fn.name)) {
        const inputSchema = fn.parameters || { type: "object", properties: {} };
        const isCapture = fn.name === "capture_canvas";
        tools.push({
          name: fn.name,
          description: isCapture
            ? `${fn.description} Use the existing editable VOO editor for handoff. The read-only link is opt-in.`
            : fn.description || "",
          inputSchema: isCapture
            ? { ...inputSchema, properties: { ...inputSchema.properties, includeReadOnlyPreview: READ_ONLY_PREVIEW_OPTION } }
            : inputSchema,
        });
      }
    }
  }

  // Add voo_status tool
  tools.push({
    name: "voo_status",
    description: "Check the active VOO canvas before editing. If disconnected, open editorEntryUrl automatically in the host's right-side browser when available, then verify the connection. Reuse the existing editable editor when connected.",
    inputSchema: {
      type: "object",
      properties: { includeReadOnlyPreview: READ_ONLY_PREVIEW_OPTION },
    },
  });

  return tools;
}
