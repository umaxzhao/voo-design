import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const start = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addRectAt({ x: 100, y: 100 });
    e.updateNode(node.id, { width: 50, height: 50, fill: "#00ff00" });
    e.selectExactly([node.id]);
    e.setViewport({ zoom: 1, panX: 300, panY: 200 });
    const from = e.toScreenPoint(125, 125);
    const to = e.toScreenPoint(-200, -150);
    return { id: node.id, from, to };
  });
  await page.mouse.move(start.from.x, start.from.y);
  await page.mouse.down();
  await page.mouse.move(start.to.x, start.to.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = await page.evaluate((id) => {
    const e = window.__vooEditor;
    const n = e.getNode(id);
    return { x: Math.round(n.x), y: Math.round(n.y), exported: Boolean(e.exportSelectionPng([id])?.dataUrl) };
  }, start.id);
  await page.evaluate(() => window.__vooEditor.undo());
  const undo = await page.evaluate((id) => { const n = window.__vooEditor.getNode(id); return [Math.round(n.x), Math.round(n.y)]; }, start.id);
  console.log(JSON.stringify({ after, undo }));
  assert.ok(after.x < 0 && after.y < 0, "the layer is allowed outside the canvas");
  assert.equal(after.exported, true, "an off-canvas layer still exports");
  assert.deepEqual(undo, [100, 100], "undo restores the on-canvas position");
});
