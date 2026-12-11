// While an IME composition owns the keyboard, the layers tree must not act:
// Enter confirms a candidate (it must not rename the row), Escape cancels
// the composition (it must not unwind the selection), and arrows pick a
// candidate (they must not move the tree focus). The rename field and the
// editor shortcut stage already stand down for composing keys; the tree
// navigation model now takes the same flag the wiring passes from
// isComposingEvent.
import { describe, expect, it, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const items = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 0, depth: 1, isActiveCanvas: true },
  { key: "layer-1-b", domId: "layer-row-b", type: "layer", canvasId: "1", layerId: "b", index: 1, depth: 1, isActiveCanvas: true },
  { key: "layer-1-c", domId: "layer-row-c", type: "layer", canvasId: "1", layerId: "c", index: 2, depth: 1, isActiveCanvas: true },
];

function callbacks() {
  return {
    onSelectCanvas: vi.fn(),
    onSelectLayer: vi.fn(),
    onSelectExactly: vi.fn(),
    onStartRename: vi.fn(),
    onDeleteSelected: vi.fn(),
    onSelectRange: vi.fn(),
    onToggleSelect: vi.fn(),
  };
}

describe("layers tree leaves composing keys to the IME", () => {
  it.each([
    ["Enter", {}],
    ["Escape", { selectionCount: 3, selectedLayerIds: ["a", "b", "c"] }],
    ["ArrowDown", {}],
    ["Delete", {}],
    ["F2", {}],
  ])("does not handle %s while composing", (key, extra) => {
    const cb = callbacks();
    expect(
      handleTreeNavigationKeyDown({
        key,
        items,
        currentFocusedKey: "layer-1-b",
        activeCanvasId: "1",
        isComposing: true,
        callbacks: cb,
        ...extra,
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-b" });
    for (const fn of Object.values(cb)) expect(fn).not.toHaveBeenCalled();
  });

  it("still acts on the same keys outside a composition", () => {
    const cb = callbacks();
    expect(
      handleTreeNavigationKeyDown({
        key: "Enter",
        items,
        currentFocusedKey: "layer-1-b",
        activeCanvasId: "1",
        isComposing: false,
        callbacks: cb,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-b" });
    expect(cb.onStartRename).toHaveBeenCalledWith("b");
  });
});
