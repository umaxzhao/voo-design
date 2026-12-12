import { afterEach, describe, expect, it } from "vitest";
import {
  belowPixelDuringMotion,
  documentsToScene,
} from "../../src/canvas/editor/skia_scene_adapter.js";
import {
  createDocument,
  createGroupNode,
  createRectNode,
} from "../../src/canvas/editor/scene_model.js";
import {
  isCameraMoving,
  markCameraMotion,
  resetCameraMotion,
  subscribeCameraSettled,
} from "../../src/canvas/editor/camera_motion.js";

afterEach(() => resetCameraMotion());

function scene(nodes, options = {}) {
  const doc = {
    ...createDocument(800, 600, "#171717", { canvasId: "lod" }),
    isCanvasRoot: true,
    nodes,
  };
  return documentsToScene([doc], { resolveImageUrl: () => null, ...options });
}

const leaves = (elements) =>
  elements.filter((element) => !["frame"].includes(element.kind));

describe("sub-pixel level of detail during camera motion", () => {
  const big = createRectNode({ x: 0, y: 0, width: 200, height: 120, fill: "#ff0000" });
  const small = createRectNode({ x: 300, y: 0, width: 8, height: 8, fill: "#00ff00" });
  const medium = createRectNode({ x: 0, y: 200, width: 12, height: 8, fill: "#ffffff" });

  it("keeps every layer when the camera is settled", () => {
    const elements = scene([big, small, medium], { zoom: 0.05 });
    expect(leaves(elements)).toHaveLength(3);
  });

  it("drops layers under one device pixel only while the camera moves", () => {
    const moving = scene([big, small, medium], { zoom: 0.05, cameraMoving: true });
    // At 5% zoom the 8px and 12x8 layers are 0.4px and 0.6x0.4px; the
    // 200x120 one is not sub-pixel.
    expect(leaves(moving)).toHaveLength(1);
    // The exact scene comes back as soon as the gesture ends.
    expect(leaves(scene([big, small, medium], { zoom: 0.05 }))).toHaveLength(3);
  });

  it("keeps layers that already cover a device pixel while moving", () => {
    const elements = scene([big, small], { zoom: 0.2, cameraMoving: true });
    expect(leaves(elements)).toHaveLength(2);
  });

  it("never drops containers, frames or mask bases", () => {
    const group = createGroupNode({ x: 0, y: 0, width: 4, height: 4, name: "tiny group" });
    const maskBase = { ...createRectNode({ x: 10, y: 10, width: 4, height: 4, fill: "#ffffff" }), maskId: "mask-1" };
    const clipBase = { ...createRectNode({ x: 10, y: 10, width: 4, height: 4, fill: "#ffffff" }), clipTo: "frame-1" };
    expect(belowPixelDuringMotion(group, 0.05, true)).toBe(false);
    expect(belowPixelDuringMotion(maskBase, 0.05, true)).toBe(false);
    expect(belowPixelDuringMotion(clipBase, 0.05, true)).toBe(false);
    expect(belowPixelDuringMotion(small, 0.05, true)).toBe(true);
    expect(belowPixelDuringMotion({ ...small, isFrame: true }, 0.05, true)).toBe(false);
  });
});

describe("camera motion tracking", () => {
  it("reports motion until the stream has been quiet for the settle delay", async () => {
    const settled = [];
    const unsubscribe = subscribeCameraSettled(() => settled.push(true));
    expect(isCameraMoving()).toBe(false);
    markCameraMotion();
    expect(isCameraMoving()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(isCameraMoving()).toBe(false);
    expect(settled).toHaveLength(1);
    unsubscribe();
  });

  it("extends the motion window while camera writes keep arriving", async () => {
    markCameraMotion();
    await new Promise((resolve) => setTimeout(resolve, 150));
    markCameraMotion();
    await new Promise((resolve) => setTimeout(resolve, 150));
    // 300ms after the first write, but only 150ms after the last one.
    expect(isCameraMoving()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(isCameraMoving()).toBe(false);
  });
});
