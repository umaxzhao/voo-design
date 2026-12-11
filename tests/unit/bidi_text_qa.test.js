import { describe, expect, it } from "vitest";
import { clearTextLayoutCache, getTextLayout } from "../../src/canvas/editor/text_metrics.js";
import { drawTextNode } from "../../src/canvas/editor/render_text_node.js";
import { textElement } from "../../src/canvas/editor/editor_svg_text.js";
import { textDirectionOf } from "../../src/canvas/editor/text_fidelity.js";

const MIXED = "שלום Hello 123 مرحبا world 456 עולם";

function measureContext() {
  const calls = [];
  return {
    calls,
    font: "",
    letterSpacing: "0px",
    direction: "inherit",
    textAlign: "",
    textBaseline: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineJoin: "",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save() {},
    restore() {},
    measureText(text) {
      const width = [...String(text)].reduce((sum, ch) => {
        if (/^\p{Mark}+$/u.test(ch)) return sum;
        if (ch === " ") return sum + 4;
        return sum + 8;
      }, 0);
      return {
        width,
        fontBoundingBoxAscent: 12.8,
        fontBoundingBoxDescent: 3.2,
      };
    },
    fillText(text, x, y) { calls.push([text, x, y]); },
    strokeText() {},
    fillRect() {},
  };
}

function textNode(text, overrides = {}) {
  return {
    id: "bidi",
    kind: "text",
    x: 10,
    y: 20,
    width: 200,
    height: 40,
    text,
    fontSize: 16,
    fontFamily: "sans-serif",
    letterSpacing: 0,
    boxWidth: 0,
    align: "left",
    ...overrides,
  };
}

function linesAt(text, boxWidth, overrides = {}) {
  const ctx = measureContext();
  clearTextLayoutCache();
  return getTextLayout(ctx, textNode(text, { boxWidth, ...overrides })).lines;
}

function svgInfo(markup) {
  const head = /<text\b([^>]*)>/.exec(markup);
  const attrs = {};
  for (const match of head?.[1]?.matchAll(/([\w:-]+)="([^"]*)"/g) ?? []) attrs[match[1]] = match[2];
  return { attrs, markup };
}

describe("bidirectional text QA", () => {
  it("uses the first strong character for the paragraph direction", () => {
    expect(textDirectionOf("123 مرحبا")).toBe("rtl");
    expect(textDirectionOf("שלום 123")).toBe("rtl");
    expect(textDirectionOf("Hello مرحبا")).toBe("ltr");
    expect(textDirectionOf("123 !!!")).toBe("ltr");
  });

  it("sets the canvas base direction without reordering the logical string", () => {
    const rtlCtx = measureContext();
    drawTextNode(rtlCtx, textNode(MIXED));
    expect(rtlCtx.direction).toBe("rtl");
    expect(rtlCtx.calls.map(([text]) => text).join("")).toBe(MIXED);

    const ltrCtx = measureContext();
    drawTextNode(ltrCtx, textNode("Hello world"));
    expect(ltrCtx.direction).toBe("ltr");
  });

  it("keeps the physical anchor when SVG direction flips start/end", () => {
    const rtlLeft = svgInfo(textElement(textNode(MIXED, { align: "left" }), measureContext())).attrs;
    expect(rtlLeft.direction).toBe("rtl");
    expect(rtlLeft["text-anchor"]).toBe("end");
    expect(rtlLeft.x).toBe("10");

    const rtlRight = svgInfo(textElement(textNode(MIXED, { align: "right" }), measureContext())).attrs;
    expect(rtlRight["text-anchor"]).toBe("start");
    expect(rtlRight.x).toBe("210");

    const ltrLeft = svgInfo(textElement(textNode("Hello world", { align: "left" }), measureContext())).attrs;
    expect(ltrLeft.direction).toBeUndefined();
    expect(ltrLeft["text-anchor"]).toBe("start");
    expect(ltrLeft.x).toBe("10");
  });

  it("wraps canvas and SVG export identically for the mixed RTL paragraph", () => {
    for (const boxWidth of [40, 72, 96, 128]) {
      clearTextLayoutCache();
      const node = textNode(MIXED, { boxWidth });
      const ctx = measureContext();
      const canvas = getTextLayout(ctx, node).lines;
      const svgMarkup = textElement(node, ctx);
      const svg = [
        /<text\b[^>]*>([\s\S]*?)(?=<tspan|<\/text>)/.exec(svgMarkup)?.[1] ?? "",
        ...[...svgMarkup.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map((match) => match[1]),
      ];
      expect(svg, `${boxWidth}px`).toEqual(canvas);
    }
  });

  it("keeps Latin words and digit runs whole once the box can hold them", () => {
    for (const boxWidth of [40, 56, 96, 160]) {
      const lines = linesAt(MIXED, boxWidth);
      for (const token of ["Hello", "world", "123", "456"]) {
        expect(lines.some((line) => line.includes(token)), `${boxWidth}px split ${token}`).toBe(true);
      }
    }
  });

  it("hard-breaks on grapheme boundaries so a line never starts with a mark", () => {
    for (const boxWidth of [8, 16, 24]) {
      for (const letterSpacing of [4, 8]) {
        const lines = linesAt("שָׁלוֹם", boxWidth, { letterSpacing });
        for (const line of lines) {
          expect(line, `${boxWidth}px/${letterSpacing}px: ${JSON.stringify(lines)}`).not.toMatch(/^\p{Mark}/u);
        }
      }
    }
  });
});
