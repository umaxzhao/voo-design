// The layers tree is a listbox: Home/End jump to the first/last visible row,
// exactly like the arrow keys move one row at a time.
import { describe, expect, it, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const items = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 0, depth: 1, isActiveCanvas: true },
  { key: "layer-1-b", domId: "layer-row-b", type: "layer", canvasId: "1", layerId: "b", index: 1, depth: 1, isActiveCanvas: true },
  { key: "canvas-background", domId: "layer-row-canvas-background", type: "background", canvasId: null, depth: 0, isActiveCanvas: true },
];

describe("layers tree Home/End", () => {
  it("jumps to the first visible row with Home", () => {
    const callbacks = { onSelectCanvas: vi.fn(), onSelectLayer: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "Home",
        items,
        currentFocusedKey: "layer-1-b",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "canvas-1" });
    expect(callbacks.onSelectCanvas).toHaveBeenCalledWith("1");
    expect(callbacks.onSelectLayer).not.toHaveBeenCalled();
  });

  it("jumps to the last visible row with End and selects its type", () => {
    const callbacks = { onSelectLayer: vi.fn(), onSelectBackground: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "End",
        items,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "canvas-background" });
    expect(callbacks.onSelectBackground).toHaveBeenCalledTimes(1);
    expect(callbacks.onSelectLayer).not.toHaveBeenCalled();
  });

  it("selects a layer when the last row is a layer", () => {
    const callbacks = { onSelectLayer: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "End",
        items: items.slice(0, 3),
        currentFocusedKey: "canvas-1",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-b" });
    expect(callbacks.onSelectLayer).toHaveBeenCalledWith(1);
  });

  it("leaves an empty tree unhandled", () => {
    const result = handleTreeNavigationKeyDown({ key: "Home", items: [], callbacks: {} });
    expect(result).toEqual({ handled: false, nextFocusedKey: null });
  });
});

describe("layers tree Shift+Home/End", () => {
  it("extends the range to the last layer with Shift+End instead of selecting the background", () => {
    const callbacks = { onSelectRange: vi.fn(), onSelectBackground: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "End",
        shiftKey: true,
        items,
        currentFocusedKey: "layer-1-a",
        anchorLayerId: "a",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-b" });
    expect(callbacks.onSelectRange).toHaveBeenCalledWith("a", "b");
    expect(callbacks.onSelectBackground).not.toHaveBeenCalled();
  });

  it("extends the range to the first layer with Shift+Home", () => {
    const callbacks = { onSelectRange: vi.fn(), onSelectCanvas: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "Home",
        shiftKey: true,
        items,
        currentFocusedKey: "layer-1-b",
        anchorLayerId: "b",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-a" });
    expect(callbacks.onSelectRange).toHaveBeenCalledWith("b", "a");
    expect(callbacks.onSelectCanvas).not.toHaveBeenCalled();
  });

  it("does not extend past the active canvas", () => {
    const crossCanvasItems = [
      { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
      { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 0, depth: 1, isActiveCanvas: true },
      { key: "canvas-2", domId: "canvas-row-2", type: "canvas", canvasId: "2", depth: 0, isExpanded: true, isActiveCanvas: false },
      { key: "inactive-layer-2-c", domId: "layer-row-2-c", type: "inactive-layer", canvasId: "2", layerId: "c", index: 0, depth: 1, isActiveCanvas: false },
      { key: "canvas-background", domId: "layer-row-canvas-background", type: "background", canvasId: null, depth: 0, isActiveCanvas: true },
    ];
    const callbacks = { onSelectRange: vi.fn(), onSelectCanvasLayer: vi.fn(), onSelectBackground: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "End",
        shiftKey: true,
        items: crossCanvasItems,
        currentFocusedKey: "layer-1-a",
        anchorLayerId: "a",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-a" });
    expect(callbacks.onSelectRange).toHaveBeenCalledWith("a", "a");
    expect(callbacks.onSelectCanvasLayer).not.toHaveBeenCalled();
    expect(callbacks.onSelectBackground).not.toHaveBeenCalled();
  });
});
