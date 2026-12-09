import { describe, expect, it } from "vitest";
import { drawSelectionTransformBox } from "../../src/canvas/editor/chrome_stage_overlays.js";

function recordingContext() {
  const arcs = [];
  const rects = [];
  const ctx = {
    arcs,
    rects,
    save: () => {}, restore: () => {}, translate: () => {}, scale: () => {},
    rotate: () => {}, setLineDash: () => {}, strokeRect: () => {}, beginPath: () => {},
    moveTo: () => {}, lineTo: () => {}, stroke: () => {}, fill: () => {},
    arc: (x, y, radius) => arcs.push({ x, y, radius }),
    fillRect: (x, y, width, height) => rects.push({ x, y, width, height }),
    strokeStyle: "", fillStyle: "", lineWidth: 1,
  };
  return ctx;
}

describe("selection transform chrome", () => {
  it("draws corner handles but no rotation grip above the box", () => {
    const ctx = recordingContext();
    drawSelectionTransformBox(
      ctx,
      { rect: { x: 100, y: 100, width: 200, height: 100 }, rotation: 0 },
      { panX: 0, panY: 0, zoom: 1 },
    );
    expect(ctx.arcs).toHaveLength(0);
    expect(ctx.rects).toHaveLength(4);
    expect(ctx.rects.every((rect) => rect.y >= 96)).toBe(true);
  });
});
