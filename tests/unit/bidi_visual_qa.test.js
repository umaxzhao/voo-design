import { describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { drawTextNode } from "../../src/canvas/editor/render_text_node.js";
import { documentToSvg } from "../../src/canvas/editor/editor_svg.js";

const WIDTH = 320;
const HEIGHT = 200;
const MIXED = "שלום Hello 123 مرحبا world 456 עולם";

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
        fillStyle: this.fillStyle,
      });
    },
    strokeText() {},
    fillRect() {},
  };
  return ctx;
}

function textNode() {
  return {
    id: "bidi-visual",
    kind: "text",
    x: 20,
    y: 30,
    width: 260,
    height: 140,
    text: MIXED,
    fontSize: 20,
    fontFamily: "sans-serif",
    letterSpacing: 0,
    boxWidth: 130,
    align: "left",
    fill: "#111111",
  };
}

describe("bidirectional visual parity", () => {
  it("rasterizes canvas and SVG export to nearly identical pixels", async () => {
    const node = textNode();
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
      const stats = await page.evaluate(async ({ calls, svg, width, height }) => {
        const canvas = document.getElementById("c");
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
        for (const call of calls) {
          context.font = call.font;
          context.direction = call.direction;
          context.textAlign = "left";
          context.textBaseline = "alphabetic";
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

      // Font rasterisation can differ by a few anti-aliased edge pixels.
      expect(stats.diffRatio, JSON.stringify(stats)).toBeLessThan(0.02);
      expect(stats.meanError, JSON.stringify(stats)).toBeLessThan(2);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
