import { expect, it } from "vitest";
import { handleAtPoint, handlePoints, selectionHandlePoints } from "../../src/canvas/editor/scene_geometry_handles.js";
import { multiTransformTarget } from "../../src/canvas/editor/transform-cursor-hit.js";

const box = { x: 100, y: 80, width: 200, height: 120 };
const CORNERS = ["nw", "ne", "se", "sw"];

it("exposes only four corner handles for plain, rotated and warped object selections", () => {
  expect(handlePoints(box).map((point) => point.handle)).toEqual(CORNERS);
  for (const rotation of [0, 30, 90]) {
    expect(selectionHandlePoints({ ...box, rotation }).map((point) => point.handle)).toEqual(CORNERS);
  }
  expect(
    selectionHandlePoints({
      ...box,
      perspectiveQuad: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 120 }, { x: 0, y: 120 }],
    }).map((point) => point.handle),
  ).toEqual(CORNERS);
  for (const kind of ["rect", "ellipse", "text", "path", "group", "model3d", "video", "canvasInstance"]) {
    expect(
      selectionHandlePoints({ ...box, kind, isFrame: kind === "group" }).map((point) => point.handle),
    ).toEqual(CORNERS);
  }
});

it("does not capture edge midpoints as resize handles", () => {
  expect(handleAtPoint(box, { x: 200, y: 80 }, 6)).toBeNull();
  expect(handleAtPoint(box, { x: 300, y: 140 }, 6)).toBeNull();
  expect(handleAtPoint(box, { x: 200, y: 200 }, 6)).toBeNull();
  expect(handleAtPoint(box, { x: 100, y: 140 }, 6)).toBeNull();
  expect(handleAtPoint(box, { x: 100, y: 80 }, 6)).toBe("nw");
  expect(handleAtPoint(box, { x: 300, y: 200 }, 6)).toBe("se");
});

it("uses the same four corners for multi-selection transforms", () => {
  const nodes = [
    { id: "a", kind: "rect", x: 100, y: 100, width: 100, height: 100 },
    { id: "b", kind: "model3d", x: 250, y: 100, width: 100, height: 100 },
  ];
  const api = { getViewport: () => ({ zoom: 1 }), nodeAtPoint: () => null };
  expect(multiTransformTarget(api, nodes, { x: 100, y: 100 })).toMatchObject({ action: "resize", handle: "nw" });
  expect(multiTransformTarget(api, nodes, { x: 350, y: 200 })).toMatchObject({ action: "resize", handle: "se" });
  expect(multiTransformTarget(api, nodes, { x: 225, y: 100 })).toBeNull();
  expect(multiTransformTarget(api, nodes, { x: 350, y: 150 })).toBeNull();
});
