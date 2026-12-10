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

describe("tspan lengthAdjust and rotate", () => {
  it("stretches to textLength with lengthAdjust=spacingAndGlyphs", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan textLength="100" lengthAdjust="spacingAndGlyphs">ABC</tspan></text></svg>',
    );
    expect(nodes[0].width).toBe(100);
    expect(nodes[0].lengthAdjust).toBe("spacingAndGlyphs");
  });

  it("rotates a tspan run", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan rotate="30">A</tspan></text></svg>',
    );
    expect(nodes[0].rotation).toBeCloseTo(30, 5);
  });

  it("records the merged multi-line paragraph", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="20" font-size="10">` +
        '<tspan>Line</tspan><tspan dy="20">Next</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(1);
    expect(nodes[0].text).toBe("Line\nNext");
    expect(nodes[0].lineHeight).toBeCloseTo(2, 5);
  });
});

describe("multi-line paragraphs", () => {
  it("merges a wrapped tspan line into the previous paragraph", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="20" font-size="10">` +
        '<tspan>Line</tspan><tspan dy="20">Next</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(1);
    expect(nodes[0].text).toBe("Line\nNext");
    expect(nodes[0].height).toBeGreaterThan(20);
  });

  it("does not merge lines with different styles", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="20" font-size="10">` +
        '<tspan>Line</tspan><tspan dy="20" fill="#ff0000">Next</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(2);
  });

  it("records that a rotate list only applies its first angle", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan rotate="0 15 30">ABC</tspan></text></svg>',
    );
    expect(nodes[0].rotation).toBe(0);
  });
});

describe("paragraph line steps", () => {
  it("does not merge lines whose dy differs", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="20" font-size="10">` +
        '<tspan>One</tspan><tspan dy="20">Two</tspan><tspan dy="30">Three</tspan></text></svg>',
    );
    // One text node has one lineHeight, so a different step must not be merged.
    expect(nodes).toHaveLength(2);
    expect(nodes[0].text).toBe("One\nTwo");
    expect(nodes[1].text).toBe("Three");
  });

  it("keeps a uniform step merged", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="20" font-size="10">` +
        '<tspan>One</tspan><tspan dy="20">Two</tspan><tspan dy="20">Three</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(1);
    expect(nodes[0].lineHeight).toBeCloseTo(2, 5);
  });
});

describe("rotate lists", () => {
  it("rotates each character by its own angle", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan rotate="0 45">AB</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(2);
    expect(nodes[0].rotation).toBe(0);
    expect(nodes[1].rotation).toBeCloseTo(45, 5);
    expect(nodes[1].x).toBeGreaterThan(nodes[0].x);
  });

  it("keeps a single angle on the whole run", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="30" font-size="10">` +
        '<tspan rotate="30">AB</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(1);
    expect(nodes[0].rotation).toBeCloseTo(30, 5);
  });

  it("records that mixed-style lines stay separate nodes", () => {
    const nodes = texts(
      `${SVG_OPEN}<text x="10" y="20" font-size="10">` +
        '<tspan>Line</tspan><tspan dy="20" fill="#ff0000" font-size="20">Next</tspan></text></svg>',
    );
    expect(nodes).toHaveLength(2);
  });
});
