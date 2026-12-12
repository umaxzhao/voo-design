// ⌘/Ctrl+↑↓ already stand down in the tree so the editor stage owns the
// reorder; ⌘/Ctrl+←→ were not guarded at all. The editor stage releases
// modified arrows (its tree guard only claims unmodified ones) and then
// nudges the artwork, while the tree collapsed groups and jumped to parents
// for the same keydown — one chord, two effects. Horizontal arrows now
// follow the same modifier split as vertical ones.
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";
import { shortcutTargetContext } from "../../src/canvas/editor-shortcut-target.js";

const _origHTMLElement = globalThis.HTMLElement;
beforeAll(() => {
  if (!globalThis.HTMLElement) globalThis.HTMLElement = class HTMLElement {};
});
afterAll(() => {
  if (_origHTMLElement === undefined) delete globalThis.HTMLElement;
  else globalThis.HTMLElement = _origHTMLElement;
});

const items = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  { key: "layer-1-g", domId: "layer-row-g", type: "layer", canvasId: "1", layerId: "g", index: 0, depth: 1, isActiveCanvas: true, isGroup: true, isExpanded: true },
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 1, depth: 2, isActiveCanvas: true, parentId: "g" },
  { key: "layer-1-b", domId: "layer-row-b", type: "layer", canvasId: "1", layerId: "b", index: 2, depth: 1, isActiveCanvas: true },
];

function callbacks() {
  return {
    onSelectCanvas: vi.fn(),
    onSelectLayer: vi.fn(),
    onToggleCanvasCollapse: vi.fn(),
    onToggleGroupCollapse: vi.fn(),
  };
}

describe("layers tree modified horizontal arrows", () => {
  it.each([
    ["ArrowRight", "canvas-1", { metaKey: true }],
    ["ArrowRight", "layer-1-g", { ctrlKey: true }],
    ["ArrowLeft", "layer-1-a", { metaKey: true }],
    ["ArrowLeft", "layer-1-g", { ctrlKey: true, altKey: true }],
  ])("leaves %s with %o on %s to the shortcut stage", (key, focusedKey, modifiers) => {
    const cb = callbacks();
    expect(
      handleTreeNavigationKeyDown({
        key,
        items,
        currentFocusedKey: focusedKey,
        activeCanvasId: "1",
        callbacks: cb,
        ...modifiers,
      }),
    ).toEqual({ handled: false, nextFocusedKey: focusedKey });
    for (const fn of Object.values(cb)) expect(fn).not.toHaveBeenCalled();
  });

  it("keeps plain horizontal arrows driving the tree", () => {
    const cb = callbacks();
    expect(
      handleTreeNavigationKeyDown({
        key: "ArrowRight",
        items,
        currentFocusedKey: "canvas-1",
        activeCanvasId: "1",
        callbacks: cb,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-g" });
    expect(cb.onSelectLayer).toHaveBeenCalledWith(0);

    const cbLeft = callbacks();
    expect(
      handleTreeNavigationKeyDown({
        key: "ArrowLeft",
        items,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks: cbLeft,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-g" });
    expect(cbLeft.onSelectLayer).toHaveBeenCalledWith(0);
  });
});

/** A target whose closest() answers for the given selector tokens. */
function fakeTarget(...tokens) {
  const node = {
    tagName: "DIV",
    isContentEditable: false,
    closest(selector) {
      const parts = selector.split(",").map((part) => part.trim());
      return parts.some((part) => tokens.includes(part)) ? node : null;
    },
  };
  return node;
}

describe("editor stage owns modified horizontal arrows in the tree", () => {
  it.each([
    ["ArrowLeft", { metaKey: true }],
    ["ArrowRight", { ctrlKey: true }],
  ])("does not stand down for %s with %o inside the layers list", (key, modifiers) => {
    const event = {
      key,
      code: key,
      target: fakeTarget("[data-layers-list]"),
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      preventDefault: vi.fn(),
      ...modifiers,
    };
    const context = {
      engine: { getTool: () => "select", getSelected: () => null },
      toolRef: { current: "select" },
      modalOpen: false,
      currentCanvasType: "2d",
      onTool: vi.fn(),
    };
    expect(shortcutTargetContext(event, context)).not.toBeNull();
  });
});
