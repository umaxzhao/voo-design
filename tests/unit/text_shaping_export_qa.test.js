import { describe, expect, it } from "vitest";
import { drawTextNode } from "../../src/canvas/editor/render_text_node.js";
import { textElement } from "../../src/canvas/editor/editor_svg_text.js";
import { measureText } from "../../src/canvas/editor/text_metrics.js";
import { estimateTextSize, isWideChar } from "../../src/canvas/editor/text_fidelity.js";
import { jpegPageToPdf } from "../../src/canvas/components/editor_hooks/export_editor_pdf.js";

const FONT_SIZE = 16;
const SCRIPTS = {
  latin: "Hello VOO",
  cjk: "你好，世界",
  emoji: "Hello 👋🏽 world",
  combining: "e\u0301 a\u0308 n\u0303",
  arabic: "مرحبا بالعالم",
  devanagari: "नमस्ते दुनिया",
};

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** A shaping-aware stand-in for Canvas2D: one grapheme cluster, one advance. */
function glyphWidth(cluster, fontSize) {
  if (/^\p{Mark}+$/u.test(cluster)) return 0;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Emoji_Presentation}\u1100-\u115f\uFF00-\uFFEF]/u.test(cluster)) {
    return fontSize;
  }
  if (/[\p{Script=Arabic}\p{Script=Devanagari}]/u.test(cluster)) return fontSize * 0.5;
  return fontSize * 0.55;
}

function shapedWidth(text, fontSize) {
  let width = 0;
  for (const { segment } of segmenter.segment(String(text))) width += glyphWidth(segment, fontSize);
  return width;
}

function mockCanvasContext(fontSize = FONT_SIZE) {
  const calls = [];
  return {
    calls,
    font: "",
    letterSpacing: "0px",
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
      return {
        width: shapedWidth(text, fontSize),
        fontBoundingBoxAscent: fontSize * 0.8,
        fontBoundingBoxDescent: fontSize * 0.2,
      };
    },
    fillText(text, x, y) { calls.push({ text, x, y }); },
    strokeText() {},
    fillRect() {},
  };
}

function textNode(text, overrides = {}) {
  return {
    id: "text-1",
    kind: "text",
    x: 10,
    y: 20,
    text,
    fill: "#111111",
    fontSize: FONT_SIZE,
    fontFamily: "sans-serif",
    fontWeight: "normal",
    align: "left",
    boxWidth: 0,
    width: 0,
    height: 0,
    ...overrides,
  };
}

function measuredNode(ctx, text, overrides = {}) {
  const node = textNode(text, overrides);
  const size = measureText(ctx, node);
  return { ...node, width: size.width, height: size.height };
}

function decodeXml(value) {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([\da-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
}

function svgTextInfo(markup) {
  const head = /<text\b([^>]*)>([\s\S]*?)(?=<tspan|<\/text>)/.exec(markup);
  const attrs = {};
  for (const match of head?.[1]?.matchAll(/([\w:-]+)="([^"]*)"/g) ?? []) attrs[match[1]] = decodeXml(match[2]);
  const tspans = [...markup.matchAll(/<tspan\b([^>]*)>([\s\S]*?)<\/tspan>/g)].map((match) => {
    const tspanAttrs = {};
    for (const attr of match[1].matchAll(/([\w:-]+)="([^"]*)"/g) ?? []) tspanAttrs[attr[1]] = decodeXml(attr[2]);
    return { text: decodeXml(match[2]), attrs: tspanAttrs };
  });
  return {
    attrs,
    lines: [decodeXml(head?.[2] ?? ""), ...tspans.map((tspan) => tspan.text)],
    tspans,
  };
}

describe("text shaping QA: canvas vs SVG export", () => {
  it("keeps ordering, left anchor and font family for Latin, CJK, emoji, combining, Arabic and Devanagari", () => {
    for (const [name, text] of Object.entries(SCRIPTS)) {
      const ctx = mockCanvasContext();
      const node = measuredNode(ctx, text);
      drawTextNode(ctx, node);
      const svg = svgTextInfo(textElement(node, ctx));
      const painted = ctx.calls.map((call) => call.text);
      expect(painted, name).toEqual(svg.lines);
      expect(painted.join(""), name).toBe(text);
      expect(svg.attrs.x, name).toBe(String(node.x));
      expect(svg.attrs["font-family"], name).toBe(node.fontFamily);
    }
  });

  it("wraps to the same lines when the SVG exporter receives a measurement context", () => {
    const text = "Hello 你好 مرحبا नमस्ते 👋🏽";
    const ctx = mockCanvasContext();
    const node = measuredNode(ctx, text, { boxWidth: 90 });
    drawTextNode(ctx, node);
    const svg = svgTextInfo(textElement(node, ctx));
    expect(ctx.calls.map((call) => call.text)).toEqual(svg.lines);
    expect(svg.lines.length).toBeGreaterThan(1);
  });

  it("keeps an explicit fallback stack in both renderers", () => {
    const family = "'Noto Sans Arabic', 'Noto Sans Devanagari', sans-serif";
    const ctx = mockCanvasContext();
    const node = measuredNode(ctx, SCRIPTS.arabic, { fontFamily: family });
    drawTextNode(ctx, node);
    expect(ctx.font).toContain("Noto Sans Arabic");
    expect(svgTextInfo(textElement(node, ctx)).attrs["font-family"]).toBe(family);
  });

  for (const fontSize of [12, 16, 24, 48]) {
    it(`matches the canvas baseline in SVG export at ${fontSize}px`, () => {
      const text = "Hello 你好 مرحبا नमस्ते";
      const ctx = mockCanvasContext(fontSize);
      const node = measuredNode(ctx, text, { fontSize });
      drawTextNode(ctx, node);
      const svg = svgTextInfo(textElement(node, ctx));
      expect(ctx.calls.map((call) => call.y)).toEqual([Number(svg.attrs.y)]);
    });
  }

  it("wraps a fixed-width box without a measurement context using the canvas estimate", () => {
    const text = "Hello 你好 مرحبا नमस्ते 👋🏽";
    const ctx = mockCanvasContext();
    const node = measuredNode(ctx, text, { boxWidth: 90 });
    drawTextNode(ctx, node);
    const svg = svgTextInfo(textElement(node, null));
    expect(svg.lines).toEqual(ctx.calls.map((call) => call.text));
  });
});

describe("text shaping QA: PDF export and fallback widths", () => {
  it("packages the canvas raster as the image-only PDF fallback (no extractable text)", async () => {
    const jpeg = Uint8Array.from([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x10, 0x03,
      0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
      0xff, 0xd9,
    ]);
    const dataUrl = "data:image/jpeg;base64," + Buffer.from(jpeg).toString("base64");
    const pdfUrl = await jpegPageToPdf({ dataUrl, width: 32, height: 16 });
    const pdf = Buffer.from(pdfUrl.split(",")[1], "base64").toString("latin1");
    expect(pdf).toContain("/DCTDecode");
    expect(pdf).toContain("/Im0");
    // Vector text (embedded fonts + ToUnicode + text-showing ops) is not wired
    // into this worktree; the raster fallback must stay explicit.
    expect(pdf).not.toContain("/Font");
    expect(pdf).not.toContain("/ToUnicode");
    expect(pdf).not.toMatch(/\bTj\b|\bTJ\b/);
  });

  for (const [name, text, expected] of [
    ["emoji", "👋🏽", 16],
    ["combining marks", "e\u0301", 8.8],
    ["Devanagari", "नमस्ते", 24],
    ["Arabic", "مرحبا", 40],
  ]) {
    it(`estimates a shaping-compatible fallback width for ${name}`, () => {
      expect(estimateTextSize(text, FONT_SIZE).width).toBeCloseTo(expected, 1);
    });
  }

  it("treats emoji as wide and Latin as narrow in the fallback", () => {
    expect(isWideChar("👋")).toBe(true);
    expect(isWideChar("你")).toBe(true);
    expect(isWideChar("A")).toBe(false);
  });
});
