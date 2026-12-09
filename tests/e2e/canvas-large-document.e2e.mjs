// 5000-layer regression for the free-canvas hit plane: a handle drag must not
// rebuild the hit path per frame, the release must refresh it, and the next
// drag must still hit the handle. Long tasks and input latency are budgeted.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { DRAG_CAMERA, setSharedCamera } from "./editor-camera-driver.mjs";

const LAYERS = 5000;

const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
  return { n: values.length, p50: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), max: +(sorted.at(-1) ?? 0).toFixed(1) };
};

await withEditorBrowser(async ({ page }) => {
  await page.evaluate((LAYERS) => {
    const editor = window.__vooEditor;
    const nodes = [];
    for (let i = 0; i < LAYERS; i += 1) nodes.push({ id: `perf-${i}`, kind: "rect", visible: true,
      x: (i % 25) * 90 + 40, y: Math.floor(i / 25) * 70 + 40, width: 60, height: 44, fill: "#8a8a8a" });
    editor.setDoc({ ...editor.getDocument(), width: 2400, height: 1400, isCanvasRoot: true, nodes });
    editor.setTool("select");
    editor.selectExactly(["perf-157"]);
  }, LAYERS);
  await setSharedCamera(page, DRAG_CAMERA);

  const corner = await page.evaluate(() => {
    const editor = window.__vooEditor, node = editor.getNode("perf-157"), viewport = editor.getViewport();
    const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    return {
      x: board.left + (node.x + node.width) * viewport.zoom + (viewport.panX || 0),
      y: board.top + (node.y + node.height) * viewport.zoom + (viewport.panY || 0),
    };
  });

  await page.evaluate(() => {
    window.__largePerf = { frames: [], long: [], latencies: [], recording: true, last: 0 };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__largePerf.long.push(entry.duration);
    }).observe({ type: "longtask" });
    window.addEventListener("pointermove", () => {
      if (!window.__largePerf.recording) return;
      const start = performance.now();
      requestAnimationFrame(() => window.__largePerf.latencies.push(performance.now() - start));
    }, true);
    const tick = (time) => {
      if (!window.__largePerf.recording) return;
      if (window.__largePerf.last && time > window.__largePerf.last) window.__largePerf.frames.push(time - window.__largePerf.last);
      window.__largePerf.last = time;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  // Start counting after the press: hover/setup paints are not drag frames.
  await page.evaluate(() => { window.__vooTestHitPathRebuilds = 0; });
  await page.mouse.move(corner.x + 20, corner.y + 18, { steps: 12 });
  assert.equal(await page.evaluate(() => window.__vooTestHitPathRebuilds), 0,
    "the hit path must not rebuild while the pointer is held");
  await page.mouse.move(corner.x + 40, corner.y + 35, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);

  const measured = await page.evaluate(() => {
    window.__largePerf.recording = false;
    return {
      rebuildsAfterRelease: window.__vooTestHitPathRebuilds,
      frames: window.__largePerf.frames.slice(),
      long: window.__largePerf.long.slice(),
      latencies: window.__largePerf.latencies.slice(),
      editorAlive: Boolean(window.__vooEditor),
    };
  });
  assert.ok(measured.rebuildsAfterRelease > 0, "the hit path refreshes on release");
  assert.equal(measured.editorAlive, true, "the editor survives the drag");
  const long = stats(measured.long);
  const latency = stats(measured.latencies);
  assert.equal(measured.long.filter((duration) => duration >= 100).length, 0,
    `no long task over 100ms: ${JSON.stringify(long)}`);
  assert.ok(latency.p95 <= 50, `event-to-frame p95 budget: ${JSON.stringify(latency)}`);
  assert.ok(latency.max <= 150, `event-to-frame max budget: ${JSON.stringify(latency)}`);

  // The refreshed plane still hits the handle on the next drag.
  const resized = await page.evaluate(() => {
    const node = window.__vooEditor.getNode("perf-157");
    return { width: node.width, height: node.height };
  });
  const nextCorner = await page.evaluate(({ width, height }) => {
    const editor = window.__vooEditor, node = editor.getNode("perf-157"), viewport = editor.getViewport();
    const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    return {
      x: board.left + (node.x + width + 3) * viewport.zoom + (viewport.panX || 0),
      y: board.top + (node.y + height + 3) * viewport.zoom + (viewport.panY || 0),
    };
  }, resized);
  await page.evaluate(() => window.__vooEditor.selectExactly(["perf-157"]));
  await page.waitForTimeout(250);
  await page.mouse.move(nextCorner.x, nextCorner.y);
  await page.mouse.down();
  await page.mouse.move(nextCorner.x + 30, nextCorner.y + 20, { steps: 10 });
  await page.mouse.up();
  const afterWidth = await page.evaluate(() => window.__vooEditor.getNode("perf-157").width);
  assert.ok(afterWidth > resized.width, `second drag hits the handle: ${resized.width} -> ${afterWidth}`);

  console.log(JSON.stringify({
    layers: LAYERS,
    hitPath: { duringDrag: 0, rebuildsAfterRelease: measured.rebuildsAfterRelease },
    frames: stats(measured.frames),
    longTasks: long,
    eventToFrame: latency,
    secondHandle: { beforeWidth: +resized.width.toFixed(1), afterWidth: +afterWidth.toFixed(1) },
    editorAlive: true,
  }));
});
