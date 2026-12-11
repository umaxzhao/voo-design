import { describe, expect, it } from "vitest";
import { textElement } from "../../src/canvas/editor/editor_svg_text.js";
import { parseSvgStringToNodes } from "../../src/canvas/editor/editor_svg_import.js";
import { parseTextDecoration } from "../../src/canvas/editor/text_fidelity.js";

function measureContext(fontSize = 16) {
  return {
    font: "",
    letterSpacing: "0px",
    save() {},
    restore() {},
    measureText(text) {
      const width = [...String(text)].reduce((sum, cluster) => {
        if (/^\p{Mark}+$/u.test(cluster)) return sum;
        return sum + (/[\p{Script=Han}\p{Emoji_Presentation}]/u.test(cluster) ? fontSize : fontSize * 0.55);
      }, 0);
      return {
        width,
        fontBoundingBoxAscent: fontSize * 0.8,
        fontBoundingBoxDescent: fontSize * 0.2,
      };
    },
  };
}

function verticalCjk(overrides = {}) {
  return {
    id: "text-1",
    kind: "text",
    x: 10,
    y: 20,
    text: "春眠不觉晓\n处处闻啼鸟",
    fontSize: 16,
    fontFamily: "sans-serif",
    fill: "#111111",
    align: "left",
    boxWidth: 0,
    width: 100,
    height: 60,
    direction: "vertical",
    ...overrides,
  };
}

describe("SVG text decoration and vertical writing QA", () => {
  it("exports underline, but strikethrough has no node field and is dropped", () => {
    const ctx = measureContext();
    expect(textElement(verticalCjk({ underline: true }), ctx)).toContain('text-decoration="underline"');
    // Both set: only underline is representable.
    const both = textElement(verticalCjk({ underline: true, lineThrough: true }), ctx);
    expect(both).toContain('text-decoration="underline"');
    expect(both).not.toContain("line-through");
    const strikeOnly = textElement(verticalCjk({ lineThrough: true }), ctx);
    expect(strikeOnly).not.toContain("line-through");
    // The parser can read it, but no scene field consumes it.
    expect(parseTextDecoration("line-through")).toEqual({ underline: false, lineThrough: true });
  });

  it("exports CJK 直排 as vertical-rl, upright, starting at the canvas first column", () => {
    const svg = textElement(verticalCjk({ underline: true }), measureContext());
    expect(svg).toContain('writing-mode="vertical-rl"');
    expect(svg).toContain('text-orientation="upright"');
    // Two columns: the first (rightmost) column is node.x + one column pitch.
    expect(svg).toContain('<text x="29.5"');
    expect(svg).toContain('春眠不觉晓<tspan dx="-20" y="21.5">处处闻啼鸟</tspan>');
    expect(svg).toContain('text-decoration="underline"');
    expect(textElement(verticalCjk({ textOrientation: "mixed" }), measureContext())).toContain(
      'text-orientation="mixed"',
    );
  });

  for (const columnCount of [1, 2, 3, 4]) {
    it(`round-trips ${columnCount} vertical CJK column(s), including underline`, () => {
      const columns = ["春眠不觉晓", "处处闻啼鸟", "夜来风雨声", "花落知多少"].slice(0, columnCount);
      const node = verticalCjk({ text: columns.join("\n"), underline: true });
      const exported = textElement(node, measureContext());
      const { nodes } = parseSvgStringToNodes(
        `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300">${exported}</svg>`,
      );
      expect(nodes).toHaveLength(1);
      const [imported] = nodes;
      expect(imported).toMatchObject({
        kind: "text",
        text: columns.join("\n"),
        direction: "vertical",
        underline: true,
        fontSize: 16,
      });
      // The exporter subtracts half a pixel (VERTICAL_TEXT_RASTER_OFFSET) so
      // the SVG ink rasterises on the same device pixel as the canvas ink;
      // the block still starts at the exported column edge.
      expect(imported.x).toBeCloseTo(node.x - 0.5, 5);
      expect(imported.y).toBeCloseTo(node.y - 13.3, 5);
      expect(imported.width).toBe(columnCount * 20);
      expect(imported.height).toBe(5 * 16);
    });
  }
});
