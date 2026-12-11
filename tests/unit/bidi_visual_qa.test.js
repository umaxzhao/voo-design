import { describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { drawTextNode } from "../../src/canvas/editor/render_text_node.js";
import { documentToSvg } from "../../src/canvas/editor/editor_svg.js";

const WIDTH = 320;
const HEIGHT = 200;
const TOLERANCE = { diffRatio: 0.02, meanError: 2 };

const VERTICAL_CJK = {
  text: "春眠不觉晓\n处处闻啼鸟\n夜来风雨声",
  fontSize: 20,
  direction: "vertical",
  boxWidth: 0,
  width: 75,
  height: 100,
  x: 30,
  y: 30,
};

const CASES = [
  ["RTL mixed paragraph", {
    text: "שלום Hello 123 مرحبا world 456 עולם",
    fontSize: 20,
    boxWidth: 130,
    width: 260,
    height: 140,
    x: 20,
    y: 30,
  }],
  ["Devanagari shaping", {
    text: "नमस्ते दुनिया, यह एक परीक्षण है।",
    fontSize: 20,
    boxWidth: 150,
    width: 280,
    height: 120,
    x: 20,
    y: 30,
  }],
];

function measureContext() {
  const calls = [];
  const ctx = {
    calls,
    font: "",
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
        if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u.test(ch)) return sum + 16;
        return sum + 8;
      }, 0);
      return {
        width,
        fontBoundingBoxAscent: 12.8,
        fontBoundingBoxDescent: 3.2,
      };
    },
    fillText(text, x, y) {
      calls.push({
        text,
        x,
        y,
        font: this.font,
        direction: this.direction,
        textAlign: this.textAlign,
        textBaseline: this.textBaseline,
        fillStyle: this.fillStyle,
      });
    },
    strokeText() {},
    fillRect() {},
  };
  return ctx;
}

function textNode(overrides) {
  return {
    id: "visual",
    kind: "text",
    fontFamily: "sans-serif",
    letterSpacing: 0,
    align: "left",
    fill: "#111111",
    ...overrides,
  };
}

async function compareInChromium(node) {
  const ctx = measureContext();
  drawTextNode(ctx, node);
  const svg = documentToSvg(
    { width: WIDTH, height: HEIGHT, backgroundColor: "transparent", nodes: [node] },
    { measureCtx: ctx, transparent: true },
  );

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<html><body style="margin:0;background:#ffffff"><canvas id="c" width="${WIDTH}" height="${HEIGHT}"></canvas></body></html>`,
    );
    return await page.evaluate(async ({ calls, svg, width, height }) => {
      const canvas = document.getElementById("c");
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      for (const call of calls) {
        context.font = call.font;
        context.direction = call.direction;
        context.textAlign = call.textAlign;
        context.textBaseline = call.textBaseline;
        context.fillStyle = call.fillStyle;
        context.fillText(call.text, call.x, call.y);
      }

      const image = new Image();
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
      const svgCanvas = document.createElement("canvas");
      svgCanvas.width = width;
      svgCanvas.height = height;
      const svgContext = svgCanvas.getContext("2d");
      svgContext.fillStyle = "#ffffff";
      svgContext.fillRect(0, 0, width, height);
      svgContext.drawImage(image, 0, 0);
      URL.revokeObjectURL(url);

      const a = context.getImageData(0, 0, width, height).data;
      const b = svgContext.getImageData(0, 0, width, height).data;
      let differing = 0;
      let totalError = 0;
      for (let index = 0; index < a.length; index += 4) {
        const delta = Math.max(
          Math.abs(a[index] - b[index]),
          Math.abs(a[index + 1] - b[index + 1]),
          Math.abs(a[index + 2] - b[index + 2]),
          Math.abs(a[index + 3] - b[index + 3]),
        );
        if (delta > 32) differing += 1;
        totalError += delta;
      }
      return {
        differing,
        totalPixels: width * height,
        diffRatio: differing / (width * height),
        meanError: totalError / (width * height),
      };
    }, { calls: ctx.calls, svg, width: WIDTH, height: HEIGHT });
  } finally {
    await browser.close();
  }
}

describe("bidirectional and complex-script visual parity", () => {
  for (const [name, overrides] of CASES) {
    it(`rasterizes canvas and SVG export to nearly identical pixels: ${name}`, async () => {
      const stats = await compareInChromium(textNode(overrides));
      expect(stats.diffRatio, `${name}: ${JSON.stringify(stats)}`).toBeLessThan(TOLERANCE.diffRatio);
      expect(stats.meanError, `${name}: ${JSON.stringify(stats)}`).toBeLessThan(TOLERANCE.meanError);
    }, 60_000);
  }

  // Canvas stacks each glyph at a fixed fontSize advance with left-aligned
  // fillText; SVG vertical-rl centers glyphs in the column with font vertical
  // metrics. Ink boxes align in height but not x. Measured 2026-12-10:
  // diffRatio 0.0768, meanError 12.64 (tolerance 0.02 / 2).
  it.fails("vertical CJK is still a known rasterization mismatch", async () => {
    const stats = await compareInChromium(textNode(VERTICAL_CJK));
    expect(stats.diffRatio, `vertical CJK: ${JSON.stringify(stats)}`).toBeLessThan(TOLERANCE.diffRatio);
    expect(stats.meanError, `vertical CJK: ${JSON.stringify(stats)}`).toBeLessThan(TOLERANCE.meanError);
  }, 60_000);
});
