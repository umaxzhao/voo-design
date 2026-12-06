import { describe, expect, it } from "vitest";
import { drawPenOverlay } from "../../src/canvas/editor/render_pen_overlay.js";

function drawingContext() {
  const strokes = [];
  return {
    strokes,
    save() {},
    restore() {},
    getTransform: () => ({ a: 1 }),
    beginPath() {},
    moveTo() {},
    lineTo() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
    arc() {},
    fill() {},
    setLineDash() {},
    stroke() { strokes.push(this.strokeStyle); },
  };
}

describe("Pen overlay line color", () => {
  const points = [{ x: 0, y: 5, out: [6, 0] }, { x: 20, y: 15, in: [-6, 0] }];
  it("paints the existing segments and next segment purple even for a white document stroke", () => {
    const ctx = drawingContext();
    const draft = { anchors: points, current: { x: 40, y: 20 }, color: "#ffffff", strokeWidth: 2 };
    drawPenOverlay(ctx, draft);
    expect(ctx.strokes.slice(0, 2)).toEqual(["#c084fc", "#c084fc"]);
    expect(draft.color).toBe("#ffffff");
  });

  it("paints the curve purple while editing an existing node", () => {
    const ctx = drawingContext();
    const node = { pen: true, points, x: 0, y: 0, width: 20, height: 15, stroke: "#ffffff" };
    drawPenOverlay(ctx, null, { active: 0 }, node);
    expect(ctx.strokes[0]).toBe("#c084fc");
    expect(node.stroke).toBe("#ffffff");
  });
});
