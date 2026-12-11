// The canvas background row is a keyboard target like any other tree row:
// after Home/End or Space selects it, aria-activedescendant must point at it
// and the next arrow must move relative to it. The row has one DOM id for the
// whole panel, so the key the panel focuses it by must be the key the tree
// builds for it.
import { describe, expect, it, vi } from "vitest";
import {
  BACKGROUND_TREE_KEY,
  buildVisibleTreeItems,
} from "../../src/canvas/components/editor_canvas_tree_items.js";
import {
  computeActiveDescendantId,
  handleTreeNavigationKeyDown,
} from "../../src/canvas/components/editor_canvas_tree_nav.js";

const page = { id: "1", title: "Canvas 1", type: "design", nodes: [] };
const items = buildVisibleTreeItems({
  canvasPages: [page],
  activeCanvasId: "1",
  activeRows: [
    { node: { id: "a", kind: "rect" }, index: 0, depth: 0 },
    { node: { id: "b", kind: "rect" }, index: 1, depth: 0 },
  ],
  showBackgroundRow: true,
});

describe("layers background row focus", () => {
  it("builds the background row under the key the panel focuses", () => {
    const background = items.at(-1);
    expect(background.type).toBe("background");
    expect(background.key).toBe(BACKGROUND_TREE_KEY);
  });

  it("keeps aria-activedescendant on the background row after selecting it", () => {
    expect(computeActiveDescendantId(items, BACKGROUND_TREE_KEY)).toBe(
      "layer-row-canvas-background",
    );
  });

  it("moves up from the background row to the row above it", () => {
    const callbacks = { onSelectLayer: vi.fn() };
    expect(
      handleTreeNavigationKeyDown({
        key: "ArrowUp",
        items,
        currentFocusedKey: BACKGROUND_TREE_KEY,
        activeCanvasId: "1",
        callbacks,
      }),
    ).toEqual({ handled: true, nextFocusedKey: "layer-1-b" });
    expect(callbacks.onSelectLayer).toHaveBeenCalledWith(1);
  });
});
