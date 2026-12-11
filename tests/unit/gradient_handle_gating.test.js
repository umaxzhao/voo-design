import { describe, expect, it } from "vitest";
import { draw } from "../../src/canvas/editor/chrome_draw.js";
import { drawSelection } from "../../src/canvas/editor/chrome_selection.js";

// Gradient controls are an editing surface: they belong to the fill editor,
// not to hover or plain selection chrome.

function mockCtx() {
  const arcs = [];
  return {
    arcs,
    canvas: { width: 800, height: 600 },
    setTransform() {},
    save() {},
    restore() {},
    clearRect() {},
    translate() {},
    scale() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    arc(x, y, radius) {
      arcs.push({ x, y, radius });
    },
    fillRect() {},
    strokeRect() {},
    roundRect() {},
    measureText: () => ({ width: 10 }),
    fillText() {},
    createPattern: () => null,
  };
}

const GRADIENT = "linear-gradient(135deg, #ff0000 0%, #0000ff 100%)";

const gradientNode = (overrides = {}) => ({
  id: "gradient",
  kind: "rect",
  x: 100,
  y: 100,
  width: 200,
  height: 100,
  fill: GRADIENT,
  ...overrides,
});

const solidNode = (overrides = {}) => ({
  id: "solid",
  kind: "rect",
  x: 400,
  y: 100,
  width: 120,
  height: 80,
  fill: "#3366ff",
  ...overrides,
});

const viewport = { zoom: 1, panX: 0, panY: 0 };

function drawStage({ selected, hovered = null, gradientEditorActive = false }) {
  const ctx = mockCtx();
  draw(ctx, {
    doc: {
      width: 800,
      height: 600,
      backgroundColor: "#ffffff",
      nodes: [selected, ...(hovered ? [hovered] : [])],
    },
    viewport,
    dpr: 1,
    stageWidth: 800,
    stageHeight: 600,
    selectionRect: {
      x: selected.x,
      y: selected.y,
      width: selected.width,
      height: selected.height,
    },
    selectionNode: selected,
    hoveredNode: hovered,
    gradientEditorActive,
  });
  return ctx.arcs;
}

describe("gradient handle gating", () => {
  it("does not paint gradient handles on hover", () => {
    expect(drawStage({ selected: solidNode(), hovered: gradientNode() })).toHaveLength(0);
  });

  it("does not paint gradient handles for a plain selection", () => {
    expect(drawStage({ selected: gradientNode() })).toHaveLength(0);
  });

  it("paints gradient handles while the fill editor is open", () => {
    expect(
      drawStage({ selected: gradientNode(), gradientEditorActive: true }).length,
    ).toBeGreaterThan(0);
  });

  it("hides gradient handles again when the fill editor closes", () => {
    expect(
      drawStage({ selected: gradientNode(), gradientEditorActive: false }),
    ).toHaveLength(0);
  });

  it("keeps the handles on screen while a control is being dragged", () => {
    const ctx = mockCtx();
    drawSelection(ctx, { x: 100, y: 100, width: 200, height: 100 }, viewport, true, gradientNode(), false, null, true);
    expect(ctx.arcs.length).toBeGreaterThan(0);
  });

  it("keeps no handles after the drag ends with the editor closed", () => {
    const ctx = mockCtx();
    drawSelection(ctx, { x: 100, y: 100, width: 200, height: 100 }, viewport, true, gradientNode(), false, null, false);
    expect(ctx.arcs).toHaveLength(0);
  });

  it("never paints gradient handles on a non-gradient fill", () => {
    const ctx = mockCtx();
    drawSelection(ctx, { x: 400, y: 100, width: 120, height: 80 }, viewport, true, solidNode(), false, null, false, null, false, true);
    expect(ctx.arcs).toHaveLength(0);
  });
});
