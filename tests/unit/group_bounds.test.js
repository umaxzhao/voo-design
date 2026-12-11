import { describe, expect, it } from "vitest";
import { createPathNode } from "../../src/canvas/editor/scene_model_paths.js";
import { createRectNode } from "../../src/canvas/editor/scene_model_node_builders.js";
import { groupBounds } from "../../src/canvas/editor/group_bounds.js";

describe("group bounds", () => {
  it("is the union of the children's real geometry", () => {
    const rect = createRectNode({ x: 200, y: 200, width: 80, height: 60 });
    const path = createPathNode({ points: [[600, 300], [660, 340], [620, 400]], stroke: "#f00", strokeWidth: 4, closed: true });
    const bounds = groupBounds([rect, path]);
    expect(bounds.x).toBe(200);
    expect(bounds.y).toBe(200);
    expect(bounds.width).toBeGreaterThan(400);
    expect(bounds.height).toBeGreaterThan(140);
  });

  it("wraps rotated geometry, not just the unrotated stored box", async () => {
    const { nodeAABB } = await import("../../src/canvas/editor/scene_geometry.js");
    const rotated = { ...createRectNode({ x: 100, y: 100, width: 100, height: 50 }), rotation: 45 };
    const bounds = groupBounds([rotated]);
    expect(bounds).toEqual(nodeAABB(rotated));
    expect(bounds.width).toBeGreaterThan(rotated.width);
    expect(bounds.height).toBeGreaterThan(rotated.height);
  });

  it("returns null for an empty selection", () => {
    expect(groupBounds([])).toBe(null);
  });
});
