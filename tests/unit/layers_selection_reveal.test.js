// Selecting a layer on the canvas must reveal it in the Layers tree: the
// collapsed groups above it expand, while the group row that is itself the
// selection stays collapsed.
import { describe, expect, it } from "vitest";
import { revealSelectionInTree } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const objects = [
  { id: "outer", kind: "group", parentId: null },
  { id: "inner", kind: "group", parentId: "outer" },
  { id: "leaf", kind: "rect", parentId: "inner" },
  { id: "sibling", kind: "rect", parentId: null },
];

const collapsedFor = (ids) => new Map([["canvas-1", new Set(ids)]]);

describe("layers selection reveal", () => {
  it("expands every collapsed ancestor of the selected layer", () => {
    const collapsed = collapsedFor(["outer", "inner"]);
    const next = revealSelectionInTree(collapsed, {
      objects,
      canvasId: "canvas-1",
      selectedIds: ["leaf"],
      selectedGroupId: null,
    });
    expect([...next.get("canvas-1")]).toEqual([]);
    // The input map is not mutated.
    expect([...collapsed.get("canvas-1")]).toEqual(["outer", "inner"]);
  });

  it("keeps the selected group's own row collapsed but reveals its parent", () => {
    const next = revealSelectionInTree(collapsedFor(["outer", "inner"]), {
      objects,
      canvasId: "canvas-1",
      selectedIds: ["leaf"],
      selectedGroupId: "inner",
    });
    expect([...next.get("canvas-1")]).toEqual(["inner"]);
  });

  it("returns the same map when nothing is collapsed or hidden", () => {
    const collapsed = collapsedFor([]);
    expect(
      revealSelectionInTree(collapsed, {
        objects,
        canvasId: "canvas-1",
        selectedIds: ["leaf"],
        selectedGroupId: null,
      }),
    ).toBe(collapsed);
    expect(
      revealSelectionInTree(collapsedFor(["outer"]), {
        objects,
        canvasId: "canvas-1",
        selectedIds: ["sibling"],
        selectedGroupId: null,
      }),
    ).toEqual(collapsedFor(["outer"]));
  });

  it("leaves other canvases alone", () => {
    const collapsed = new Map([
      ["canvas-1", new Set(["outer"])],
      ["canvas-2", new Set(["outer"])],
    ]);
    const next = revealSelectionInTree(collapsed, {
      objects,
      canvasId: "canvas-1",
      selectedIds: ["leaf"],
      selectedGroupId: null,
    });
    expect([...next.get("canvas-1")]).toEqual([]);
    expect([...next.get("canvas-2")]).toEqual(["outer"]);
  });
});
