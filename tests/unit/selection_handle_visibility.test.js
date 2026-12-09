import { describe, expect, it } from "vitest";
import { drawSelection } from "../../src/canvas/editor/chrome_selection.js";

function mockCtx({ dpr = 1 } = {}) {
  const fills = [];
  const strokes = [];
  return {
    fills,
    strokes,
    canvas: { width: 800 * dpr, height: 600 * dpr },
    getTransform: () => ({ a: dpr }),
    save() {},
    restore() {},
    strokeRect(...rect) { strokes.push({ rect, width: this.lineWidth }); },
    fillRect(...rect) { fills.push(rect); },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    arc() {},
    fill() {},
    roundRect() {},
    measureText: () => ({ width: 10 }),
    fillText() {},
  };
}

const rect = (width, height) => ({ x: 10, y: 20, width, height });
const viewport = { zoom: 1, panX: 0, panY: 0 };

describe("selection handles on small objects", () => {
  it("hides the resize handles below a 36px on-screen span", () => {
    const ctx = mockCtx();
    drawSelection(ctx, rect(24, 24), viewport, true);
    expect(ctx.fills).toHaveLength(0);
  });

  it("keeps the handles at exactly 36px", () => {
    const ctx = mockCtx();
    drawSelection(ctx, rect(36, 36), viewport, true);
    expect(ctx.fills).toHaveLength(4);
  });

  it("keeps handles on long thin objects", () => {
    const ctx = mockCtx();
    drawSelection(ctx, rect(200, 12), viewport, true);
    expect(ctx.fills).toHaveLength(4);
  });

  it("measures the span on screen, so zoom also hides handles", () => {
    const ctx = mockCtx();
    drawSelection(ctx, rect(60, 60), { zoom: 0.5, panX: 0, panY: 0 }, true);
    expect(ctx.fills).toHaveLength(0);
  });

  it("keeps the 36px boundary exact at fractional zoom", () => {
    const atBoundary = mockCtx();
    drawSelection(atBoundary, rect(36 / 0.75, 36 / 0.75), { zoom: 0.75, panX: 0, panY: 0 }, true);
    expect(atBoundary.fills).toHaveLength(4);
    const below = mockCtx();
    drawSelection(below, rect(35.9 / 0.75, 35.9 / 0.75), { zoom: 0.75, panX: 0, panY: 0 }, true);
    expect(below.fills).toHaveLength(0);
  });

  it("brings handles back on a tiny object when zoomed in enough", () => {
    const ctx = mockCtx();
    drawSelection(ctx, rect(10, 10), { zoom: 4, panX: 0, panY: 0 }, true);
    expect(ctx.fills).toHaveLength(4);
  });

  it("paints 6px handles with a 2px ring at every device pixel ratio", () => {
    const atDpr1 = mockCtx({ dpr: 1 });
    const atDpr2 = mockCtx({ dpr: 2 });
    drawSelection(atDpr1, rect(200, 120), viewport, true);
    drawSelection(atDpr2, rect(200, 120), viewport, true);
    expect(atDpr2.fills).toEqual(atDpr1.fills);
    expect(atDpr1.fills.every(([, , width, height]) => width === 6 && height === 6)).toBe(true);
    expect(atDpr1.strokes.filter((stroke) => stroke.width === 2)).toHaveLength(4);
    expect(atDpr2.strokes.filter((stroke) => stroke.width === 2)).toHaveLength(4);
  });
});
