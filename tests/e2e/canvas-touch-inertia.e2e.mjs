// Two-finger pan inertia: release keeps moving, velocity decays, a new touch
// cancels the glide and a pointer cancel never flings. Real CDP touch events.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const e = window.__vooEditor;
    const nodes = [];
    for (let i = 0; i < 2000; i += 1) nodes.push({ id: `perf-${i}`, kind: "rect", visible: true,
      x: (i % 25) * 90 + 40, y: Math.floor(i / 25) * 70 + 40, width: 60, height: 44, fill: "#8a8a8a" });
    e.setDoc({ ...e.getDocument(), width: 2400, height: 1400, isCanvasRoot: true, nodes });
    e.setTool("hand");
  });
  await page.waitForTimeout(400);
  const client = await page.context().newCDPSession(page);
  const centre = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    return { x: stage.left + stage.width / 2, y: stage.top + stage.height / 2 };
  });
  const touch = (type, points) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, index) => ({ x: point.x, y: point.y, id: index + 1 })),
  });
  const camera = () => page.evaluate(() => {
    const layer = document.querySelector('[data-testid="editor-artboards-layer"]');
    const matrix = new DOMMatrixReadOnly(getComputedStyle(layer).transform);
    return { x: matrix.m41, y: matrix.m42 };
  });
  const fastPan = async () => {
    await touch("touchStart", [{ x: centre.x - 50, y: centre.y }, { x: centre.x + 50, y: centre.y }]);
    for (let step = 1; step <= 6; step += 1) {
      await touch("touchMove", [{ x: centre.x - 50 + step * 16, y: centre.y }, { x: centre.x + 50 + step * 16, y: centre.y }]);
    }
    await touch("touchEnd", []);
  };

  // Release keeps moving, then decays.
  await fastPan();
  const released = await camera();
  await page.waitForTimeout(100);
  const first = await camera();
  await page.waitForTimeout(120);
  const second = await camera();
  const firstDelta = Math.hypot(first.x - released.x, first.y - released.y);
  const secondDelta = Math.hypot(second.x - first.x, second.y - first.y);
  assert.ok(firstDelta > 3, `release must glide: ${JSON.stringify({ released, first, firstDelta })}`);
  assert.ok(secondDelta < firstDelta, `velocity must decay: ${JSON.stringify({ firstDelta, secondDelta })}`);

  // A new two-finger touch stops the glide.
  await fastPan();
  await touch("touchStart", [{ x: centre.x - 50, y: centre.y }, { x: centre.x + 50, y: centre.y }]);
  await page.waitForTimeout(80);
  const stopped = await camera();
  await page.waitForTimeout(150);
  const afterStop = await camera();
  assert.ok(Math.hypot(afterStop.x - stopped.x, afterStop.y - stopped.y) < 1,
    `new gesture must cancel inertia: ${JSON.stringify({ stopped, afterStop })}`);
  await touch("touchEnd", []);

  // Pointer cancel must not fling: cancel an active two-finger gesture.
  await touch("touchStart", [{ x: centre.x - 50, y: centre.y }, { x: centre.x + 50, y: centre.y }]);
  for (let step = 1; step <= 5; step += 1) {
    await touch("touchMove", [{ x: centre.x - 50 + step * 16, y: centre.y }, { x: centre.x + 50 + step * 16, y: centre.y }]);
  }
  await touch("touchCancel", []);
  await page.waitForTimeout(60);
  const cancelled = await camera();
  await page.waitForTimeout(200);
  const afterCancel = await camera();
  assert.ok(Math.hypot(afterCancel.x - cancelled.x, afterCancel.y - cancelled.y) < 1,
    `cancel must not fling: ${JSON.stringify({ cancelled, afterCancel })}`);

  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true);
  console.log(JSON.stringify({ passed: ["release glides", "velocity decays", "new touch cancels", "cancel does not fling"], firstDelta: +firstDelta.toFixed(1), secondDelta: +secondDelta.toFixed(1) }));
}, { hasTouch: true });
