import { expect, it } from "vitest";
import { clippedArtworkBounds } from "../../src/canvas/editor/workspace-camera-clipped-bounds.js";

const frame = { kind: "group", isFrame: true, clipContent: true, id: "frame",
  x: -80, y: 20, width: 400, height: 300, visible: true };
const folder = { kind: "group", id: "folder", parentId: frame.id, opacity: .6 };
const path = { kind: "path", id: "path", parentId: folder.id,
  x: -1000, y: -50, width: 2000, height: 500 };
const scene = (...nodes) => ({ isCanvasRoot: true, backgroundColor: "#222", nodes });

it("bounds overflowing children, backdrop effects and transparent groups by the outer frame", () => {
  const mask = { kind: "rect", id: "mask", parentId: folder.id, x: 0, y: 35, width: 50, height: 50 };
  const doc = scene(folder, mask, { ...path, clipTo: mask.id, backgroundBlur: 8 }, frame);
  expect(clippedArtworkBounds(doc)).toEqual({ x: -80, y: 20, width: 400, height: 300 });
});

it("requires every node to resolve the same frame clip, including hidden branches", () => {
  const invalid = [
    [frame, path],
    [frame, folder, { ...path, id: folder.id }],
    [frame, { ...folder, parentId: path.id }, path],
    [frame, folder, { ...path, parentId: null, visible: false }],
    [{ ...frame, clipContent: false }, folder, path],
  ];
  for (const nodes of invalid) expect(clippedArtworkBounds(scene(...nodes))).toBeNull();
});

it("rejects unbounded pixel operations, halo-generating groups and unsupported frame paint", () => {
  for (const node of [{ ...path, kind: "adjustment" }, { ...path, blendMode: "dissolve" },
    { ...folder, layerBlur: 3 }]) {
    expect(clippedArtworkBounds(scene(frame, folder, { ...node, id: "extra" }))).toBeNull();
  }
  for (const change of [{ rotation: 45 }, { layerBlur: 5 }, { effects: { shadow: { enabled: true } } },
    { width: Infinity }, { width: 0 }, { clipTo: "other" }]) {
    expect(clippedArtworkBounds(scene({ ...frame, ...change }, folder, path))).toBeNull();
  }
  expect(clippedArtworkBounds({ ...scene(frame), isCanvasRoot: false })).toBeNull();
});

it("falls back when a mask bitmap stamped without a frame clip crosses the proven boundary", () => {
  const mask = { kind: "rect", id: "mask", parentId: folder.id, x: -90, y: 35, width: 50, height: 50 };
  expect(clippedArtworkBounds(scene(frame, folder, mask, { ...path, clipTo: mask.id }))).toBeNull();
});

it("includes the outer frame's own stroke even when its children are clipped inside", () => {
  const doc = scene({ ...frame, stroke: "#fff", strokeWidth: 8, strokeAlign: "outside" }, folder, path);
  const bounds = clippedArtworkBounds(doc);
  expect(bounds.x).toBeLessThanOrEqual(frame.x - 8);
  expect(bounds.x + bounds.width).toBeGreaterThanOrEqual(frame.x + frame.width + 8);
  expect(clippedArtworkBounds(doc)).toBe(bounds);
  expect(clippedArtworkBounds({ ...doc, nodes: [...doc.nodes, { ...path, id: "free", parentId: null }] })).toBeNull();
});
