#!/usr/bin/env node
// Repeatable Node benchmark for the Skia scene-conversion path.
//
//   node scripts/canvas-perf/vector-scene-bench.mjs [--count=20000]
//     [--anchors=16] [--warmup=40] [--iterations=120] [--out=<json>]
//     [--baseline=<json>]
//
// Builds the synthetic vector-dense document from the performance notes: a
// grid of paths with 16 Bezier anchors each, plus a mixed variant where every
// tenth node is a rounded rectangle (a non-plain-rect node) and an all-rounded
// variant that isolates non-rect element reuse. It measures only
// `documentsToScene`, the CPU work that turns a document into Skia elements,
// with a real R-tree spatial index. No canvas, GPU or device presentation is
// involved; compare runs from the same machine and Node version.
//
// Each case reports P50/P95 over the measured conversions and the element
// count + checksum of one conversion, so a change that alters the output is
// visible next to the timing.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createDocument, createRectNode } from "../../src/canvas/editor/scene_model.js";
import { createPenNode } from "../../src/canvas/editor/scene_model_paths.js";
import { documentsToScene } from "../../src/canvas/editor/skia_scene_adapter.js";
import { buildSpatialIndex } from "../../src/canvas/editor/viewport_culling.js";

function parseArgs(argv) {
  const options = {
    count: 20000,
    anchors: 16,
    warmup: 40,
    iterations: 120,
    out: null,
    baseline: null,
  };
  for (const arg of argv) {
    const [flag, ...rest] = arg.split("=");
    const value = rest.join("=");
    if (flag === "--count") options.count = Number(value);
    else if (flag === "--anchors") options.anchors = Number(value);
    else if (flag === "--warmup") options.warmup = Number(value);
    else if (flag === "--iterations") options.iterations = Number(value);
    else if (flag === "--out") options.out = value;
    else if (flag === "--baseline") options.baseline = value;
    else throw new Error(`Unknown option: ${flag}`);
  }
  for (const key of ["count", "anchors", "warmup", "iterations"]) {
    if (!Number.isInteger(options[key]) || options[key] < 1) {
      throw new Error(`--${key} must be a positive integer`);
    }
  }
  return options;
}

/** Deterministic 16-anchor Bezier outline, in local coordinates. */
function penTemplate(anchors) {
  const points = [];
  const radius = 46;
  for (let i = 0; i < anchors; i += 1) {
    const angle = (i / anchors) * Math.PI * 2;
    const x = Math.cos(angle) * radius + radius;
    const y = Math.sin(angle) * radius + radius;
    const tangent = 12;
    points.push({
      x,
      y,
      in: [-Math.sin(angle) * tangent, Math.cos(angle) * tangent],
      out: [Math.sin(angle) * tangent, -Math.cos(angle) * tangent],
    });
  }
  return createPenNode(points, "#335577", 2);
}

function buildDocument(count, anchors, { mixed, roundedOnly = false }) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(count)));
  const spacing = 100;
  const path = penTemplate(anchors);
  const rounded = createRectNode({ x: 0, y: 0, width: 64, height: 48, cornerRadius: 9, fill: "#dd8844" });
  const nodes = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = (i % columns) * spacing;
    const y = Math.floor(i / columns) * spacing;
    nodes[i] = (roundedOnly || (mixed && i % 10 === 0))
      ? { ...rounded, id: `bench-${i}`, x, y }
      : { ...path, id: `bench-${i}`, x, y };
  }
  const width = columns * spacing;
  const height = Math.ceil(count / columns) * spacing;
  const doc = createDocument(width, height, "#ffffff", { canvasId: `vector-bench-${count}` });
  doc.nodes = nodes;
  return { doc, width, height };
}

/** Twenty camera-visible rectangles cycling over one region of the grid. */
function sparseRects(width, height, columns, count) {
  // Roughly 5% of the grid stays visible, like a zoomed-in camera on a dense page.
  const side = Math.max(2, Math.ceil(Math.sqrt(count * 0.05)));
  const span = side * 100;
  const originX = Math.max(0, (columns * 100 - span) / 2);
  const originY = Math.max(0, (height - span) / 2);
  return Array.from({ length: 20 }, (_, i) => {
    const dx = (i % 5) * 12;
    const dy = Math.floor(i / 5) * 12;
    return {
      minX: originX + dx,
      minY: originY + dy,
      maxX: Math.min(width, originX + span + dx),
      maxY: Math.min(height, originY + span + dy),
    };
  });
}

function checksum(elements) {
  return createHash("sha1").update(JSON.stringify(elements)).digest("hex");
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

function measure({ name, doc, rects, warmup, iterations }) {
  const index = buildSpatialIndex(doc.nodes);
  const run = (rect) => documentsToScene([doc], {
    spatialIndex: index,
    visibleRect: rect,
    resolveImageUrl: () => null,
  });
  for (let i = 0; i < warmup; i += 1) run(rects[i % rects.length]);
  const samples = new Array(iterations);
  let last = null;
  for (let i = 0; i < iterations; i += 1) {
    const rect = rects[i % rects.length];
    const t0 = performance.now();
    last = run(rect);
    samples[i] = performance.now() - t0;
  }
  samples.sort((a, b) => a - b);
  return {
    name,
    nodes: doc.nodes.length,
    elements: last.length,
    checksum: checksum(last),
    p50Ms: +percentile(samples, 0.5).toFixed(3),
    p95Ms: +percentile(samples, 0.95).toFixed(3),
    minMs: +samples[0].toFixed(3),
    maxMs: +samples[samples.length - 1].toFixed(3),
    samples: iterations,
  };
}

const options = parseArgs(process.argv.slice(2));
const cases = [];
for (const [label, shape] of [["paths", {}], ["mixed", { mixed: true }], ["rounded", { roundedOnly: true }]]) {
  const { doc, width, height } = buildDocument(options.count, options.anchors, shape);
  const columns = Math.max(1, Math.ceil(Math.sqrt(options.count)));
  cases.push(measure({
    name: `${label}-all-visible`,
    doc,
    rects: [{ minX: -10000, minY: -10000, maxX: width + 10000, maxY: height + 10000 }],
    warmup: options.warmup,
    iterations: options.iterations,
  }));
  cases.push(measure({
    name: `${label}-sparse-camera`,
    doc,
    rects: sparseRects(width, height, columns, options.count),
    warmup: options.warmup,
    iterations: options.iterations,
  }));
}

const result = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  settings: { count: options.count, anchors: options.anchors, warmup: options.warmup, iterations: options.iterations },
  cases,
};

const baseline = options.baseline ? JSON.parse(readFileSync(options.baseline, "utf8")) : null;
const baselineByCase = new Map((baseline?.cases ?? []).map((entry) => [entry.name, entry]));
console.log(`vector scene conversion, ${options.count} nodes x ${options.anchors} anchors, warmup ${options.warmup}, ${options.iterations} samples`);
console.log("case                     elements  p50 ms   p95 ms   min ms   max ms  checksum");
for (const entry of cases) {
  const before = baselineByCase.get(entry.name);
  const delta = before ? `  (was p50 ${before.p50Ms} / p95 ${before.p95Ms})` : "";
  console.log(
    `${entry.name.padEnd(24)} ${String(entry.elements).padStart(8)} ${entry.p50Ms.toFixed(3).padStart(8)} ${entry.p95Ms.toFixed(3).padStart(8)} ${entry.minMs.toFixed(3).padStart(8)} ${entry.maxMs.toFixed(3).padStart(8)}  ${entry.checksum.slice(0, 12)}${delta}`,
  );
}

if (options.out) {
  writeFileSync(options.out, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`wrote ${options.out}`);
}
