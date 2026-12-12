// Touch pan on the shared canvas: two-finger pan, hand-tool pan, and a
// pinch followed by a two-finger pan from a zero-origin camera. CDP touch
// events are the only way to drive the real pointer stream Playwright's mouse
// API cannot express. The shared camera is applied to the artboards layer as a
// CSS transform in multi-page mode, so that transform is the assertion target
// (the per-page engine viewport intentionally stays local).
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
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
  const setCamera = async (next) => {
    await page.evaluate(async (cameraState) => {
      const { useDesignStore } = await import("/src/store/design_store.js");
      useDesignStore.setState({ editorCamera: cameraState, pendingArtboardFitId: null });
    }, next);
    await page.waitForTimeout(300);
  };
  const twoFingerPan = async (dx, dy, steps = 5) => {
    await touch("touchStart", [{ x: centre.x - 50, y: centre.y }, { x: centre.x + 50, y: centre.y }]);
    for (let step = 1; step <= steps; step += 1) {
      await touch("touchMove", [
        { x: centre.x - 50 + (step * dx) / steps, y: centre.y + (step * dy) / steps },
        { x: centre.x + 50 + (step * dx) / steps, y: centre.y + (step * dy) / steps },
      ]);
    }
    await touch("touchEnd", []);
    await page.waitForTimeout(300);
  };
  const oneFingerDrag = async (dx, dy, steps = 5) => {
    await touch("touchStart", [{ x: centre.x, y: centre.y }]);
    for (let step = 1; step <= steps; step += 1) {
      await touch("touchMove", [{ x: centre.x + (step * dx) / steps, y: centre.y + (step * dy) / steps }]);
    }
    await touch("touchEnd", []);
    await page.waitForTimeout(300);
  };
  const assertPan = (name, before, after, dx, dy) => {
    assert.ok(Math.abs(after.panX - before.panX - dx) < 3, `${name} X: ${JSON.stringify({ before, after })}`);
    assert.ok(Math.abs(after.panY - before.panY - dy) < 3, `${name} Y: ${JSON.stringify({ before, after })}`);
  };
  const passed = [];

  // 1. Two-finger pan from an already panned camera.
  await setCamera({ zoom: 1, panX: 120, panY: 90 });
  let before = await camera();
  await twoFingerPan(40, 30);
  let after = await camera();
  assertPan("two-finger touch pan", before, after, 40, 30);
  passed.push("two-finger touch pan");

  // 2. Hand tool pan with one finger, from a zero-origin camera.
  await page.evaluate(() => window.__vooEditor.setTool("hand"));
  await setCamera({ zoom: 1, panX: 0, panY: 0 });
  before = await camera();
  await oneFingerDrag(40, 30);
  after = await camera();
  assertPan("hand-tool touch pan", before, after, 40, 30);
  passed.push("hand-tool touch pan");
  await page.evaluate(() => window.__vooEditor.setTool("select"));

  // 3. Pinch to zoom, then two-finger pan from the resulting camera.
  await setCamera({ zoom: 0.5, panX: 0, panY: 0 });
  await touch("touchStart", [{ x: centre.x - 30, y: centre.y }, { x: centre.x + 30, y: centre.y }]);
  for (let step = 1; step <= 6; step += 1) {
    await touch("touchMove", [
      { x: centre.x - 30 - step * 12, y: centre.y },
      { x: centre.x + 30 + step * 12, y: centre.y },
    ]);
  }
  await touch("touchEnd", []);
  await page.waitForTimeout(300);
  before = await camera();
  await twoFingerPan(40, 30);
  after = await camera();
  assertPan("pinch then two-finger pan", before, after, 40, 30);
  passed.push("pinch then two-finger pan");

  console.log(JSON.stringify({ passed }));
}, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
