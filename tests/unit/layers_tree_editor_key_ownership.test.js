// The Layers tree owns its action keys while it has focus: Delete/
// Backspace delete the focused row, Enter and F2 rename it, and Escape
// unwinds a multi-selection back to the focused row. The editor's shortcut
// listener is a capture listener on window, so it runs *before* the tree's
// React handler; without an ownership guard the canvas stages act on the
// same key first (⌘⌫ fills with the background colour, Enter enters a
// group, plain Delete deletes) and the tree then applies its own effect,
// so one keypress lands twice. Modified chords keep their editor meaning
// (⌘/Ctrl+⌫ fills, ⌘Enter ends a canvas edit) and the tree stands down for
// those, exactly like the ⌘/Ctrl+Arrow split the tree already implements.
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";
import { shortcutTargetContext } from "../../src/canvas/editor-shortcut-target.js";
import { handleTreeNavigationKeyDown } from "../../src/canvas/components/editor_canvas_tree_nav.js";

const _origHTMLElement = globalThis.HTMLElement;
beforeAll(() => {
  if (!globalThis.HTMLElement) globalThis.HTMLElement = class HTMLElement {};
});
afterAll(() => {
  if (_origHTMLElement === undefined) delete globalThis.HTMLElement;
  else globalThis.HTMLElement = _origHTMLElement;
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

const layersList = () => fakeTarget("[data-layers-list]");

function keyEvent(overrides = {}) {
  return {
    key: "Delete",
    code: "Delete",
    target: layersList(),
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    ...overrides,
  };
}

function context(selectedIds = ["a"]) {
  return {
    engine: {
      getTool: () => "select",
      getSelected: () => null,
      getSelectedIds: () => selectedIds,
    },
    toolRef: { current: "select" },
    modalOpen: false,
    currentCanvasType: "2d",
    onTool: vi.fn(),
  };
}

describe("layers tree action keys stay out of the editor stages", () => {
  it.each([
    ["Delete", {}],
    ["Backspace", {}],
    ["Enter", {}],
    ["F2", {}],
  ])("leaves plain %s inside the layers list to the tree", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).toBeNull();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("leaves Escape to the tree when it holds a multi-selection", () => {
    const event = keyEvent({ key: "Escape", code: "Escape" });
    expect(shortcutTargetContext(event, context(["a", "b", "c"]))).toBeNull();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("keeps Escape with the editor stage for a single selection", () => {
    const event = keyEvent({ key: "Escape", code: "Escape" });
    expect(shortcutTargetContext(event, context(["a"]))).not.toBeNull();
  });

  it.each([
    ["Delete", { metaKey: true }],
    ["Delete", { ctrlKey: true }],
    ["Delete", { altKey: true }],
    ["Backspace", { metaKey: true }],
    ["Enter", { metaKey: true }],
    ["Enter", { ctrlKey: true }],
  ])("keeps modified %s in the editor stage", (key, modifiers) => {
    const event = keyEvent({ key, code: key, ...modifiers });
    expect(shortcutTargetContext(event, context())).not.toBeNull();
  });
});

const treeItems = [
  { key: "canvas-1", domId: "canvas-row-1", type: "canvas", canvasId: "1", depth: 0, isExpanded: true, isActiveCanvas: true },
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 0, depth: 1, isActiveCanvas: true },
  { key: "layer-1-b", domId: "layer-row-b", type: "layer", canvasId: "1", layerId: "b", index: 1, depth: 1, isActiveCanvas: true },
];

describe("tree action keys stand down for modified chords", () => {
  it.each([
    ["Delete", { metaKey: true }],
    ["Delete", { ctrlKey: true }],
    ["Delete", { altKey: true }],
    ["Backspace", { metaKey: true }],
  ])("leaves modified %s (%o) unhandled so the editor fill owns it", (key, modifiers) => {
    const callbacks = { onDeleteSelected: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key,
        ...modifiers,
        items: treeItems,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-a" });
    expect(callbacks.onDeleteSelected).not.toHaveBeenCalled();
  });

  it.each([
    ["Enter", { metaKey: true }],
    ["Enter", { ctrlKey: true }],
  ])("leaves modified %s (%o) unhandled so the editor edit owns it", (key, modifiers) => {
    const callbacks = { onStartRename: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key,
        ...modifiers,
        items: treeItems,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: false, nextFocusedKey: "layer-1-a" });
    expect(callbacks.onStartRename).not.toHaveBeenCalled();
  });

  it("still deletes and renames on the plain keys", () => {
    const deleteCallbacks = { onDeleteSelected: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "Delete",
        items: treeItems,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks: deleteCallbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-a" });
    expect(deleteCallbacks.onDeleteSelected).toHaveBeenCalledTimes(1);

    const enterCallbacks = { onStartRename: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "Enter",
        items: treeItems,
        currentFocusedKey: "layer-1-a",
        activeCanvasId: "1",
        callbacks: enterCallbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-a" });
    expect(enterCallbacks.onStartRename).toHaveBeenCalledWith("a");
  });
});
