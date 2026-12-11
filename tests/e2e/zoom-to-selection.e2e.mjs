import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 1200, height: 800, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "target", name: "Target" },
    ] });
    e.selectExactly(["target"]);
  });
  await page.waitForTimeout(200);
  const result = await page.evaluate(() => {
    let focusRect = null;
    window.addEventListener("voo:focus-canvas-rect", (event) => { focusRect = event.detail; }, { once: true });
    try { window.__vooEditor.zoomToSelection(); return { ok: true, focusRect }; } catch (error) { return { ok: false, error: String(error) }; }
  });
  console.log(JSON.stringify(result));
  assert.equal(result.ok, true, JSON.stringify(result));
assert.deepEqual(result.focusRect, { x: 100, y: 100, width: 80, height: 60 });
});
