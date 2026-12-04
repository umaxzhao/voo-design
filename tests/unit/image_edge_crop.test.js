import { describe, expect, it, vi } from "vitest";
import {
  captureImageCropOrigin,
  computeImageEdgeCropPatch,
  imageEdgeHandleAtLocal,
} from "../../src/canvas/editor/image_edge_crop.js";
import { createPointerHitTester } from "../../src/canvas/editor/editor_pointer_hit_test.js";
import { createTransformPointerGestures } from "../../src/canvas/editor/editor_pointer_transform.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";

describe("Figma-style Cmd/Ctrl image edge crop", () => {
  const baseImage = {
    id: "img-1",
    kind: NODE_KIND.IMAGE,
    x: 100,
    y: 50,
    width: 200,
    height: 100,
    rotation: 0,
    shear: 0,
  };
  const bitmap = { naturalWidth: 800, naturalHeight: 400 }; // 4x source pixel density

  it("detects side edges in local space and ignores the interior", () => {
    expect(imageEdgeHandleAtLocal(baseImage, { x: 2, y: 50 }, 10)).toBe("w");
    expect(imageEdgeHandleAtLocal(baseImage, { x: 198, y: 50 }, 10)).toBe("e");
    expect(imageEdgeHandleAtLocal(baseImage, { x: 100, y: 3 }, 10)).toBe("n");
    expect(imageEdgeHandleAtLocal(baseImage, { x: 100, y: 97 }, 10)).toBe("s");
    expect(imageEdgeHandleAtLocal(baseImage, { x: 100, y: 50 }, 10)).toBeNull();
  });

  it("crops inward from the left edge while pinning the right edge and pixel density", () => {
    const origin = captureImageCropOrigin(baseImage, bitmap);
    const patch = computeImageEdgeCropPatch({
      origin,
      handle: "w",
      delta: { x: 50, y: 0 },
    });
    expect(patch.x).toBeCloseTo(150, 5);
    expect(patch.y).toBeCloseTo(50, 5);
    expect(patch.width).toBeCloseTo(150, 5);
    expect(patch.height).toBeCloseTo(100, 5);
    expect(patch.crop).toEqual({ x: 200, y: 0, width: 600, height: 400 });
  });

  it("crops inward from the bottom-right corner and clamps to minimum size", () => {
    const origin = captureImageCropOrigin(baseImage, bitmap);
    const patch = computeImageEdgeCropPatch({
      origin,
      handle: "se",
      delta: { x: -40, y: -25 },
    });
    expect(patch.x).toBeCloseTo(100, 5);
    expect(patch.y).toBeCloseTo(50, 5);
    expect(patch.width).toBeCloseTo(160, 5);
    expect(patch.height).toBeCloseTo(75, 5);
    expect(patch.crop).toEqual({ x: 0, y: 0, width: 640, height: 300 });
  });

  it("uncrops outward up to the full source boundary and clears crop when restored", () => {
    const cropped = {
      ...baseImage,
      x: 150,
      width: 150,
      crop: { x: 200, y: 0, width: 600, height: 400 },
    };
    const origin = captureImageCropOrigin(cropped, bitmap);
    // Drag left edge 80px further left than allowed (only 50px of hidden source exists)
    const patch = computeImageEdgeCropPatch({
      origin,
      handle: "w",
      delta: { x: -80, y: 0 },
    });
    expect(patch.x).toBeCloseTo(100, 5);
    expect(patch.width).toBeCloseTo(200, 5);
    expect(patch.crop).toBeUndefined();
  });

  it("supports symmetric Alt cropping from center", () => {
    const origin = captureImageCropOrigin(baseImage, bitmap);
    const patch = computeImageEdgeCropPatch({
      origin,
      handle: "e",
      delta: { x: -20, y: 0 },
      fromCentre: true,
    });
    expect(patch.x).toBeCloseTo(120, 5);
    expect(patch.width).toBeCloseTo(160, 5);
    expect(patch.crop).toEqual({ x: 80, y: 0, width: 640, height: 400 });
  });

  it("keeps stationary pixels pinned in world space when cropping a rotated image", () => {
    const rotated = { ...baseImage, rotation: 90 };
    const origin = captureImageCropOrigin(rotated, bitmap);
    // With 90° clockwise rotation, local +X points downward (+Y in world space).
    // Dragging the local right edge ("e") upward by -40px in world Y shrinks local width by 40px.
    const patch = computeImageEdgeCropPatch({
      origin,
      handle: "e",
      delta: { x: 0, y: -40 },
    });
    expect(patch.width).toBeCloseTo(160, 5);
    expect(patch.height).toBeCloseTo(100, 5);
    expect(patch.crop).toEqual({ x: 0, y: 0, width: 640, height: 400 });
    // World center shifts by -20px along local +X = -20px in world Y.
    expect(patch.x + patch.width / 2).toBeCloseTo(rotated.x + rotated.width / 2, 5);
    expect(patch.y + patch.height / 2).toBeCloseTo(rotated.y + rotated.height / 2 - 20, 5);
  });

  it("integrates with pointer hit testing and transform drag (Cmd crop vs normal resize)", () => {
    let current = { ...baseImage };
    const updates = [];
    const api = {
      getViewport: () => ({ zoom: 1, x: 0, y: 0 }),
      toDocPoint: (x, y) => ({ x, y }),
      getDocument: () => ({ nodes: [current] }),
      getEvaluatedDocument: () => ({ nodes: [current] }),
      getSelected: () => current,
      getSelectedNodes: () => [current],
      getTool: () => "select",
      getNodeBitmap: () => bitmap,
      setGuides: vi.fn(),
      updateNode: vi.fn((_id, patch) => {
        current = { ...current, ...patch };
        updates.push(patch);
      }),
    };
    const stage = { style: { cursor: "default" } };
    const hitTest = createPointerHitTester({
      api,
      stage,
      screenPoint: (e) => ({ x: e.clientX, y: e.clientY }),
    });

    // Right edge midpoint at (300, 100): ignored without Cmd, grabbed with Cmd.
    expect(hitTest.nodeHandleUnder(current, { clientX: 300, clientY: 100, metaKey: false })).toBeNull();
    expect(hitTest.nodeHandleUnder(current, { clientX: 300, clientY: 100, metaKey: true })).toBe("e");

    let gesture = null;
    const transform = createTransformPointerGestures({
      api,
      stage,
      screenPoint: (e) => ({ x: e.clientX, y: e.clientY }),
      nodeHandleUnder: hitTest.nodeHandleUnder,
      rotateHandleUnder: () => null,
      rectRadiusHandleUnder: () => null,
      gradientControlGrab: () => null,
      pointInContours: () => false,
      penEditPress: () => {},
      getGesture: () => gesture,
      setGesture: (next) => { gesture = next; },
    });

    transform.startSelectDrag({ clientX: 300, clientY: 100, metaKey: true });
    expect(gesture?.kind).toBe("resize");
    expect(gesture?.handle).toBe("e");

    // Drag inward with Cmd -> crops image
    transform.dragResize({ clientX: 250, clientY: 100, metaKey: true });
    expect(current.width).toBeCloseTo(150, 5);
    expect(current.crop).toEqual({ x: 0, y: 0, width: 600, height: 400 });

    // Release Cmd mid-drag -> switches cleanly back to normal resize with original crop restored
    transform.dragResize({ clientX: 250, clientY: 100, metaKey: false });
    expect(current.crop).toBeUndefined();
  });
});
