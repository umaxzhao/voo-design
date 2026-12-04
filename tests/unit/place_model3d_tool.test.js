import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storedAssets = new Map();

vi.mock("../../src/canvas/store/db.js", () => ({
  putImage: vi.fn(async (id, blob) => {
    storedAssets.set(id, blob);
  }),
  deleteImage: vi.fn(async (id) => {
    storedAssets.delete(id);
  }),
}));

import {
  CANVAS_TOOL_SCHEMAS,
  executeCanvasTool,
  TOOL_ERROR,
} from "../../src/canvas/agent/canvas_tools.js";
import {
  MCP_SERVER_PRESETS,
  validateMcpServers,
} from "../../src/shared/agent_mcp_servers.js";

/** Builds a minimal valid binary GLB (12-byte header + 4-byte padded JSON chunk). */
function makeMinimalGlbBytes() {
  const json = new TextEncoder().encode("{}  ");
  const total = 12 + 8 + json.length;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);          // version 2
  view.setUint32(8, total, true);      // byteLength
  view.setUint32(12, json.length, true);// chunk 0 length
  view.setUint32(16, 0x4e4f534a, true);// "JSON"
  bytes.set(json, 20);
  return bytes;
}

describe("place_model3d canvas tool & Forma MCP preset", () => {
  let mockDoc;
  let mockEditor;

  beforeEach(() => {
    storedAssets.clear();
    mockDoc = { canvasId: "doc_1", width: 1200, height: 800, nodes: [] };
    mockEditor = {
      getDocument: () => mockDoc,
      getDoc: () => mockDoc,
      getNode: (id) => mockDoc.nodes.find((n) => n.id === id) || null,
      setDoc: vi.fn((nextDoc) => {
        mockDoc = nextDoc;
      }),
      updateNode: vi.fn((id, patch) => {
        const target = mockDoc.nodes.find((n) => n.id === id);
        if (target) Object.assign(target, patch);
      }),
      selectExactly: vi.fn(),
      commitEditorDocument: vi.fn(),
    };
    globalThis.window = { __vooEditor: mockEditor };
  });

  afterEach(() => {
    delete globalThis.window;
    vi.restoreAllMocks();
  });

  it("registers place_model3d in CANVAS_TOOL_SCHEMAS", () => {
    const schema = CANVAS_TOOL_SCHEMAS.find((s) => s.function.name === "place_model3d");
    expect(schema).toBeDefined();
    expect(schema.function.parameters.properties).toHaveProperty("filePath");
    expect(schema.function.parameters.properties).toHaveProperty("glbBase64");
    expect(schema.function.parameters.properties).toHaveProperty("replaceLayerId");
    expect(schema.function.parameters.properties).toHaveProperty("formaScript");
  });

  it("places a .glb from a desktop filePath and persists formaScript for inspection", async () => {
    const glb = makeMinimalGlbBytes();
    globalThis.window.electronAPI = {
      readFileBytes: vi.fn().mockResolvedValue(glb),
    };

    const result = await executeCanvasTool("place_model3d", {
      filePath: "/tmp/forma-stand.glb",
      name: "Acrylic Stand",
      formaScript: "box(120, 80, 12) | bevel(top_rim, 3)",
      x: 100,
      y: 120,
      width: 320,
      height: 320,
    });

    expect(result.ok).toBe(true);
    expect(result.kind).toBe("model3d");
    expect(globalThis.window.electronAPI.readFileBytes).toHaveBeenCalledWith("/tmp/forma-stand.glb");
    expect(storedAssets.has(result.assetId)).toBe(true);

    const placed = mockDoc.nodes.find((n) => n.id === result.layerId);
    expect(placed.name).toBe("Acrylic Stand");
    expect(placed.x).toBe(100);
    expect(placed.y).toBe(120);
    expect(placed.width).toBe(320);
    expect(placed.model.generator).toBe("forma");
    expect(placed.model.formaScript).toBe("box(120, 80, 12) | bevel(top_rim, 3)");

    const tree = await executeCanvasTool("inspect_layer_tree", { layerId: result.layerId });
    expect(tree.root.model).toEqual({
      format: "glb",
      generator: "forma",
      formaScript: "box(120, 80, 12) | bevel(top_rim, 3)",
    });
  });

  it("updates an existing model3d layer in place via replaceLayerId while preserving ID and camera", async () => {
    const glbBase64 = Buffer.from(makeMinimalGlbBytes()).toString("base64");
    const first = await executeCanvasTool("place_model3d", {
      glbBase64,
      name: "Box",
      formaScript: "box(10, 10, 10)",
    });
    const node = mockDoc.nodes.find((n) => n.id === first.layerId);
    node.model.camera = { azimuth: 60, elevation: 25, distance: 4.2, fov: 35 };

    const updated = await executeCanvasTool("place_model3d", {
      glbBase64,
      replaceLayerId: first.layerId,
      formaScript: "box(12, 10, 10) | bevel(all, 1)",
    });

    expect(updated.ok).toBe(true);
    expect(updated.replaced).toBe(true);
    expect(updated.layerId).toBe(first.layerId);
    expect(mockDoc.nodes).toHaveLength(1);
    expect(mockDoc.nodes[0].model.camera.azimuth).toBe(60);
    expect(mockDoc.nodes[0].model.formaScript).toBe("box(12, 10, 10) | bevel(all, 1)");
  });

  it("rejects calls missing all source fields", async () => {
    await expect(executeCanvasTool("place_model3d", { name: "Empty" })).rejects.toMatchObject({
      code: TOOL_ERROR.INVALID_ARGS,
    });
  });

  it("provides valid built-in MCP server presets", () => {
    const ids = MCP_SERVER_PRESETS.map((preset) => preset.id);
    expect(ids).toEqual(expect.arrayContaining(["forma", "claude-code", "figma", "blender", "playwright"]));
    expect(() => validateMcpServers(MCP_SERVER_PRESETS)).not.toThrow();
  });
});
