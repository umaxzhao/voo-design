// Escape while the layers tree has focus is a selection unwind: a range or
// multi-selection collapses back to the active row, matching Figma's Esc.
// A plain single selection is left alone.
import { describe, expect, it, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const layers = Array.from({ length: 5 }, (_, index) => ({
  key: `layer-1-${String.fromCharCode(97 + index)}`,
  domId: `layer-row-${String.fromCharCode(97 + index)}`,
  type: "layer",
  canvasId: "1",
  layerId: String.fromCharCode(97 + index),
  index,
  depth: 1,
  isActiveCanvas: true,
}));

const items = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  ...layers,
  { key: "canvas-background", domId: "layer-row-canvas-background", type: "background", canvasId: null, depth: 0, isActiveCanvas: true },
];

describe("layers tree Escape unwinds selection", () => {
  it("collapses a multi-selection back to the focused row", () => {
    const callbacks = {
      onSelectExactly: vi.fn(),
      onSelectLayer: vi.fn(),
    };
    expect(
      handleTreeNavigationKeyDown({
        key: "Escape",
        items,
        currentFocusedKey: "layer-1-c",
        activeCanvasId: "1",
        selectionCount: 3,
        selectedLayerIds: ["a", "b", "c"],
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-c" });
    expect(callbacks.onSelectExactly).toHaveBeenCalledWith(["c"]);
    expect(callbacks.onSelectExactly).toHaveBeenCalledTimes(1);
    expect(callbacks.onSelectLayer).not.toHaveBeenCalled();
  });

  it("leaves a single selection untouched", () => {
    const callbacks = { onSelectExactly: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "Escape",
        items,
        currentFocusedKey: "layer-1-c",
        activeCanvasId: "1",
        selectionCount: 1,
        selectedLayerIds: ["c"],
        callbacks,
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-c" });
    expect(callbacks.onSelectExactly).not.toHaveBeenCalled();
  });

  it("does nothing when there is no multi-selection callback", () => {
    expect(
      handleTreeNavigationKeyDown({
        key: "Escape",
        items,
        currentFocusedKey: "layer-1-c",
        activeCanvasId: "1",
        selectionCount: 3,
        selectedLayerIds: ["a", "b", "c"],
        callbacks: {},
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-c" });
  });
});
