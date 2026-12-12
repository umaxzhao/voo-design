import { describe, expect, it } from "vitest";
import { resolveModel3dInsertion } from "../../src/canvas/editor/model3d_insertion.js";
import { mixedLayerSegments } from "../../src/canvas/components/editor-mixed-layer-segments.js";
import { modelPreviewSize } from "../../src/canvas/editor/model3d-layer-runtime.js";

it("keeps the GLB projection proportional when limiting render dimensions", () => {
  for (const [width, height] of [[588, 468], [1200, 600], [200, 400], [64, 32]]) {
    const size = modelPreviewSize({ width, height });
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(512);
    expect(size.width / size.height).toBeCloseTo(width / height, 2);
  }
});

it("paints GLB frames in the engine pass on either side of component instances", () => {
  expect(mixedLayerSegments([
    { kind: "model3d", id: "back" },
    { kind: "canvasInstance", id: "component" },
    { kind: "rect", id: "paper" },
    { kind: "model3d", id: "glasses" },
    { kind: "model3d", id: "hidden", visible: false },
    { kind: "text", id: "title" },
  ])).toEqual([
    { kind: "2d", ids: ["back"] },
    { kind: "canvasInstance", id: "component" },
    { kind: "2d", ids: ["paper", "glasses", "title"] },
  ]);
});

describe("image-to-3D insertion target", () => {
  it("adds the model inside a Frame instead of replacing the Frame", () => {
    const frame = { id: "frame-1", kind: "group", isFrame: true, x: 100, y: 50, width: 400, height: 300 };
    expect(resolveModel3dInsertion(frame)).toEqual({
      parentId: "frame-1",
      replaceNodeId: null,
      box: { x: 210, y: 110, width: 180, height: 180 },
    });
  });

  it("treats sections and groups as containers", () => {
    for (const target of [
      { id: "s", kind: "group", containerType: "section", width: 200, height: 200, x: 0, y: 0 },
      { id: "g", kind: "group", width: 200, height: 200, x: 0, y: 0 },
    ]) {
      expect(resolveModel3dInsertion(target).parentId).toBe(target.id);
      expect(resolveModel3dInsertion(target).replaceNodeId).toBeNull();
    }
  });

  it("replaces a leaf in place and keeps its existing Frame", () => {
    expect(
      resolveModel3dInsertion({ id: "image-1", kind: "image", parentId: "frame-1" }),
    ).toEqual({ parentId: "frame-1", replaceNodeId: "image-1", box: null });
    expect(resolveModel3dInsertion({ id: "image-2", kind: "image" })).toEqual({
      parentId: undefined,
      replaceNodeId: "image-2",
      box: null,
    });
    expect(resolveModel3dInsertion(null)).toBeNull();
  });
});
