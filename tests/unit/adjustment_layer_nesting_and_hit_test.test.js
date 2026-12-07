import { describe, expect, it, vi } from "vitest";
import {
  createAdjustmentNode,
  createDocument,
  createImageNode,
  createRectNode,
} from "../../src/canvas/editor/scene_model.js";
import * as ops from "../../src/canvas/editor/doc_ops.js";
import { createEngineLayersController } from "../../src/canvas/editor/editor_engine_layers.js";

describe("adjustment layer canvas click-through and nesting", () => {
  it("skips adjustment layers during canvas point hit-testing and marquee selection", () => {
    const rect = createRectNode({ x: 100, y: 100, width: 200, height: 150 });
    const adj = createAdjustmentNode({
      x: 0,
      y: 0,
      width: 1200,
      height: 800,
      adjustmentKind: "hsl",
      adjustments: { hsl: { saturation: 25 } },
    });
    const doc = {
      ...createDocument({ width: 1200, height: 800 }),
      nodes: [rect, adj],
    };

    const hit = ops.nodeAtPoint(doc, { x: 150, y: 150 });
    expect(hit?.id).toBe(rect.id);

    const allHits = ops.nodeAtPoint(doc, { x: 150, y: 150 }, { all: true });
    expect(allHits.map((n) => n.id)).toEqual([rect.id]);

    const marqueeHits = ops.nodesWithin(doc, { x: 0, y: 0, width: 500, height: 500 });
    expect(marqueeHits.map((n) => n.id)).toEqual([rect.id]);
  });

  it("nests a new adjustment layer inside the selected image layer via clipTo right after it", async () => {
    const img = createImageNode({ x: 40, y: 60, width: 320, height: 240, name: "Photo" });
    const topRect = createRectNode({ x: 400, y: 60, width: 100, height: 100 });
    let doc = {
      ...createDocument({ width: 1200, height: 800 }),
      nodes: [img, topRect],
    };
    const selectExactly = vi.fn();
    const controller = createEngineLayersController({
      getDoc: () => doc,
      setDoc: (next) => { doc = next; },
      cache: {},
      selection: { getId: () => img.id },
      select: vi.fn(),
      selectExactly,
      maskTools: { api: {} },
      paintTools: { api: {} },
      getPixelSelection: () => null,
      clearPixelSelection: vi.fn(),
      setTool: vi.fn(),
    });

    const adj = await controller.addAdjustmentLayer("hsl", { hsl: { saturation: 20 } }, "饱和度");

    expect(adj.clipTo).toBe(img.id);
    expect(adj.x).toBe(40);
    expect(adj.y).toBe(60);
    expect(adj.width).toBe(320);
    expect(adj.height).toBe(240);
    // Placed immediately after the target image, before topRect.
    expect(doc.nodes.map((n) => n.id)).toEqual([img.id, adj.id, topRect.id]);
    expect(selectExactly).toHaveBeenCalledWith([adj.id]);
  });

  it("nests a new adjustment layer inside a selected frame via parentId", async () => {
    const frame = {
      ...createRectNode({ x: 50, y: 80, width: 600, height: 400, name: "Frame 1" }),
      isFrame: true,
    };
    let doc = {
      ...createDocument({ width: 1200, height: 800 }),
      nodes: [frame],
    };
    const controller = createEngineLayersController({
      getDoc: () => doc,
      setDoc: (next) => { doc = next; },
      cache: {},
      selection: { getId: () => frame.id },
      select: vi.fn(),
      selectExactly: vi.fn(),
      maskTools: { api: {} },
      paintTools: { api: {} },
      getPixelSelection: () => null,
      clearPixelSelection: vi.fn(),
      setTool: vi.fn(),
    });

    const adj = await controller.addAdjustmentLayer("hsl", { hsl: { saturation: 10 } }, "饱和度");
    expect(adj.parentId).toBe(frame.id);
    expect(adj.clipTo).toBeNull();
  });
});
