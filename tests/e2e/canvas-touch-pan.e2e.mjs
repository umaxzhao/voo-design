// Two-finger touch pan on the shared canvas. CDP touch events are the only
// way to drive the real pointer stream Playwright's mouse API cannot express.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 120, panY: 90 }, pendingArtboardFitId: null });
  });
  await page.waitForTimeout(300);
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
    return { panX: matrix.m41, panY: matrix.m42 };
  });
  const before = await camera();
  await touch("touchStart", [{ x: centre.x - 50, y: centre.y }, { x: centre.x + 50, y: centre.y }]);
  for (let step = 1; step <= 5; step += 1) {
    await touch("touchMove", [
      { x: centre.x - 50 + step * 8, y: centre.y + step * 6 },
      { x: centre.x + 50 + step * 8, y: centre.y + step * 6 },
    ]);
  }
  await touch("touchEnd", []);
  await page.waitForTimeout(300);
  const after = await camera();
  assert.ok(Math.abs(after.panX - before.panX - 40) < 3, `touch pan X: ${JSON.stringify({ before, after })}`);
  assert.ok(Math.abs(after.panY - before.panY - 30) < 3, `touch pan Y: ${JSON.stringify({ before, after })}`);
  console.log(JSON.stringify({ passed: ["two-finger touch pan"], before, after }));
}, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
