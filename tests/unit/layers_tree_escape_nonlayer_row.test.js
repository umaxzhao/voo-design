// Escape with a multi-selection collapses back to the focused *layer* row.
// A canvas parent row and the canvas-background row have no layer id, so the
// tree used to pass that missing id straight through as
// onSelectExactly([undefined]) — the engine then selected a phantom id
// instead of unwinding. The tree must leave those rows unhandled, and the
// editor shortcut stage must not stand down for them either, so its own
// Escape unwind still runs.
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
  { key: "layer-1-a", domId: "layer-row-a", type: "layer", canvasId: "1", layerId: "a", index: 0, depth: 1, isActiveCanvas: true },
  { key: "layer-1-b", domId: "layer-row-b", type: "layer", canvasId: "1", layerId: "b", index: 1, depth: 1, isActiveCanvas: true },
  { key: "layer-1-c", domId: "layer-row-c", type: "layer", canvasId: "1", layerId: "c", index: 2, depth: 1, isActiveCanvas: true },
  { key: "canvas-background", domId: "layer-row-canvas-background", type: "background", canvasId: null, depth: 0, isActiveCanvas: true },
];

describe("layers tree Escape on a non-layer row", () => {
  it.each([["canvas-1"], ["canvas-background"]])(
    "leaves Escape unhandled on %s instead of selecting an undefined id",
    (focusedKey) => {
      const callbacks = { onSelectExactly: vi.fn() };
      expect(
        handleTreeNavigationKeyDown({
          key: "Escape",
          items,
          currentFocusedKey: focusedKey,
          activeCanvasId: "1",
          selectionCount: 3,
          selectedLayerIds: ["a", "b", "c"],
          callbacks,
        }),
      ).toEqual({ handled: false, nextFocusedKey: focusedKey });
      expect(callbacks.onSelectExactly).not.toHaveBeenCalled();
    },
  );

  it("still collapses a multi-selection onto the focused layer row", () => {
    const callbacks = { onSelectExactly: vi.fn() };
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
  });
});

/** The layers list element carrying its aria-activedescendant row id. */
function layersList(descendant) {
  const node = {
    tagName: "DIV",
    isContentEditable: false,
    getAttribute: (name) => (name === "aria-activedescendant" ? descendant : null),
    closest(selector) {
      const parts = selector.split(",").map((part) => part.trim());
      return parts.includes("[data-layers-list]") ? node : null;
    },
  };
  return node;
}

function escapeEvent(descendant) {
  const target = layersList(descendant);
  target.ownerDocument = { querySelectorAll: () => [] };
  return {
    key: "Escape",
    code: "Escape",
    target,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
  };
}

function context() {
  return {
    engine: {
      getTool: () => "select",
      getSelected: () => null,
      getSelectedIds: () => ["a", "b", "c"],
    },
    toolRef: { current: "select" },
    modalOpen: false,
    currentCanvasType: "2d",
    onTool: vi.fn(),
  };
}

describe("editor Escape ownership follows the active tree row", () => {
  it.each([["canvas-row-1"], ["layer-row-canvas-background"]])(
    "keeps Escape with the editor stage when the active row is %s",
    (descendant) => {
      expect(shortcutTargetContext(escapeEvent(descendant), context())).not.toBeNull();
    },
  );

  it("leaves Escape to the tree when the active row is a layer", () => {
    const event = escapeEvent("layer-row-c");
    expect(shortcutTargetContext(event, context())).toBeNull();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
