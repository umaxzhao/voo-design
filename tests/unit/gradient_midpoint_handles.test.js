import { describe, expect, it } from "vitest";
import { drawGradientOverlay } from "../../src/canvas/editor/chrome_selection.js";
import {
  dragGradientLine,
  gradientControlGrab,
  gradientLineGeometry,
} from "../../src/canvas/editor/editor_pointer_gradient.js";
import { parseGradient } from "../../src/canvas/color_picker/gradient_fill.js";

const node = {
  id: "gradient-rect",
  kind: "rect",
  x: 100,
  y: 100,
  width: 200,
  height: 100,
  rotation: 0,
  fill: "linear-gradient(135deg, #ff0000 0%, #0000ff 100%)",
};

const midpoint = () => {
  const { line } = gradientLineGeometry(node, parseGradient(node.fill));
  return { x: (line.startX + line.endX) / 2, y: (line.startY + line.endY) / 2 };
};

function recordingContext() {
  const paths = [];
  let current = null;
  return {
    paths,
    save() {},
    restore() {},
    beginPath() {
      current = [];
      paths.push(current);
    },
    moveTo(x, y) {
      current?.push(["M", x, y]);
    },
    lineTo(x, y) {
      current?.push(["L", x, y]);
    },
    closePath() {
      current?.push(["Z"]);
    },
    arc() {},
    fill() {},
    stroke() {},
    setLineDash() {},
  };
}

describe("gradient midpoint handle", () => {
  it("is painted by default, without opening the fill panel first", () => {
    const ctx = recordingContext();
    drawGradientOverlay(ctx, node, { zoom: 1, panX: 0, panY: 0 });
    const mid = midpoint();
    // The midpoint is a closed diamond: four edges around the line centre.
    const diamond = ctx.paths.find(
      (path) =>
        path.filter(([kind]) => kind === "L").length === 3 &&
        path.some(([kind]) => kind === "Z"),
    );
    expect(diamond).toBeDefined();
    const points = diamond.filter(([kind]) => kind !== "Z").map(([, x, y]) => ({ x, y }));
    const centre = points.reduce(
      (sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }),
      { x: 0, y: 0 },
    );
    expect(centre.x).toBeCloseTo(mid.x, 5);
    expect(centre.y).toBeCloseTo(mid.y, 5);
  });

  it("grabs at the midpoint and dragging it translates the gradient", () => {
    const mid = midpoint();
    const grab = gradientControlGrab(node, mid, 10);
    expect(grab?.kind).toBe("gradientLine");
    expect(grab?.midpoint).toBe(true);
    const before = grab.geometry;
    const next = dragGradientLine(grab, { x: mid.x + 30, y: mid.y + 20 });
    const after = parseGradient(next).geometry;
    expect(after.startX).toBeGreaterThan(before.startX);
    expect(after.startY).toBeGreaterThan(before.startY);
    expect(after.endX - after.startX).toBeCloseTo(before.endX - before.startX, 1);
  });
});
