import { describe, expect, it, vi } from "vitest";
import { createEngineBrushController } from "../../src/canvas/editor/editor_engine_brush.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";
import {
  isImageFillTargetShape,
  pasteImageIntoSelectedShapes,
} from "../../src/canvas/components/use_editor_dnd.js";

describe("default shape fill-only style & paste image into selected shape", () => {
  it("initializes shape stroke width to 0 (solid fill only, no default stroke)", () => {
    const brush = createEngineBrushController({
      getDoc: () => ({ width: 800, height: 600, nodes: [] }),
      setDoc: () => {},
      getSelectedId: () => null,
      selectMany: () => {},
      requestRender: () => {},
      notify: () => {},
    });
    expect(brush.getStrokeWidth()).toBe(0);
  });

  it("identifies fillable shape targets (rect, ellipse, closed polygon/star) and excludes open lines or images", () => {
    expect(isImageFillTargetShape({ id: "r1", kind: NODE_KIND.RECT })).toBe(true);
    expect(isImageFillTargetShape({ id: "e1", kind: NODE_KIND.ELLIPSE })).toBe(true);
    expect(isImageFillTargetShape({ id: "p1", kind: NODE_KIND.PATH, closed: true })).toBe(true);
    expect(isImageFillTargetShape({ id: "l1", kind: NODE_KIND.PATH, closed: false })).toBe(false);
    expect(isImageFillTargetShape({ id: "i1", kind: NODE_KIND.IMAGE })).toBe(false);
    expect(isImageFillTargetShape({ id: "r2", kind: NODE_KIND.RECT, locked: true })).toBe(false);
  });

  it("pastes a raster image URL directly as an image fill onto the selected rectangle", async () => {
    const rect = {
      id: "rect-1",
      kind: NODE_KIND.RECT,
      x: 100,
      y: 100,
      width: 300,
      height: 200,
      fill: "#999999",
      strokeWidth: 0,
    };
    const updateNodes = vi.fn();
    const requestRender = vi.fn();
    const engine = {
      getDocument: () => ({ nodes: [rect] }),
      getSelectedIds: () => ["rect-1"],
      updateNodes,
      requestRender,
    };

    const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const handled = await pasteImageIntoSelectedShapes(engine, {
      kind: "url",
      data: dataUrl,
    });

    expect(handled).toBe(true);
    expect(updateNodes).toHaveBeenCalledTimes(1);
    const [updates, options] = updateNodes.mock.calls[0];
    expect(options).toEqual({ commit: true, name: "Paste image fill" });
    expect(updates[0].id).toBe("rect-1");
    expect(updates[0].fill).toBe(dataUrl);
    expect(updates[0].imageScaleMode).toBe("fill");
    expect(updates[0].fills[0].fill).toBe(dataUrl);
    expect(requestRender).toHaveBeenCalled();
  });

  it("returns false when no fillable shape is selected so normal image insert runs", async () => {
    const engine = {
      getDocument: () => ({ nodes: [] }),
      getSelectedIds: () => [],
      updateNodes: vi.fn(),
    };
    const handled = await pasteImageIntoSelectedShapes(engine, {
      kind: "url",
      data: "data:image/png;base64,iVBORw0KGgo=",
    });
    expect(handled).toBe(false);
    expect(engine.updateNodes).not.toHaveBeenCalled();
  });
});
