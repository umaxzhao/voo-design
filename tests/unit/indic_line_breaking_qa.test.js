import { describe, expect, it } from "vitest";
import { clearTextLayoutCache, getTextLayout } from "../../src/canvas/editor/text_metrics.js";
import { textElement } from "../../src/canvas/editor/editor_svg_text.js";

const SCRIPTS = {
  Hindi: "हिन्दीपाठपरीक्षण",
  Tamil: "தமிழ்மொழிபரிசோதனை",
  Khmer: "សួស្តីពិភពលោក",
};
const grapheme = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function widthOf(text) {
  let width = 0;
  for (const { segment } of grapheme.segment(String(text))) {
    if (/^\p{Mark}+$/u.test(segment)) continue;
    width += 8;
  }
  return width;
}

function measureContext() {
  return {
    font: "",
    letterSpacing: "0px",
    save() {},
    restore() {},
    measureText(text) {
      return {
        width: widthOf(text),
        fontBoundingBoxAscent: 12.8,
        fontBoundingBoxDescent: 3.2,
      };
    },
  };
}

function node(text, boxWidth) {
  return { id: "indic", kind: "text", text, fontSize: 16, fontFamily: "sans-serif", letterSpacing: 0, boxWidth };
}

function linesAt(text, boxWidth, ctx = measureContext()) {
  clearTextLayoutCache();
  return getTextLayout(ctx, node(text, boxWidth)).lines;
}

describe("Indic and Khmer line breaking", () => {
  for (const [script, text] of Object.entries(SCRIPTS)) {
    it(`keeps ${script} multi-line text complete without a mark-leading line`, () => {
      for (const boxWidth of [16, 24, 32, 48]) {
        const lines = linesAt(text, boxWidth);
        expect(lines.length, `${script} ${boxWidth}px`).toBeGreaterThan(1);
        expect(lines.join(""), `${script} ${boxWidth}px`).toBe(text);
        for (const line of lines) {
          expect(line, `${script} ${boxWidth}px: ${JSON.stringify(lines)}`).not.toMatch(/^\p{Mark}/u);
        }
      }
    });

    it(`wraps ${script} identically in canvas and SVG export`, () => {
      const ctx = measureContext();
      for (const boxWidth of [24, 48, 80]) {
        clearTextLayoutCache();
        const canvas = getTextLayout(ctx, node(text, boxWidth)).lines;
        const markup = textElement(node(text, boxWidth), ctx);
        const svg = [
          /<text\b[^>]*>([\s\S]*?)(?=<tspan|<\/text>)/.exec(markup)?.[1] ?? "",
          ...[...markup.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map((match) => match[1]),
        ];
        expect(svg, `${script} ${boxWidth}px`).toEqual(canvas);
      }
    });
  }
});
