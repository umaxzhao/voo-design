import { describe, expect, it } from "vitest";
import { clearTextLayoutCache, getTextLayout } from "../../src/canvas/editor/text_metrics.js";
import { textElement } from "../../src/canvas/editor/editor_svg_text.js";

const CLOSING = "，。、）」』！？：；";
const OPENING = "（「『";
const MIXED = "这是一个 mixed 中文与 English 混排的句子，包含（括号）和标点。Hello world!";

function measureContext() {
  return {
    font: "",
    letterSpacing: "0px",
    save() {},
    restore() {},
    measureText(text) {
      const width = [...String(text)].reduce((sum, ch) => {
        if (/^\p{Mark}+$/u.test(ch)) return sum;
        if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u.test(ch)) return sum + 16;
        if (ch === " ") return sum + 4;
        return sum + 8;
      }, 0);
      return {
        width,
        fontBoundingBoxAscent: 12.8,
        fontBoundingBoxDescent: 3.2,
      };
    },
  };
}

function paragraph(boxWidth) {
  return {
    id: "mixed",
    kind: "text",
    text: MIXED,
    fontSize: 16,
    fontFamily: "sans-serif",
    letterSpacing: 0,
    boxWidth,
  };
}

function linesAt(boxWidth, ctx = measureContext()) {
  clearTextLayoutCache();
  return getTextLayout(ctx, paragraph(boxWidth)).lines;
}

function svgLinesAt(boxWidth, ctx = measureContext()) {
  const svg = textElement(paragraph(boxWidth), ctx);
  const head = /<text\b[^>]*>([\s\S]*?)(?=<tspan|<\/text>)/.exec(svg)?.[1] ?? "";
  const tspans = [...svg.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map((match) => match[1]);
  return [head, ...tspans].map((line) => line
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&"));
}

describe("CJK line breaking with mixed Latin", () => {
  it("never starts a line with closing punctuation or ends with opening punctuation", () => {
    for (let boxWidth = 20; boxWidth <= 200; boxWidth += 4) {
      for (const line of linesAt(boxWidth)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const chars = [...trimmed];
        expect(CLOSING.includes(chars[0]), `${boxWidth}px starts with ${chars[0]}: ${line}`).toBe(false);
        expect(OPENING.includes(chars.at(-1)), `${boxWidth}px ends with ${chars.at(-1)}: ${line}`).toBe(false);
      }
    }
  });

  it("keeps Latin words whole whenever the box can hold the longest word", () => {
    for (const boxWidth of [56, 60, 64, 80, 120, 200]) {
      const lines = linesAt(boxWidth);
      for (const word of ["mixed", "English", "Hello", "world"]) {
        expect(lines.some((line) => line.includes(word)), `${boxWidth}px split ${word}`).toBe(true);
      }
    }
  });

  it("wraps canvas and SVG export identically with the same measurement context", () => {
    for (const boxWidth of [20, 40, 80, 120]) {
      expect(svgLinesAt(boxWidth), `${boxWidth}px`).toEqual(linesAt(boxWidth));
    }
  });
});
