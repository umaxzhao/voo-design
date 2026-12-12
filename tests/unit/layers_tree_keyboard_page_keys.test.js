// The layers tree is a listbox: PageUp/PageDown move by a page of rows, and
// Shift+PageUp/PageDown extend the selection like Shift+Arrow does.
import { describe, expect, it, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const layers = Array.from({ length: 14 }, (_, index) => ({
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

describe("layers tree PageUp/PageDown", () => {
  it("moves down by a page and selects the row it lands on", () => {
    const callbacks = { onSelectLayer: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "PageDown",
        items,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-k" });
    expect(callbacks.onSelectLayer).toHaveBeenCalledWith(10);
  });

  it("moves up by a page", () => {
    const callbacks = { onSelectLayer: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "PageUp",
        items,
        currentFocusedKey: "layer-1-k",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-a" });
    expect(callbacks.onSelectLayer).toHaveBeenCalledWith(0);
  });

  it("clamps at the ends instead of wrapping", () => {
    const callbacks = { onSelectLayer: vi.fn(), onSelectBackground: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "PageDown",
        items,
        currentFocusedKey: "layer-1-j",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "canvas-background" });
    expect(callbacks.onSelectBackground).toHaveBeenCalledTimes(1);

    const upCallbacks = { onSelectCanvas: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "PageUp",
        items,
        currentFocusedKey: "layer-1-c",
        activeCanvasId: "1",
        callbacks: upCallbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "canvas-1" });
    expect(upCallbacks.onSelectCanvas).toHaveBeenCalledWith("1");
  });

  it("starts at the first row when the focused key is stale", () => {
    const callbacks = { onSelectCanvas: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "PageDown",
        items,
        currentFocusedKey: "layer-gone",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "canvas-1" });
    expect(callbacks.onSelectCanvas).toHaveBeenCalledWith("1");
  });

  it("leaves Cmd/Ctrl+PageDown to the shortcut stage", () => {
    expect(
      handleTreeNavigationKeyDown({
        key: "PageDown",
        metaKey: true,
        items,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks: {},
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-a" });
  });
});

describe("layers tree Shift+PageUp/PageDown", () => {
  it("extends the range to the page target", () => {
    const callbacks = { onSelectRange: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "PageDown",
        shiftKey: true,
        items,
        currentFocusedKey: "layer-1-a",
        anchorLayerId: "a",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-k" });
    expect(callbacks.onSelectRange).toHaveBeenCalledWith("a", "k");
  });

  it("does not cross the active canvas boundary", () => {
    const callbacks = { onSelectRange: vi.fn(), onSelectBackground: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "PageDown",
        shiftKey: true,
        items,
        currentFocusedKey: "layer-1-j",
        anchorLayerId: "j",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-j" });
    expect(callbacks.onSelectRange).not.toHaveBeenCalled();
    expect(callbacks.onSelectBackground).not.toHaveBeenCalled();
  });
});
