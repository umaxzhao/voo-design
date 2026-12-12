#!/usr/bin/env node
// Browser frame benchmark for the canvas editor.
//
//   node scripts/canvas-perf/bench.mjs [--nodes=400,1000,5000] [--sample-ms=1500]
//     [--scenarios=pan,zoom,marquee,drag,layers,undo] [--out=<json>] [--markdown=<md>]
//     [--baseline=<json>] [--label=<name>]
//
// Runs the real Vite app through the editor browser fixture (headless
// Chromium), builds a synthetic document of N layers, then drives each canvas
// action through the live engine while recording rAF frame intervals. Reports
// p50 / p95 / worst frame time, FPS, JS heap and main-thread CPU per case.
// Pass `--baseline` a previous JSON to print a before/after comparison.
//
// This measures the development build under software rendering in headless
// Chromium on whatever machine runs it; compare runs from the same machine.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withEditorBrowser } from "../../tests/e2e/editor-browser-fixture.mjs";
import { summarizeCpuProfile } from "../../tests/e2e/cpu_profile_summary.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function parseArgs(argv) {
  const options = {
    nodes: [400, 1000, 5000],
    sampleMs: 1500,
    scenarios: ["pan", "zoom", "marquee", "drag", "layers", "undo", "select"],
    out: null,
    markdown: null,
    baseline: null,
    label: "run",
    profile: false,
    zoomFactor: 1,
    gpu: false,
  };
  for (const arg of argv) {
    const [flag, ...rest] = arg.split("=");
    const value = rest.join("=");
    if (flag === "--nodes") options.nodes = value.split(",").map(Number);
    else if (flag === "--sample-ms") options.sampleMs = Number(value);
    else if (flag === "--scenarios") options.scenarios = value.split(",");
    else if (flag === "--out") options.out = value;
    else if (flag === "--markdown") options.markdown = value;
    else if (flag === "--baseline") options.baseline = value;
    else if (flag === "--label") options.label = value;
    else if (flag === "--profile") options.profile = true;
    else if (flag === "--zoom-factor") options.zoomFactor = Number(value);
    else if (flag === "--zoom") options.zoomFactor = Number(value);
    else if (flag === "--gpu") options.gpu = true;
    else throw new Error(`Unknown option: ${flag}`);
  }
  if (options.nodes.some(n => !Number.isInteger(n) || n < 1)) throw new Error("--nodes must be positive integers");
  if (!Number.isFinite(options.sampleMs) || options.sampleMs <= 0) throw new Error("--sample-ms must be positive");
  if (!Number.isFinite(options.zoomFactor) || options.zoomFactor <= 0) throw new Error("--zoom-factor must be positive");
  return options;
}

// Runs in the page. Returns frame intervals (ms) for one scenario.
async function runScenario({ scenario, sampleMs, nodeCount }) {
  const editor = window.__vooEditor;
  const { useDesignStore } = await import("/src/store/design_store.js");
  const base = { ...editor.getViewport() };
  const sharedCamera = useDesignStore.getState().editorCamera ?? base;
  const node = editor.getDocument().nodes.find(item => item.kind !== "group") ?? editor.getDocument().nodes[0];
  const list = document.querySelector("#editor-layers-list");
  const intervals = [];
  const actionMs = [];
  let previous;
  let started;
  let selectIds;
  // Same gesture marker as a real pointer drag: dispatched on the stage the
  // pointer would hit, so gesture-scoped work (hit-plane rebuilds, autosave
  // deferral) behaves as it does for a user, not as an idle repaint.
  const gestureTarget = document.querySelector('[data-testid="editor-pages"]') ?? window;
  gestureTarget.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  await new Promise((done) => {
    function frame(now) {
      if (started === undefined) started = now;
      if (previous !== undefined) intervals.push(now - previous);
      previous = now;
      const t = performance.now();
      const phase = (now - started) / 500;
      try {
      if (scenario === "pan") {
        // The workspace camera is what a pointer pan moves in a multi-page
        // editor; driving the page engine directly would skip that frame.
        useDesignStore.getState().setEditorViewport({ panX: sharedCamera.panX + Math.sin(phase) * 80, panY: sharedCamera.panY + Math.cos(phase) * 50 });
      } else if (scenario === "zoom") {
        useDesignStore.getState().setEditorViewport({ zoom: base.zoom * Math.exp(Math.sin(phase) * 0.05) });
      } else if (scenario === "select") {
        const ids = selectIds ??= editor.getDocument().nodes.slice(0, 100).map(item => item.id);
        editor.selectExactly([ids[Math.floor((now - started) / 30) % ids.length]]);
      } else if (scenario === "marquee") {
        const cx = 500 + Math.sin(phase) * 200;
        const cy = 400 + Math.cos(phase) * 150;
        editor.setMarquee({ x: cx - 120, y: cy - 90, width: 240, height: 180 });
      } else if (scenario === "drag") {
        editor.updateNodes([{ id: node.id, x: node.x + Math.sin(phase) * 60, y: node.y + Math.cos(phase) * 40 }],
          { commit: false, preview: true });
      } else if (scenario === "layers") {
        // Scroll the layer tree: the windowed rows follow without rebuilding
        // the tree model.
        if (list) list.scrollTop = (Math.sin(phase) * 0.5 + 0.5) * Math.max(0, list.scrollHeight - list.clientHeight);
      } else if (scenario === "undo") {
        const ids = selectIds ??= editor.getDocument().nodes.slice(0, 20).map(item => item.id);
        const id = ids[Math.floor((now - started) / 50) % ids.length];
        editor.updateNode(id, { x: editor.getNode(id).x + 1 }, { commit: true });
        editor.undo();
      }
      } catch (error) {
        window.__vooBenchError = String(error?.stack ?? error);
      }
      actionMs.push(performance.now() - t);
      if (now - started < sampleMs) requestAnimationFrame(frame);
      else done();
    }
    requestAnimationFrame(frame);
  });
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  return { intervals, actionMs, nodeCount };
}

function summarize(intervals, actionMs) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const percentile = (p) => sorted.length ? +sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)].toFixed(2) : null;
  const total = intervals.reduce((a, b) => a + b, 0);
  const actions = [...actionMs].sort((a, b) => a - b);
  return {
    frames: intervals.length,
    fps: total > 0 ? +((intervals.length * 1000) / total).toFixed(2) : null,
    p50FrameMs: percentile(0.5),
    p95FrameMs: percentile(0.95),
    worstFrameMs: sorted.length ? +sorted[sorted.length - 1].toFixed(2) : null,
    p50ActionMs: actions.length ? +actions[Math.floor(actions.length / 2)].toFixed(3) : null,
    p95ActionMs: actions.length ? +actions[Math.min(actions.length - 1, Math.ceil(actions.length * 0.95) - 1)].toFixed(3) : null,
  };
}

const METRICS = ["fps", "p50FrameMs", "p95FrameMs", "worstFrameMs", "p50ActionMs", "p95ActionMs"];

function format(number, digits = 2) {
  return Number.isFinite(number) ? number.toFixed(digits) : "n/a";
}

function renderMarkdown(result) {
  const lines = ["# Canvas browser benchmark", ""];
  lines.push(`> Generated ${result.generatedAt} by \`node scripts/canvas-perf/bench.mjs\`.`);
  lines.push(`> Headless Chromium ${result.browser}, viewport ${result.viewport}, sample ${result.sampleMs} ms per scenario, ${result.environment.cpu}.`);
  lines.push("");
  lines.push("Frame intervals come from `requestAnimationFrame` while the scenario drives the live engine every frame; `action` is the synchronous JS time of one scenario step. Heap and CPU are read from the browser after each case. Software rendering in headless Chromium, development build: use these numbers for trends on one machine, not as absolute product FPS.");
  lines.push("");
  lines.push("| Layers | Scenario | FPS | p50 frame (ms) | p95 frame (ms) | Worst frame (ms) | p50 action (ms) | p95 action (ms) | Heap (MB) | CPU (ms) |");
  lines.push("| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const entry of result.cases) {
    lines.push(`| ${entry.nodeCount} | ${entry.scenario} | ${format(entry.fps)} | ${format(entry.p50FrameMs)} | ${format(entry.p95FrameMs)} | ${format(entry.worstFrameMs)} | ${format(entry.p50ActionMs, 3)} | ${format(entry.p95ActionMs, 3)} | ${format(entry.heapUsedMB, 1)} | ${format(entry.cpuMs, 0)} |`);
  }
  return lines.join("\n") + "\n";
}

function renderComparison(baseline, current) {
  const key = (entry) => `${entry.nodeCount}:${entry.scenario}`;
  const before = new Map(baseline.cases.map(entry => [key(entry), entry]));
  const lines = ["", "## Before / after", "", "| Layers | Scenario | Metric | Before | After | Change |", "| ---: | --- | --- | ---: | ---: | ---: |"];
  for (const entry of current.cases) {
    const prior = before.get(key(entry));
    if (!prior) continue;
    for (const metric of METRICS) {
      const a = prior[metric];
      const b = entry[metric];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const change = a === 0 ? null : ((b - a) / a) * 100;
      lines.push(`| ${entry.nodeCount} | ${entry.scenario} | ${metric} | ${format(a)} | ${format(b)} | ${change === null ? "n/a" : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`} |`);
    }
  }
  return lines.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const results = [];
  let browserVersion = "unknown";
  let gpu = "unknown";
  // Hardware ANGLE/Metal is available in headless Chromium on this platform;
  // without the flag the browser falls back to SwiftShader.
  const launchOptions = options.gpu ? { args: ["--enable-gpu"] } : {};
  await withEditorBrowser(async ({ page }) => {
    browserVersion = page.context().browser()?.version() ?? "unknown";
    gpu = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "no webgl";
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    if (options.profile) await cdp.send("Profiler.enable");
    const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(item => [item.name, item.value]));
    for (const nodeCount of options.nodes) {
      await page.evaluate(async ({ nodeCount, zoomFactor }) => {
        const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
        const editor = window.__vooEditor;
        const columns = Math.ceil(Math.sqrt(nodeCount));
        const nodes = [];
        for (let index = 0; index < nodeCount; index += 1) {
          nodes.push(createRectNode({
            x: (index % columns) * 24,
            y: Math.floor(index / columns) * 24,
            width: 18,
            height: 18,
            fill: index % 2 ? "#3366ff" : "#ff6633",
          }));
        }
        editor.setDoc({ ...editor.getDocument(), width: columns * 24, height: Math.ceil(nodeCount / columns) * 24, nodes }, { commit: false });
        editor.zoomToFit();
        if (zoomFactor !== 1) {
          // Far zoom-out is where sub-pixel level of detail applies; the
          // default fit keeps layers above one device pixel.
          const { useDesignStore } = await import("/src/store/design_store.js");
          const camera = useDesignStore.getState().editorCamera;
          useDesignStore.setState({ editorCamera: { ...camera, zoom: camera.zoom * zoomFactor } });
        }
      }, { nodeCount, zoomFactor: options.zoomFactor });
      await page.waitForTimeout(800);
      for (const scenario of options.scenarios) {
        if (scenario === "layers") await page.getByTestId("editor-layers-panel").waitFor();
        const before = await metrics();
        if (options.profile) await cdp.send("Profiler.start");
        const sample = await page.evaluate(runScenario, { scenario, sampleMs: options.sampleMs, nodeCount });
        const profile = options.profile ? (await cdp.send("Profiler.stop")).profile : null;
        const after = await metrics();
        const heap = Number.isFinite(after.JSHeapUsedSize) ? +(after.JSHeapUsedSize / 1048576).toFixed(1) : null;
        const cpuMs = ((after.TaskDuration ?? 0) - (before.TaskDuration ?? 0)) * 1000;
        results.push({
          nodeCount,
          scenario,
          ...summarize(sample.intervals, sample.actionMs),
          heapUsedMB: heap,
          cpuMs: +cpuMs.toFixed(0),
          ...(profile ? (() => {
            const summary = summarizeCpuProfile(profile, 40);
            return {
              hotspots: summary.self.map(row => ({ fn: row.function, url: row.url.replace(/^.*\/src\//, "src/"), line: row.line, selfMs: row.selfMs })),
              hotPaths: summary.inclusive.map(row => ({ fn: row.function, url: row.url.replace(/^.*\/src\//, "src/"), line: row.line, inclusiveMs: row.inclusiveMs })),
            };
          })() : {}),
        });
        process.stdout.write(`${JSON.stringify(results.at(-1))}\n`);
        // Put the document back so one scenario never measures another's edits.
        await page.evaluate(() => {
          const editor = window.__vooEditor;
          editor.setViewport({ ...editor.getViewport() });
        });
      }
    }
  }, { launchOptions });

  const result = {
    schemaVersion: 1,
    label: options.label,
    generatedAt: new Date().toISOString(),
    browser: browserVersion,
    viewport: "1440x1000",
    sampleMs: options.sampleMs,
    zoomFactor: options.zoomFactor,
    nodeCounts: options.nodes,
    scenarios: options.scenarios,
    gpu,
    environment: { node: process.version, platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model ?? "unknown" },
    cases: results,
  };
  if (options.out) {
    const target = resolve(ROOT, options.out);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(result, null, 2)}\n`);
    process.stdout.write(`Wrote ${target}\n`);
  }
  let markdown = renderMarkdown(result);
  if (options.baseline) {
    markdown += renderComparison(JSON.parse(await readFile(resolve(ROOT, options.baseline), "utf8")), result);
    process.stdout.write(`${renderComparison(JSON.parse(await readFile(resolve(ROOT, options.baseline), "utf8")), result)}\n`);
  }
  if (options.markdown) {
    const target = resolve(ROOT, options.markdown);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, markdown);
    process.stdout.write(`Wrote ${target}\n`);
  }
}

await main();
