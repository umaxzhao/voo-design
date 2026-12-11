import { describe, expect, it } from "vitest";
import { snapNodeBounds } from "../../src/canvas/editor/scene_snapping.js";

const doc = { width: 1000, height: 800, nodes: [] };
const rect = { x: 504, y: 404, width: 10, height: 10 };
const snap = (patch = {}) => snapNodeBounds({ doc, rect, ...patch });

describe("snapping at different zooms", () => {
  it("scales the acquire distance with zoom", () => {
    expect(snap({ zoom: 1, options: { enabled: true } }).x).toBe(500);
    expect(snap({ zoom: 0.25, options: { enabled: true } }).x).toBe(500);
    expect(snap({ zoom: 4, options: { enabled: true } }).x).toBe(504);
  });

  it("does nothing when snapping is disabled", () => {
    for (const zoom of [0.25, 1, 4]) {
      expect(snap({ zoom, options: { enabled: false } }).x).toBe(504);
    }
  });

  it("honours the grid toggle independently", () => {
    const gridRect = { ...rect, x: 33, y: 33 };
    const on = snapNodeBounds({ doc, rect: gridRect, zoom: 1, options: { enabled: true, snapToObjects: false, snapToGrid: true, grid: { size: 32 } } });
    const off = snapNodeBounds({ doc, rect: gridRect, zoom: 1, options: { enabled: true, snapToObjects: false, snapToGrid: false, grid: { size: 32 } } });
    expect(on.x).toBe(32);
    expect(off.x).toBe(33);
  });
});
