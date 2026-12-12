import { describe, expect, it, vi } from "vitest";
import { createEngineGroups } from "../../src/canvas/editor/editor_engine_groups.js";
import { combinedBounds, nodeAABB } from "../../src/canvas/editor/scene_geometry.js";
import { frameSelectionUnit } from "../../src/canvas/editor/frame-selection-unit.js";

// Dogfooding repro: docs/qa/dogfood-flows.md, flow 2b.
// A user rotates a shape, multi-selects it with another layer and presses
// Cmd/Ctrl+G. The new group box is computed from the unrotated x/y/width/height
// fields, so the group's selection box no longer covers the rotated child.
// This test is expected to stay red until group bounds use each child's AABB.

const shape = (id, patch = {}) => ({
  id, kind: "rect", parentId: null, x: 0, y: 0, width: 100, height: 100,
  visible: true, rotation: 0, ...patch,
});

function fixture(nodes, ids) {
  let doc = { width: 1200, height: 800, nodes };
  const setDoc = vi.fn((next) => { doc = next; });
  const api = createEngineGroups({
    getDoc: () => doc,
    setDoc,
    select: vi.fn(),
    selectMany: vi.fn(),
    selection: { getIds: () => ids },
    clickUnitOf: (node) => frameSelectionUnit(doc, node),
    selectionUnits: () => [...new Set(ids.map((id) => frameSelectionUnit(doc, doc.nodes.find((node) => node.id === id))))],
  });
  return { api, doc: () => doc };
}

describe("dogfood: group bounds", () => {
  it("cover a rotated child's AABB, not just its unrotated box", () => {
    const rotated = shape("rotated", { x: 100, y: 100, width: 100, height: 100, rotation: 45 });
    const plain = shape("plain", { x: 300, y: 100, width: 50, height: 50 });
    const f = fixture([rotated, plain], ["rotated", "plain"]);
    f.api.groupSelection();
    const group = f.doc().nodes.find((node) => node.kind === "group");
    expect(group).toBeTruthy();
    const union = combinedBounds([nodeAABB(rotated), nodeAABB(plain)]);
    expect({
      x: group.x,
      y: group.y,
      width: group.width,
      height: group.height,
    }).toEqual({
      x: expect.closeTo(union.x, 2),
      y: expect.closeTo(union.y, 2),
      width: expect.closeTo(union.width, 2),
      height: expect.closeTo(union.height, 2),
    });
  });
});
