import { describe, expect, it } from "vitest";
import { pinchCameraAt, zoomCameraAt } from "../../src/canvas/components/image_editor_helpers.js";

const CAMERA = { panX: 37.5, panY: -12.25, zoom: 0.8 };

function screenOf(world, camera) {
  return { x: world.x * camera.zoom + camera.panX, y: world.y * camera.zoom + camera.panY };
}

function worldOf(screen, camera) {
  return { x: (screen.x - camera.panX) / camera.zoom, y: (screen.y - camera.panY) / camera.zoom };
}

describe("pinchCameraAt", () => {
  it("keeps the content under the previous midpoint on the new midpoint", () => {
    const previous = { x: 400, y: 300 };
    const delta = { x: 6, y: -11 };
    const point = { x: previous.x + delta.x, y: previous.y + delta.y };
    const world = worldOf(previous, CAMERA);
    const next = pinchCameraAt(CAMERA, { factor: 1.2, point, deltaX: delta.x, deltaY: delta.y });
    const screen = screenOf(world, next);
    expect(screen.x).toBeCloseTo(point.x, 10);
    expect(screen.y).toBeCloseTo(point.y, 10);
  });

  it("does not over-follow the fingers (regression: zoom at the new midpoint then pan)", () => {
    const previous = { x: 400, y: 300 };
    const delta = { x: 6, y: -11 };
    const point = { x: previous.x + delta.x, y: previous.y + delta.y };
    const world = worldOf(previous, CAMERA);
    const next = pinchCameraAt(CAMERA, { factor: 1.2, point, deltaX: delta.x, deltaY: delta.y });
    const screen = screenOf(world, next);
    // The old composition anchored at `point` and then added delta again.
    const legacy = zoomCameraAt(CAMERA, 1.2, point);
    const legacyScreen = screenOf(world, {
      ...legacy,
      panX: legacy.panX + delta.x,
      panY: legacy.panY + delta.y,
    });
    expect(Math.abs(legacyScreen.y - point.y)).toBeGreaterThan(1.5);
    expect(screen.y).toBeCloseTo(point.y, 10);
  });

  it("reduces to a pure pan when the pinch scale does not change", () => {
    const next = pinchCameraAt(CAMERA, { factor: 1, point: { x: 100, y: 50 }, deltaX: 5, deltaY: -9 });
    expect(next.zoom).toBeCloseTo(CAMERA.zoom, 12);
    expect(next.panX).toBeCloseTo(CAMERA.panX + 5, 12);
    expect(next.panY).toBeCloseTo(CAMERA.panY - 9, 12);
  });

  it("still anchors exactly when the zoom is clamped", () => {
    const camera = { panX: 10, panY: 20, zoom: 7 };
    const previous = { x: 200, y: 150 };
    const delta = { x: -4, y: 3 };
    const point = { x: previous.x + delta.x, y: previous.y + delta.y };
    const world = worldOf(previous, camera);
    const next = pinchCameraAt(camera, { factor: 4, point, deltaX: delta.x, deltaY: delta.y });
    expect(next.zoom).toBeLessThanOrEqual(8);
    const screen = screenOf(world, next);
    expect(screen.x).toBeCloseTo(point.x, 10);
    expect(screen.y).toBeCloseTo(point.y, 10);
  });
});
