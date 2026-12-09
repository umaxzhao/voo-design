// The 36px handle threshold is shared by painting and hit testing: an
// invisible corner must not resize, while the boundary itself and larger
// spans keep working.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { DRAG_CAMERA, setSharedCamera } from "./editor-camera-driver.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 1000, height: 700, nodes: [
      { id: "boundary", kind: "rect", visible: true, x: 300, y: 300, width: 36, height: 36, fill: "#ff0000" },
    ] });
    editor.setTool("select");
  });
  await setSharedCamera(page, DRAG_CAMERA);
  const corner = (dx, dy) => page.evaluate(({ dx, dy }) => {
    const editor = window.__vooEditor, node = editor.getNode("boundary"), viewport = editor.getViewport();
    const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    return {
      x: board.left + (node.x + dx) * viewport.zoom + (viewport.panX || 0),
      y: board.top + (node.y + dy) * viewport.zoom + (viewport.panY || 0),
    };
  }, { dx, dy });
  const results = {};
  for (const span of [35, 35.9, 36, 40]) {
    await page.evaluate((span) => {
      const editor = window.__vooEditor;
      editor.updateNode("boundary", { x: 300, y: 300, width: span, height: span });
      editor.selectExactly(["boundary"]);
    }, span);
    await page.waitForTimeout(150);
    const point = await corner(span + 3, span + 3);
    await page.mouse.move(point.x, point.y); await page.mouse.down();
    await page.mouse.move(point.x + 12, point.y + 12, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(150);
    const width = await page.evaluate(() => window.__vooEditor.getNode("boundary").width);
    results[span] = width;
    if (span < 36) assert.ok(Math.abs(width - span) < 0.001, `${span}px must not resize: ${width}`);
    else assert.ok(width > span, `${span}px keeps handles: ${width}`);
  }
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor)), true);
  console.log(JSON.stringify({ passed: ["35", "35.9", "36", "40"], results }));
});
