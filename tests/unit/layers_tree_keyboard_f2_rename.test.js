// F2 is the conventional rename key for a tree row, and the layers tree
// documents it next to Enter. It must start a rename on the focused layer
// without doing anything on rows that have no editable name.
import { describe, expect, it, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const items = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 0, depth: 1, isActiveCanvas: true },
  { key: "layer-1-b", domId: "layer-row-b", type: "layer", canvasId: "1", layerId: "b", index: 1, depth: 1, isActiveCanvas: true },
  { key: "inactive-layer-2-c", domId: "layer-row-2-c", type: "inactive-layer", canvasId: "2", layerId: "c", index: 0, depth: 1, isActiveCanvas: false },
  { key: "canvas-background", domId: "layer-row-canvas-background", type: "background", canvasId: null, depth: 0, isActiveCanvas: true },
];

describe("layers tree F2 rename", () => {
  it("starts a rename on the focused layer", () => {
    const callbacks = { onStartRename: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "F2",
        items,
        currentFocusedKey: "layer-1-b",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-b" });
    expect(callbacks.onStartRename).toHaveBeenCalledWith("b");
  });

  it("does not rename a canvas, background or inactive layer row", () => {
    for (const key of ["canvas-1", "inactive-layer-2-c", "canvas-background"]) {
      const callbacks = { onStartRename: vi.fn() };
      expect(
        handleTreeNavigationKeyDown({
          key: "F2",
          items,
          currentFocusedKey: key,
          activeCanvasId: "1",
          callbacks,
        }),
        key,
      ).toEqual({ handled: false, nextFocusedKey: key });
      expect(callbacks.onStartRename, key).not.toHaveBeenCalled();
    }
  });

  it("leaves F2 unhandled when the tree is empty", () => {
    expect(
      handleTreeNavigationKeyDown({ key: "F2", items: [], callbacks: {} }),
    ).toEqual({ handled: false, nextFocusedKey: null });
  });
});
