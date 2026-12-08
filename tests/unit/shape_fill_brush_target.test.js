import { describe, expect, it } from "vitest";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";
import {
  isPixelPaintTarget,
  isShapeFillPaintTarget,
  resolvePaintTarget,
} from "../../src/canvas/editor/editor_paint_target.js";
import { shapeFillPatch } from "../../src/canvas/editor/editor_paint_layer.js";

describe("brush paints a shape's fill instead of a new layer", () => {
  it("targets a selected picture, then a shape, then an existing paint layer", () => {
    const picture = { id: "pic", kind: NODE_KIND.IMAGE };
    const rect = { id: "box", kind: NODE_KIND.RECT };
    const openPath = { id: "line", kind: NODE_KIND.PATH, closed: false };
    expect(resolvePaintTarget(picture, "paint-1")).toBe("pic");
    expect(resolvePaintTarget(rect, "paint-1")).toBe("box");
    expect(resolvePaintTarget(openPath, "paint-1")).toBe("paint-1");
    expect(resolvePaintTarget(null, null)).toBeNull();
  });

  it("accepts rectangles, ellipses, closed paths and frames, not sections or text", () => {
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.RECT })).toBe(true);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.ELLIPSE })).toBe(true);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.PATH, closed: true })).toBe(true);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.PATH, poly: true })).toBe(true);
    expect(isShapeFillPaintTarget({ kind: "group", isFrame: true })).toBe(true);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.PATH, closed: false })).toBe(false);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.TEXT })).toBe(false);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.RECT, isSection: true })).toBe(false);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.RECT, locked: true })).toBe(false);
    expect(isShapeFillPaintTarget({ kind: NODE_KIND.IMAGE })).toBe(false);
    expect(isPixelPaintTarget({ kind: NODE_KIND.IMAGE })).toBe(true);
    expect(isPixelPaintTarget({ kind: NODE_KIND.RECT })).toBe(true);
    expect(isPixelPaintTarget({ kind: NODE_KIND.TEXT })).toBe(false);
    expect(isPixelPaintTarget({ kind: NODE_KIND.RECT, locked: true })).toBe(false);
  });

  it("keeps the colour fill and stacks a picture fill above it", () => {
    const gradient = "linear-gradient(180deg, #000 0%, #fff 100%)";
    const patch = shapeFillPatch("paint-9", [{ fill: gradient, opacity: 1 }]);
    expect(patch.fills).toHaveLength(2);
    expect(patch.fill).toBe(gradient);
    expect(patch.fills[0].fill).toBe(gradient);
    expect(patch.fills[1]).toMatchObject({
      fill: "transparent",
      imageId: "paint-9",
      opacity: 1,
      imageScaleMode: "fill",
    });
    const again = shapeFillPatch("paint-10", patch.fills);
    expect(again.fills).toHaveLength(2);
    expect(again.fills[1].imageId).toBe("paint-10");
    expect(again.fill).toBe(gradient);
  });
});
