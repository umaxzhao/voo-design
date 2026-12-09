import { describe, expect, it } from "vitest";
import { drawSelection } from "../../src/canvas/editor/chrome_selection.js";

function mockCtx() {
  const fills = [];
  const strokes = [];
  return {
    fills,
    strokes,
    canvas: { width: 800, height: 600 },
    getTransform: () => ({ a: 1 }),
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
    expect(ctx.fills).toHaveLength(8);
  });

  it("keeps handles on long thin objects", () => {
    const ctx = mockCtx();
    drawSelection(ctx, rect(200, 12), viewport, true);
    expect(ctx.fills).toHaveLength(8);
  });

  it("measures the span on screen, so zoom also hides handles", () => {
    const ctx = mockCtx();
    drawSelection(ctx, rect(60, 60), { zoom: 0.5, panX: 0, panY: 0 }, true);
    expect(ctx.fills).toHaveLength(0);
  });
});
