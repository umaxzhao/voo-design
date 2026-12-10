import { describe, expect, it } from "vitest";
import { parseSvgStringToNodes } from "../../src/canvas/editor/editor_svg_import.js";

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">';
const texts = (svg) =>
  parseSvgStringToNodes(svg).nodes.filter((node) => node.kind === "text");

describe("tspan runs", () => {
  it("offsets a tspan by dx and dy", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan dx="5" dy="7">A</tspan></text></svg>',
    );
    expect(nodes[0]).toMatchObject({ x: 15, y: 30 + 7 - 10 });
  });

  it("carries dx into the following tspan", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan dx="5">A</tspan><tspan>B</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(2);
    expect(nodes[0].x).toBe(15);
    expect(nodes[1].x).toBeGreaterThanOrEqual(nodes[0].x + nodes[0].width);
  });

  it("imports a nested tspan with its inherited and own style", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan fill="#ff0000">Outer<tspan style="font-size:20px">Inner</tspan></tspan></text></svg>',
    );
    const inner = nodes.find((node) => node.text === "Inner");
    expect(inner).toMatchObject({ fontSize: 20, fill: "#ff0000" });
    expect(nodes.find((node) => node.text === "Outer")).toMatchObject({ fontSize: 10 });
  });

  it("honors textLength with the default spacing adjustment", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan textLength="100">ABC</tspan></text></svg>',
    );
    expect(nodes[0].width).toBe(100);
    expect(nodes[0].letterSpacing).toBeGreaterThan(0);
  });
});
