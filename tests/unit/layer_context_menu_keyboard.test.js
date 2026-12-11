// The layer-row context menu must be reachable from the keyboard, not only
// from a pointer right-click: Shift+F10 and the ContextMenu key both open it.
import { describe, expect, it } from "vitest";
import { layerContextMenuForKey } from "../../src/canvas/components/use_editor_layer_interactions.js";

const row = { index: 2, object: { id: "layer-1", name: "Rect" }, rect: { left: 100, bottom: 220 } };

describe("layer context menu keyboard", () => {
  it("opens for Shift+F10", () => {
    const menu = layerContextMenuForKey({ key: "F10", shiftKey: true }, row);
    expect(menu).toMatchObject({ index: 2, object: row.object, x: 100, y: 220 });
  });

  it("opens for the ContextMenu key", () => {
    const menu = layerContextMenuForKey({ key: "ContextMenu", shiftKey: false }, row);
    expect(menu).toMatchObject({ index: 2, object: row.object, x: 100, y: 220 });
  });

  it("ignores plain F10 and empty rows", () => {
    expect(layerContextMenuForKey({ key: "F10", shiftKey: false }, row)).toBeNull();
    expect(layerContextMenuForKey({ key: "ContextMenu" }, { ...row, object: null, index: -1 })).toBeNull();
  });
});
