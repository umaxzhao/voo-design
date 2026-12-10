import { describe, expect, it } from "vitest";
import { paintTextBody } from "../../src/canvas/editor/render_text_node.js";

const FONT_SIZE = 16;

function measureContext() {
  const calls = { fillText: [], strokeText: [], fillRect: [], rotate: [], translate: [] };
  const ctx = {
    calls,
    font: "",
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
        return sum + (/[\p{Script=Han}\p{Emoji_Presentation}]/u.test(ch) ? FONT_SIZE : FONT_SIZE * 0.55);
      }, 0);
      return {
        width,
        fontBoundingBoxAscent: FONT_SIZE * 0.8,
        fontBoundingBoxDescent: FONT_SIZE * 0.2,
      };
    },
    fillText(text, x, y) { calls.fillText.push([text, x, y]); },
    strokeText(text, x, y) { calls.strokeText.push([text, x, y]); },
    fillRect(x, y, width, height) { calls.fillRect.push([x, y, width, height]); },
    translate(x, y) { calls.translate.push([x, y]); },
    rotate(angle) { calls.rotate.push(angle); },
  };
  return ctx;
}

function verticalNode(overrides = {}) {
  return {
    id: "vertical-text",
    kind: "text",
    x: 10,
    y: 20,
    width: 40,
    height: 80,
    text: "春眠不觉晓\n处处闻啼鸟",
    fontSize: FONT_SIZE,
    fontFamily: "sans-serif",
    fill: "#111111",
    direction: "vertical",
    lineHeight: 1.25,
    align: "left",
    ...overrides,
  };
}

describe("vertical text canvas painting", () => {
  it("draws one underline per column on the block-end side", () => {
    const ctx = measureContext();
    paintTextBody(ctx, verticalNode({ underline: true }));
    expect(ctx.calls.fillRect).toHaveLength(2);
    const rects = [...ctx.calls.fillRect].sort((a, b) => a[0] - b[0]);
    expect(rects).toEqual([
      [8, 20, 1, 80],
      [28, 20, 1, 80],
    ]);
  });

  it("rotates Latin glyphs in mixed orientation but keeps CJK upright", () => {
    const ctx = measureContext();
    paintTextBody(ctx, verticalNode({ text: "AB你好", textOrientation: "mixed" }));
    expect(ctx.calls.fillText.map(([text]) => text)).toEqual(["A", "B", "你", "好"]);
    expect(ctx.calls.rotate).toHaveLength(2);
    expect(ctx.calls.fillText.slice(0, 2)).toEqual([
      ["A", 0, 0],
      ["B", 0, 0],
    ]);
    expect(ctx.calls.fillText.slice(2).every(([, x]) => x === 10)).toBe(true);
  });

  it("keeps Latin upright for explicit upright and for the historical unset default", () => {
    for (const textOrientation of ["upright", undefined]) {
      const ctx = measureContext();
      paintTextBody(ctx, verticalNode({ text: "AB你好", textOrientation }));
      expect(ctx.calls.rotate).toHaveLength(0);
      expect(ctx.calls.fillText.every(([, x]) => x === 10)).toBe(true);
    }
  });
});
