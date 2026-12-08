import { describe, expect, it } from "vitest";
import {
  createDocument,
  createImageNode,
  createRectNode,
  createTextNode,
} from "../../src/canvas/editor/scene_model.js";
import { reorderLayerBatchTo } from "../../src/canvas/editor/reorder-layer-batch.js";

describe("layer drag to very top above a container frame", () => {
  it("moves a lower root layer cleanly above a top frame and all of its children", () => {
    const img = createImageNode({ x: 0, y: 0, width: 200, height: 200, name: "图片" });
    const frame = {
      ...createRectNode({ x: 0, y: 0, width: 400, height: 300, name: "VOO MCP Launch Ca" }),
      isFrame: true,
    };
    const child1 = { ...createTextNode({ x: 10, y: 10, text: "Badge" }), parentId: frame.id };
    const child2 = { ...createTextNode({ x: 10, y: 40, text: "CTA Label" }), parentId: frame.id };
    const doc = {
      ...createDocument({ width: 1200, height: 800 }),
      nodes: [img, frame, child1, child2],
    };

    // Dragging `img` (docIndex 0) to the topmost slot above `frame` (docIndex 1).
    const reordered = reorderLayerBatchTo(doc, img.id, 1, img.id);
    expect(reordered).toBeTruthy();
    expect(reordered.map((n) => n.id)).toEqual([frame.id, child1.id, child2.id, img.id]);
  });
});
