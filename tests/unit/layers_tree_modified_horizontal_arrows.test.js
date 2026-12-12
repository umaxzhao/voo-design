// ⌘/Ctrl+←/→ are editor chords, not tree navigation and not a nudge. The
// previous ownership split covered ⌘/Ctrl+↑↓ (reorder) but the left/right
// branches of the tree ignored the modifier, so a modified horizontal arrow
// expanded/collapsed the focused group *and* the drawing stage nudged the
// selection by a pixel. The shortcut catalog binds ↑↓←→ (with Shift) to the
// nudge, so modified horizontal arrows must do neither.
import { describe, expect, it, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";
import { handleDrawingShortcut } from "../../src/canvas/editor-shortcut-drawing.js";

const items = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  { key: "layer-1-g", domId: "layer-row-g", type: "layer", canvasId: "1", layerId: "g", index: 0, depth: 1, isGroup: true, isExpanded: false, isActiveCanvas: true },
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 1, depth: 1, isActiveCanvas: true },
];

describe("layers tree modified horizontal arrows", () => {
  it.each([
    ["ArrowRight", { metaKey: true }],
    ["ArrowRight", { ctrlKey: true }],
    ["ArrowLeft", { metaKey: true }],
    ["ArrowLeft", { ctrlKey: true }],
  ])("leaves %s (%o) to the editor stages", (key, modifiers) => {
    const callbacks = {
      onToggleGroupCollapse: vi.fn(),
      onToggleCanvasCollapse: vi.fn(),
      onSelectLayer: vi.fn(),
      onSelectCanvas: vi.fn(),
    };
    expect(
      handleTreeNavigationKeyDown({
        key,
        items,
        currentFocusedKey: "layer-1-g",
        activeCanvasId: "1",
        callbacks,
        ...modifiers,
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-g" });
    expect(callbacks.onToggleGroupCollapse).not.toHaveBeenCalled();
    expect(callbacks.onToggleCanvasCollapse).not.toHaveBeenCalled();
    expect(callbacks.onSelectLayer).not.toHaveBeenCalled();
  });

  it("keeps plain Left/Right expanding and collapsing the focused group", () => {
    const collapse = { onToggleGroupCollapse: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "ArrowRight",
        items,
        currentFocusedKey: "layer-1-g",
        activeCanvasId: "1",
        callbacks: collapse,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-g" });
    expect(collapse.onToggleGroupCollapse).toHaveBeenCalledWith("g", "1");
  });
});

function keyEvent(overrides = {}) {
  return {
    key: "ArrowRight",
    code: "ArrowRight",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    ...overrides,
  };
}

function nudgeContext() {
  const engine = {
    getSelected: () => ({ id: "a" }),
    getSelectedNodes: () => [{ id: "a" }],
    moveNodesBy: vi.fn(),
  };
  return { engine, toolRef: { current: "select" }, nudgedRef: { current: false } };
}

describe("modified horizontal arrows do not nudge", () => {
  it.each([
    ["ArrowRight", { metaKey: true }],
    ["ArrowRight", { ctrlKey: true }],
    ["ArrowLeft", { metaKey: true }],
    ["ArrowLeft", { ctrlKey: true }],
  ])("leaves %s (%o) to the chord stages instead of moving the selection", (key, modifiers) => {
    const context = nudgeContext();
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(handleDrawingShortcut(event, context)).toBe(false);
    expect(context.engine.moveNodesBy).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("still nudges on plain and Shift arrows", () => {
    const plain = nudgeContext();
    expect(handleDrawingShortcut(keyEvent(), plain)).toBe(true);
    expect(plain.engine.moveNodesBy).toHaveBeenCalledWith(["a"], 1, 0, { commit: false });

    const fast = nudgeContext();
    expect(handleDrawingShortcut(keyEvent({ shiftKey: true }), fast)).toBe(true);
    expect(fast.engine.moveNodesBy).toHaveBeenCalledWith(["a"], 10, 0, { commit: false });
  });
});
