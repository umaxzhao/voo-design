// Touch pan / pinch-zoom FPS at phone width with a 500-layer document.
//
// Usage: node scripts/bench-mobile-touch-fps.mjs
//   VOO_TOUCH_FPS_WIDTH=390   viewport width (default 390)
//   VOO_TOUCH_FPS_MS=2000    sample length per gesture
//   VOO_TOUCH_FPS_LABEL      label printed with the result
//   VOO_TOUCH_FPS_PIXELS     directory for the settled canvas screenshot
//
// It reports average FPS, p95/worst frame time, the React render time charged
// during a pinch, and the exact camera left by a fixed pinch sequence so two
// revisions can be compared for identical rendered output.
import { withEditorBrowser } from "../tests/e2e/editor-browser-fixture.mjs";
import { summarizeCpuProfile } from "../tests/e2e/cpu_profile_summary.mjs";

const WIDTH = Number(process.env.VOO_TOUCH_FPS_WIDTH || 390);
const HEIGHT = 844;
const SAMPLE_MS = Number(process.env.VOO_TOUCH_FPS_MS || 2000);
const LABEL = process.env.VOO_TOUCH_FPS_LABEL || "current";
const PIXELS_DIR = process.env.VOO_TOUCH_FPS_PIXELS || null;
const LAYERS = 500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await withEditorBrowser(async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  const touch = (type, points = []) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, index) => ({ x: Math.round(point.x), y: Math.round(point.y), id: index + 1 })),
  });

  await page.evaluate(async ({ count }) => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const editor = window.__vooEditor;
    const columns = Math.ceil(Math.sqrt(count));
    const nodes = [];
    for (let index = 0; index < count; index += 1) {
      nodes.push(createRectNode({
        x: (index % columns) * 24 + 8,
        y: Math.floor(index / columns) * 24 + 8,
        width: 18,
        height: 18,
        fill: index % 2 ? "#3366ff" : "#ff6633",
      }));
    }
    editor.setDoc({
      ...editor.getDocument(),
      width: columns * 24,
      height: Math.ceil(count / columns) * 24,
      nodes,
    }, { commit: false });
    editor.setTool("hand");
    editor.zoomToFit();
  }, { count: LAYERS });
  await page.waitForTimeout(1200);

  // A canvas point that is not covered by a panel or control.
  const center = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]');
    const rect = stage.getBoundingClientRect();
    const obstacles = [...document.querySelectorAll('button, input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')]
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0);
    const margin = 20;
    const clear = (x, y) => obstacles.every((box) => x < box.left - margin || x > box.right + margin || y < box.top - margin || y > box.bottom + margin);
    for (let gy = 0.2; gy <= 0.81; gy += 0.1) {
      for (let gx = 0.2; gx <= 0.81; gx += 0.1) {
        const x = rect.x + rect.width * gx;
        const y = rect.y + rect.height * gy;
        const element = document.elementFromPoint(x, y);
        if (element && stage.contains(element) && clear(x, y)) return { x, y };
      }
    }
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });

  const startFrames = () => page.evaluate(() => {
    // A generation token, not a boolean: the previous loop must stop even
    // when the next measurement flips a shared flag back on.
    window.__fpsGeneration = (window.__fpsGeneration || 0) + 1;
    const generation = window.__fpsGeneration;
    window.__fpsFrames = [];
    const loop = (now) => {
      if (window.__fpsGeneration !== generation) return;
      window.__fpsFrames.push(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  const stopFrames = () => page.evaluate(() => {
    window.__fpsGeneration += 1;
    const frames = window.__fpsFrames;
    const deltas = frames.slice(1).map((time, index) => time - frames[index]);
    const sorted = [...deltas].sort((a, b) => a - b);
    const total = frames.at(-1) - frames[0];
    return {
      frames: deltas.length,
      avgFps: +(deltas.length * 1000 / total).toFixed(2),
      meanFrameMs: +(deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(2),
      p95FrameMs: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2),
      worstFrameMs: +sorted.at(-1).toFixed(2),
    };
  });

  const pan = async () => {
    await touch("touchStart", [center]);
    const started = Date.now();
    let step = 0;
    while (Date.now() - started < SAMPLE_MS) {
      await touch("touchMove", [{ x: center.x + Math.sin(step / 8) * 60, y: center.y + Math.cos(step / 8) * 30 }]);
      step += 1;
      await sleep(16);
    }
    await touch("touchEnd", []);
  };
  const pinch = async (steps = 60, fixed = false) => {
    await touch("touchStart", [{ x: center.x - 40, y: center.y }, { x: center.x + 40, y: center.y }]);
    for (let step = 0; step < steps; step += 1) {
      const spread = fixed ? 40 + step : 40 + Math.sin(step / 10) * 25;
      await touch("touchMove", [{ x: center.x - spread, y: center.y }, { x: center.x + spread, y: center.y }]);
      await sleep(16);
    }
    await touch("touchEnd", []);
  };

  // Warm up both gesture paths once (the first gesture pays a one-time cost).
  await pan();
  await page.waitForTimeout(300);
  await pinch(10);
  await page.waitForTimeout(300);

  await startFrames();
  await pan();
  const panFrames = await stopFrames();

  await client.send("Profiler.enable");
  await client.send("Profiler.setSamplingInterval", { interval: 100 });
  await startFrames();
  await client.send("Profiler.start");
  await pinch(120);
  const { profile } = await client.send("Profiler.stop");
  const pinchFrames = await stopFrames();
  const summary = summarizeCpuProfile(profile, 40);
  const react = summary.inclusive.find((row) => row.function === "flushSyncCallbacks");
  const reactMs = react?.inclusiveMs ?? null;

  // Fixed pinch sequence for a reproducible camera: same document, same input.
  await page.waitForTimeout(300);
  await pinch(20, true);
  await page.waitForTimeout(500);
  const camera = await page.evaluate(() => {
    const value = window.__vooStore?.getState?.().editorCamera ?? window.__vooEditor?.getViewport?.();
    return { zoom: +(value?.zoom ?? 0).toFixed(6), panX: +(value?.panX ?? 0).toFixed(3), panY: +(value?.panY ?? 0).toFixed(3) };
  });
  let screenshot = null;
  if (PIXELS_DIR) {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(PIXELS_DIR, { recursive: true });
    screenshot = `${PIXELS_DIR}/mobile-touch-fps-${WIDTH}.png`;
    await page.locator('[data-testid="editor-pages"]').screenshot({ path: screenshot });
  }

  console.log(JSON.stringify({
    label: LABEL,
    viewport: `${WIDTH}x${HEIGHT}`,
    layers: LAYERS,
    theme: await page.evaluate(() => document.documentElement.dataset.theme || "dark"),
    center: { x: Math.round(center.x), y: Math.round(center.y) },
    pan: panFrames,
    pinch: pinchFrames,
    pinchReactRenderMs: reactMs,
    cameraAfterFixedPinch: camera,
    screenshot,
  }, null, 1));
}, { viewport: { width: WIDTH, height: HEIGHT }, hasTouch: true, isMobile: true });
