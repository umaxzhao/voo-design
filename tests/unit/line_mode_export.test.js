import { afterEach, describe, expect, it, vi } from "vitest";

import { traceBitmapToCenterlines } from "../../src/canvas/agent/image_centerline_trace.js";
import { createPenNode } from "../../src/canvas/editor/scene_model.js";
import { parseSvgPath } from "../../src/canvas/editor/editor_svg_parse.js";
import { exportSvgNodes } from "../../src/canvas/editor/editor-svg-resources.js";
import { parseSvgStringToNodes } from "../../src/canvas/editor/editor_svg_import.js";
import { drawPenNode } from "../../src/canvas/editor/render_pen_node.js";

class FakePath2D {
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  closePath() {}
  rect() {}
  addPath() {}
}

afterEach(() => vi.unstubAllGlobals());

/** A real line-mode result turned into the pen node the canvas inserts. */
function tracedPenNode() {
  const width = 60;
  const height = 40;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 16; y < 24; y += 1) {
    for (let x = 10; x < 50; x += 1) data.set([0, 0, 0, 255], (y * width + x) * 4);
  }
  const traced = traceBitmapToCenterlines({ data, width, height }, { detail: 8 });
  const path = traced.paths[0];
  return { node: createPenNode(parseSvgPath(path.d), "#112233", path.strokeWidth), path };
}

describe("line-mode export", () => {
  it("exports SVG with the stroke width and no fill", () => {
    const { node, path } = tracedPenNode();
    const svg = exportSvgNodes([node]);
    expect(path.d).toBe("M14.5,19.5L45.5,19.5");
    expect(path.strokeWidth).toBe(7.5);
    expect(svg).toContain('stroke="#112233"');
    expect(svg).toContain('stroke-width="7.5"');
    expect(svg).toContain('fill="transparent"');
    expect(svg).not.toContain('fill="#112233"');
  });

  it("renders the strokes in the raster (PNG) renderer", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const { node } = tracedPenNode();
    const calls = [];
    const ctx = {
      save() {},
      restore() {},
      translate() {},
      setLineDash(value) {
        calls.push(["dash", value]);
      },
      stroke(outline) {
        calls.push(["stroke", this.lineWidth, this.strokeStyle, outline]);
      },
      fill() {
        calls.push(["fill", this.fillStyle]);
      },
    };
    drawPenNode(ctx, node);
    expect(calls).toContainEqual(["dash", []]);
    expect(calls).toContainEqual(["stroke", 7.5, "#112233", expect.any(FakePath2D)]);
    expect(calls.some(([kind]) => kind === "fill")).toBe(false);
  });

  it("re-imports the exported SVG with the same geometry and width", () => {
    const { node } = tracedPenNode();
    const { nodes } = parseSvgStringToNodes(exportSvgNodes([node]));
    expect(nodes).toHaveLength(1);
    const [back] = nodes;
    expect(back.pen).toBe(true);
    expect(back.stroke).toBe("#112233");
    expect(back.strokeWidth).toBe(7.5);
    expect(back.fill).toBe("transparent");
    expect(back.points.map(({ x, y }) => ({ x, y }))).toEqual(
      node.points.map(({ x, y }) => ({ x, y })),
    );
    expect({ x: back.x, y: back.y, width: back.width, height: back.height }).toEqual({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    });
  });
});
