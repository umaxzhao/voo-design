// Batch vectorize in the real editor: three image layers selected, live
// n/total progress, cancel mid-queue, then a complete run with a summary.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  // Record every region hint so the queue's progress and final summary can be
  // asserted even though the menu closes as soon as tracing starts.
  await page.evaluate(() => {
    const engine = window.__vooEditor;
    window.__hintLog = [];
    const original = engine.setRegionHint.bind(engine);
    engine.setRegionHint = (next, tone) => {
      if (next) window.__hintLog.push(String(next));
      return original(next, tone);
    };
  });

  const ids = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const makeImage = (size, density) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, size, size);
      context.strokeStyle = "#000000";
      context.lineWidth = Math.max(2, size / 128);
      for (let i = 0; i < density; i += 1) {
        context.beginPath();
        context.moveTo((i * 37) % size, (i * 53) % size);
        context.bezierCurveTo(
          (i * 71) % size, (i * 19) % size,
          (i * 29) % size, (i * 97) % size,
          (i * 83) % size, (i * 61) % size,
        );
        context.stroke();
      }
      return canvas.toDataURL();
    };
    const created = [];
    // The middle layer is deliberately large so there is time to cancel while
    // it is the in-flight layer (progress 2/3).
    for (const [index, [size, density]] of [[256, 12], [1024, 60], [256, 12]].entries()) {
      const node = await engine.insertImage(makeImage(size, density), { x: 40 + index * 1100, y: 40 });
      engine.updateNode(node.id, { width: size, height: size });
      created.push(node.id);
    }
    engine.selectExactly(created);
    return created;
  });
  assert.equal(ids.length, 3);

  const openMore = async () => {
    await page.locator('[data-testid="editor-taskbar-more"]:visible').first().click();
    return page.getByTestId("editor-taskbar-more-menu");
  };
  const startVectorize = async () => {
    const menu = await openMore();
    await menu.getByTestId("editor-taskbar-ai-vectorize").click();
  };
  const cancelVectorize = async () => {
    const menu = await openMore();
    await menu.getByTestId("editor-taskbar-vectorize-cancel").click();
  };
  const stableDoc = () => page.waitForFunction(() => {
    const count = window.__vooEditor.getDocument().nodes.length;
    const now = Date.now();
    if (window.__lastNodeCount !== count) {
      window.__lastNodeCount = count;
      window.__lastNodeChange = now;
      return false;
    }
    return now - (window.__lastNodeChange ?? now) > 1200;
  }, null, { timeout: 120000, polling: 250 });

  await startVectorize();
  await page.waitForFunction(() => /2\/3/.test(window.__vooEditor.getRegionHint() ?? ""), null, { timeout: 60000 });

  await cancelVectorize();
  await page.waitForFunction(() => /cancelled/.test(window.__vooEditor.getRegionHint() ?? ""), null, { timeout: 30000 });
  await stableDoc();
  const cancelledHints = await page.evaluate(() => window.__hintLog.slice());
  assert.ok(cancelledHints.some((hint) => /\d\/3/.test(hint)), "progress must be visible");
  assert.ok(!cancelledHints.some((hint) => /3\/3/.test(hint)), "the queue must stop before layer 3");

  // A fresh run to completion reports the batch summary.
  await page.evaluate((imageIds) => window.__vooEditor.selectExactly(imageIds), ids);
  await startVectorize();
  await page.waitForFunction(
    () => /succeeded.*failed|成功.*失败/.test(window.__vooEditor.getRegionHint() ?? ""),
    null,
    { timeout: 180000 },
  );
  const summary = await page.evaluate(() => window.__vooEditor.getRegionHint());
  assert.match(summary, /3 succeeded, 0 failed|成功 3 个，失败 0 个/);

  // Time a 2048px source through the same tracer.
  const timing = await page.evaluate(async () => {
    const { traceBitmapToCenterlines } = await import("/src/canvas/agent/image_centerline_trace.js");
    const size = 2048;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i += 1) {
      const x = i % size;
      const y = Math.floor(i / size);
      const ink = y % 64 < 8 || x % 96 < 8 ? 0 : 255;
      data.set([ink, ink, ink, 255], i * 4);
    }
    const started = performance.now();
    const result = traceBitmapToCenterlines({ data, width: size, height: size }, { detail: 6 });
    return { ms: Math.round(performance.now() - started), paths: result.paths.length };
  });
  assert.ok(timing.ms < 120000, "2048px trace must finish in a bounded time");
  console.log(JSON.stringify({
    passed: ["3-image batch", "n/total progress", "cancel stops the queue", "completion summary"],
    summary,
    timing2048: timing,
  }));
});
