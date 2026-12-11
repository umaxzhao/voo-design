// Escape during a layer-row drag cancels the drag. The editor's shortcut
// listener is a capture listener on window, registered when the editor mounts,
// while the drag only registers its own window listener on pointerdown: the
// shortcut stage therefore runs first and unwinds the selection too, so
// cancelling a drag silently deselected the layer it was dragging.
//
// The Layers list marks itself while a drag is live and the shortcut stage
// stands down for Escape then. These tests drive the pure ownership helpers
// and the target classification directly.
import { describe, expect, it, vi } from "vitest";
import {
  LAYER_DRAG_ACTIVE_ATTR,
  layerDragOwnsEscape,
  setLayerDragActive,
} from "../../src/canvas/editor/layer_drag_keyboard.js";
import { shortcutTargetContext } from "../../src/canvas/editor-shortcut-target.js";

/** A DOM-ish target whose closest() answers only for the listed selectors. */
class FakeTarget {
  constructor(selectors = []) {
    this.selectors = selectors;
  }
  closest(selector) {
    const parts = String(selector).split(",").map((part) => part.trim());
    const matched = this.selectors.find((token) => parts.includes(token));
    return matched ? { matched } : null;
  }
}

function fakeList() {
  const attributes = new Map();
  return {
    attributes,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  };
}

function keyEvent({ key = "Escape", code = "Escape", target = new FakeTarget() } = {}) {
  return {
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    target: Object.assign(target, {
      ownerDocument: { querySelectorAll: () => [] },
    }),
  };
}

describe("layer drag Escape ownership", () => {
  it("marks and clears the layers list for the length of a drag", () => {
    const list = fakeList();
    expect(setLayerDragActive(list, true)).toBe(true);
    expect(list.attributes.get(LAYER_DRAG_ACTIVE_ATTR)).toBe("");
    expect(setLayerDragActive(list, false)).toBe(true);
    expect(list.attributes.has(LAYER_DRAG_ACTIVE_ATTR)).toBe(false);
  });

  it("ignores a missing list instead of throwing", () => {
    expect(setLayerDragActive(null, true)).toBe(false);
  });

  it("claims Escape inside a live drag only", () => {
    const inDrag = keyEvent({ target: new FakeTarget([`[${LAYER_DRAG_ACTIVE_ATTR}]`]) });
    expect(layerDragOwnsEscape(inDrag)).toBe(true);
    expect(layerDragOwnsEscape(keyEvent())).toBe(false);
    expect(
      layerDragOwnsEscape(keyEvent({ key: "Enter", code: "Enter", target: inDrag.target })),
    ).toBe(false);
    expect(layerDragOwnsEscape({ key: "Escape", target: null })).toBe(false);
  });

  it("keeps the shortcut stage out of Escape while a drag is live", () => {
    vi.stubGlobal("HTMLElement", FakeTarget);
    try {
      const context = {
        engine: { getTool: () => "select" },
        toolRef: { current: "select" },
        modalOpen: false,
      };
      const dragging = keyEvent({
        target: new FakeTarget([`[${LAYER_DRAG_ACTIVE_ATTR}]`]),
      });
      expect(shortcutTargetContext(dragging, context)).toBe(null);

      // Without the marker the same key still reaches the editor stage.
      expect(shortcutTargetContext(keyEvent(), context)).not.toBe(null);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
