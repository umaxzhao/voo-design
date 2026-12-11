import { describe, expect, it } from "vitest";
import { clearTextLayoutCache, getTextLayout } from "../../src/canvas/editor/text_metrics.js";
import { textElement } from "../../src/canvas/editor/editor_svg_text.js";

const TEXT = "ภาษาไทยทดสอบการตัดบรรทัดโดยไม่ใช้ช่องว่าง";
const grapheme = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const word = new Intl.Segmenter(undefined, { granularity: "word" });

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

function node(boxWidth) {
  return { id: "thai", kind: "text", text: TEXT, fontSize: 16, fontFamily: "sans-serif", letterSpacing: 0, boxWidth };
}

function linesAt(boxWidth, ctx = measureContext()) {
  clearTextLayoutCache();
  return getTextLayout(ctx, node(boxWidth)).lines;
}

const thaiWords = [...word.segment(TEXT)].filter((part) => part.isWordLike && part.segment.trim()).map((part) => part.segment);
const longestWord = Math.max(...thaiWords.map(widthOf));

describe("Thai line breaking", () => {
  it("keeps dictionary words whole once the box can hold the longest one", () => {
    expect(thaiWords.length).toBeGreaterThan(1);
    for (let boxWidth = longestWord; boxWidth <= longestWord + 40; boxWidth += 8) {
      const lines = linesAt(boxWidth);
      for (const token of thaiWords) {
        expect(lines.some((line) => line.includes(token)), `${boxWidth}px split ${token}: ${JSON.stringify(lines)}`).toBe(true);
      }
    }
  });

  it("never starts a line with a combining mark at narrow widths", () => {
    for (const boxWidth of [8, 16, 24, 32]) {
      for (const line of linesAt(boxWidth)) {
        expect(line, `${boxWidth}px: ${JSON.stringify(linesAt(boxWidth))}`).not.toMatch(/^\p{Mark}/u);
      }
    }
  });

  it("wraps canvas and SVG export identically", () => {
    const ctx = measureContext();
    for (const boxWidth of [40, 64, 96, 128]) {
      clearTextLayoutCache();
      const canvas = getTextLayout(ctx, node(boxWidth)).lines;
      const markup = textElement(node(boxWidth), ctx);
      const svg = [
        /<text\b[^>]*>([\s\S]*?)(?=<tspan|<\/text>)/.exec(markup)?.[1] ?? "",
        ...[...markup.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map((match) => match[1]),
      ];
      expect(svg, `${boxWidth}px`).toEqual(canvas);
    }
  });
});
