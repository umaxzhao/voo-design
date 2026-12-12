/**
 * Focused text-layout benchmark: 500 text layers on one page.
 * Run from the repo root: node scripts/text-render-bench.mjs
 *
 * The canvas context is a shaping-aware stand-in (grapheme advances), so the
 * numbers compare layout/cache work rather than GPU rasterisation.
 */
import { performance } from "node:perf_hooks";
import { clearTextLayoutCache, measureText } from "../src/canvas/editor/text_metrics.js";
import { paintTextBody } from "../src/canvas/editor/render_text_node.js";

const LAYERS = Number(process.env.LAYERS) || 500;
const RUNS = Number(process.env.RUNS) || 5;
const SAMPLES = [
  "Hello VOO 123",
  "春眠不觉晓，处处闻啼鸟。",
  "שלום Hello 123 مرحبا world",
  "नमस्ते दुनिया",
  "ภาษาไทยทดสอบการตัดบรรทัด",
  "👩🏽‍💻 family 👨‍👩‍👧‍👦",
  "தமிழ்மொழிபரிசோதனை",
  "សួស្តីពិភពលោក",
];
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function glyphWidth(cluster, fontSize) {
  if (/^\p{Mark}+$/u.test(cluster)) return 0;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Emoji_Presentation}\p{Regional_Indicator}\u1100-\u115f\uFF00-\uFFEF]/u.test(cluster)) return fontSize;
  if (/[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Tamil}\p{Script=Khmer}\p{Script=Thai}]/u.test(cluster)) return fontSize * 0.5;
  return fontSize * 0.55;
}

function widthOf(text, fontSize) {
  let width = 0;
  for (const { segment } of segmenter.segment(String(text))) width += glyphWidth(segment, fontSize);
  return width;
}

function makeContext() {
  const calls = [];
  const ctx = {
    calls,
    font: "",
    letterSpacing: "0px",
    direction: "ltr",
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
      const size = Number(/([\d.]+)px/.exec(this.font)?.[1]) || 16;
      return {
        width: widthOf(text, size),
        fontBoundingBoxAscent: size * 0.8,
        fontBoundingBoxDescent: size * 0.2,
      };
    },
    fillText(text, x, y) { calls.push([text, x, y]); },
    strokeText() {},
    fillRect() {},
    translate() {},
    rotate() {},
  };
  return ctx;
}

function makeNodes() {
  return Array.from({ length: LAYERS }, (_, index) => {
    const fontSize = 12 + (index % 5) * 4;
    return {
      id: `text-${index}`,
      kind: "text",
      x: (index % 20) * 40,
      y: Math.floor(index / 20) * 30,
      width: 320,
      height: fontSize * 1.25,
      text: `${SAMPLES[index % SAMPLES.length]} ${index}`,
      fontSize,
      fontFamily: index % 2 ? "sans-serif" : "'Inter', sans-serif",
      fontWeight: index % 3 === 0 ? "bold" : "normal",
      letterSpacing: index % 4 === 0 ? 1 : 0,
      boxWidth: index % 3 === 0 ? 180 : 0,
      align: ["left", "center", "right"][index % 3],
      fill: "#111111",
      lineHeight: 1.25,
      direction: "horizontal",
      paragraphSpacing: index % 7 === 0 ? 4 : 0,
    };
  });
}

function hash(value) {
  let out = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    out ^= value.charCodeAt(index);
    out = Math.imul(out, 16777619);
  }
  return (out >>> 0).toString(16);
}

function renderPage(ctx, nodes) {
  let evidence = "";
  for (const node of nodes) {
    const size = measureText(ctx, node);
    const framed = { ...node, width: size.width, height: size.height };
    paintTextBody(ctx, framed);
    evidence += `${size.width}x${size.height}:${node.text};`;
  }
  return hash(evidence + ctx.calls.map((call) => call.join(",")).join("|"));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const ctx = makeContext();
const nodes = makeNodes();
// Warm up the JIT, not the layout cache.
renderPage(ctx, nodes);
const cold = [];
const warm = [];
let checksum = "";
for (let run = 0; run < RUNS; run += 1) {
  clearTextLayoutCache();
  const started = performance.now();
  checksum = renderPage(ctx, nodes);
  cold.push(performance.now() - started);
  const warmStarted = performance.now();
  renderPage(ctx, nodes);
  warm.push(performance.now() - warmStarted);
}
console.log(JSON.stringify({
  layers: LAYERS,
  runs: RUNS,
  coldMedianMs: Number(median(cold).toFixed(2)),
  warmMedianMs: Number(median(warm).toFixed(2)),
  coldPerLayerMs: Number((median(cold) / LAYERS).toFixed(4)),
  warmPerLayerMs: Number((median(warm) / LAYERS).toFixed(4)),
  checksum,
}, null, 2));
