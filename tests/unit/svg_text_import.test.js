import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSvgStringToNodes } from "../../src/canvas/editor/editor_svg_import.js";
import { svgBytesToVooFile } from "../../src/canvas/store/svg_document_io.js";

const fixture = () =>
  svgBytesToVooFile(
    readFileSync(new URL("../fixtures/roundtrip/text-features.svg", import.meta.url)),
  ).document.nodes.filter((node) => node.kind === "text");

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">';

describe("SVG text features", () => {
  it("applies tspan inline styles", () => {
    const nodes = fixture();
    const styled = nodes.find((node) => node.text === "Styled");
    expect(styled).toMatchObject({ fontSize: 20, fill: "#ff0000" });
    // The unstyled sibling keeps the parent's values.
    expect(nodes.find((node) => node.text === "Plain")).toMatchObject({ fontSize: 10 });
  });

  it("advances inline tspans instead of stacking them", () => {
    const nodes = fixture();
    const styled = nodes.find((node) => node.text === "Styled");
    const plain = nodes.find((node) => node.text === "Plain");
    expect(plain.x).toBeGreaterThan(styled.x + styled.width - 1);
  });

  it("honors text-anchor on a tspan", () => {
    const mid = fixture().find((node) => node.text === "Mid");
    expect(mid.align).toBe("center");
  });

  it("maps vertical writing-mode from the attribute and the style", () => {
    const nodes = fixture();
    expect(nodes.find((node) => node.text === "V1").direction).toBe("vertical");
    expect(nodes.find((node) => node.text === "V2").direction).toBe("vertical");
  });

  it("keeps horizontal text horizontal", () => {
    const { nodes } = parseSvgStringToNodes(`${SVG_OPEN}<text x="10" y="20">Hi</text></svg>`);
    expect(nodes.find((node) => node.kind === "text").direction).toBe("horizontal");
  });

  it("imports underline from the attribute and the inline style", () => {
    const plain = parseSvgStringToNodes(
      `${SVG_OPEN}<text x="10" y="20" text-decoration="underline">Hi</text></svg>`,
    ).nodes.find((node) => node.kind === "text");
    expect(plain.underline).toBe(true);
    const styled = parseSvgStringToNodes(
      `${SVG_OPEN}<text x="10" y="20" style="text-decoration:underline">Hi</text></svg>`,
    ).nodes.find((node) => node.kind === "text");
    expect(styled.underline).toBe(true);
    const none = parseSvgStringToNodes(
      `${SVG_OPEN}<text x="10" y="20" text-decoration="none">Hi</text></svg>`,
    ).nodes.find((node) => node.kind === "text");
    expect(none.underline).toBe(false);
  });

  it("carries underline into tspan runs", () => {
    const { nodes } = parseSvgStringToNodes(
      `${SVG_OPEN}<text x="10" y="20" text-decoration="underline">he<tspan fill="#ff0000" x="30">llo</tspan></text></svg>`,
    );
    expect(nodes.find((node) => node.text === "llo").underline).toBe(true);
  });
});

describe("textPath", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${inner}</svg>`;
  it("places the text at the start of its path", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<defs><path id="p" d="M 50 20 C 60 20 70 30 80 40"/></defs>' +
        '<text font-size="10"><textPath href="#p">Hello</textPath></text>'),
    );
    const chars = nodes.filter((node) => node.kind === "text");
    expect(chars.map((node) => node.text).join("")).toBe("Hello");
    expect(chars[0].x).toBeCloseTo(50, 0);
    expect(chars[0].y).toBeCloseTo(10, 0);
  });

  it("does not crash when the referenced path is missing", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<text font-size="10"><textPath href="#missing">Hello</textPath></text>'),
    );
    expect(nodes.filter((node) => node.kind === "text")).toHaveLength(1);
  });
});

describe("textPath along the curve", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${inner}</svg>`;

  it("places each character along the path and honors startOffset", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<defs><path id="p" d="M 10 50 L 100 50"/></defs>' +
        '<text font-size="10"><textPath href="#p" startOffset="20">ABC</textPath></text>'),
    );
    const chars = nodes.filter((node) => node.kind === "text");
    expect(chars.map((node) => node.text)).toEqual(["A", "B", "C"]);
    expect(chars[0].x).toBeCloseTo(30, 0);
    expect(chars[0].y).toBeCloseTo(40, 0);
    expect(chars[1].x).toBeGreaterThan(chars[0].x);
    expect(chars[2].x).toBeGreaterThan(chars[1].x);
  });

  it("follows a curve instead of a straight line", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<defs><path id="p" d="M 20 80 Q 60 0 100 80"/></defs>' +
        '<text font-size="10"><textPath href="#p" startOffset="50%">HELLO</textPath></text>'),
    );
    const chars = nodes.filter((node) => node.kind === "text");
    expect(chars).toHaveLength(5);
    // 50% of the arc is the peak of the arch (y=40), so the run sits high there.
    expect(chars[0].y).toBeLessThan(45);
    expect(chars[0].y).toBeLessThan(chars[4].y + 1);
  });
});

describe("textPath side, method and spacing", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${inner}</svg>`;
  const run = (extra = "") => parseSvgStringToNodes(
    svg('<defs><path id="p" d="M 10 50 L 100 50"/></defs>' +
      `<text font-size="10"><textPath href="#p"${extra}>AB</textPath></text>`),
  ).nodes.filter((node) => node.kind === "text");

  it("places text on the right side of the path", () => {
    const chars = run(' side="right"');
    expect(chars[0].y).toBeGreaterThanOrEqual(50);
    const left = run();
    expect(left[0].y).toBeLessThan(50);
  });

  it("turns the glyphs around on the right side", () => {
    const right = run(' side="right"');
    expect(right[0].rotation).toBeCloseTo(180, 0);
    expect(run()[0].rotation ?? 0).toBeCloseTo(0, 5);
  });

  it("spreads the run over the path with method=stretch", () => {
    const chars = run(' method="stretch"');
    // The path is 90 long and holds "AB": 45 apart from its start.
    expect(chars[0].x).toBeCloseTo(10, 0);
    expect(chars[1].x).toBeCloseTo(55, 0);
  });

  it("stretches the glyph itself with method=stretch", () => {
    const chars = run(' method="stretch"');
    // Each character is widened to its share of the path via a perspective box.
    for (const char of chars) {
      expect(Array.isArray(char.perspectiveCorners)).toBe(true);
      const factor = char.perspectiveCorners[1].x;
      expect(factor).toBeGreaterThan(1);
    }
    expect(run()[0].perspectiveCorners).toBeFalsy();
  });

  it("records the current handling of spacing", () => {
    const base = run();
    expect(run(' spacing="auto"').map((node) => node.x)).toEqual(base.map((node) => node.x));
  });
});

describe("text-anchor with dominant-baseline", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${inner}</svg>`;
  const only = (extra = "") => parseSvgStringToNodes(
    svg(`<text x="50" y="50" font-size="10"${extra}>Hi</text>`),
  ).nodes.find((node) => node.kind === "text");

  it("centers on the anchor and the middle baseline", () => {
    const node = only(' text-anchor="middle" dominant-baseline="middle"');
    expect(node.align).toBe("center");
    expect(node.x).toBeCloseTo(50 - node.width / 2, 0);
    expect(node.y).toBeCloseTo(45, 0);
  });

  it("hangs from the given y", () => {
    expect(only(' dominant-baseline="hanging"').y).toBeCloseTo(50, 0);
  });

  it("keeps alphabetic as the default", () => {
    expect(only().y).toBeCloseTo(40.75, 0);
  });
});

describe("rare dominant-baseline values", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${inner}</svg>`;
  const only = (extra) => parseSvgStringToNodes(
    svg(`<text x="50" y="50" font-size="10"${extra}>Hi</text>`),
  ).nodes.find((node) => node.kind === "text");

  it("maps the after edge and ideographic baselines to the box bottom", () => {
    expect(only(' dominant-baseline="text-after-edge"').y).toBeCloseTo(37.5, 1);
    expect(only(' dominant-baseline="ideographic"').y).toBeCloseTo(37.5, 1);
  });

  it("maps the mathematical baseline to the math axis", () => {
    expect(only(' dominant-baseline="mathematical"').y).toBeCloseTo(42.5, 1);
  });
});

describe("<style> class rules", () => {
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${inner}</svg>`;
  it("applies a simple class rule to a shape", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<style>.brand { fill: #ff0000; stroke: #0000ff }</style>' +
        '<rect class="brand" x="1" y="2" width="3" height="4"/>'),
    );
    expect(nodes.find((node) => node.kind === "rect")).toMatchObject({ fill: "#ff0000", stroke: "#0000ff" });
  });

  it("lets an inline style win over the class", () => {
    const { nodes } = parseSvgStringToNodes(
      svg('<style>.brand { fill: #ff0000 }</style>' +
        '<rect class="brand" style="fill:#00ff00" x="1" y="2" width="3" height="4"/>'),
    );
    expect(nodes.find((node) => node.kind === "rect").fill).toBe("#00ff00");
  });
});
