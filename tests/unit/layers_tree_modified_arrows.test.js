// ⌘/Ctrl+↑↓ reorder the layer stack in the editor shortcut stage (Figma). The
// layers listbox sees the same keydown afterwards and used to move its focus
// and selection as if the arrow were plain, so one reorder also changed what
// was selected. The tree must leave modified arrows to the shortcut stage.
import { describe, expect, it, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const items = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 0, depth: 1, isActiveCanvas: true },
  { key: "layer-1-b", domId: "layer-row-b", type: "layer", canvasId: "1", layerId: "b", index: 1, depth: 1, isActiveCanvas: true },
];

describe("layers tree modified arrows", () => {
  it.each([
    ["ArrowUp", { metaKey: true }],
    ["ArrowDown", { metaKey: true }],
    ["ArrowUp", { ctrlKey: true }],
    ["ArrowDown", { ctrlKey: true }],
  ])("leaves %s with a reorder modifier to the shortcut stage", (key, modifiers) => {
    const callbacks = { onSelectLayer: vi.fn(), onSelectCanvas: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key,
        items,
        currentFocusedKey: "layer-1-b",
        activeCanvasId: "1",
        callbacks,
        ...modifiers,
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-b" });
    expect(callbacks.onSelectLayer).not.toHaveBeenCalled();
    expect(callbacks.onSelectCanvas).not.toHaveBeenCalled();
  });

  it("keeps plain arrows navigating the tree", () => {
    const callbacks = { onSelectLayer: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "ArrowUp",
        items,
        currentFocusedKey: "layer-1-b",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-a" });
    expect(callbacks.onSelectLayer).toHaveBeenCalledWith(0);
  });
});
