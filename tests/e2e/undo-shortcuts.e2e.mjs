import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const id = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addRectAt({ x: 100, y: 100 });
    e.updateNode(node.id, { width: 40, height: 40 });
    e.selectExactly([node.id]);
    e.moveNodesBy([node.id], 25, 0);
    return node.id;
  });
  const x = () => page.evaluate((nodeId) => window.__vooEditor.getNode(nodeId).x, id);
  const start = await x();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(150);
  const ctrlUndo = await x();
  await page.keyboard.press("Control+Shift+z");
  await page.waitForTimeout(150);
  const ctrlRedo = await x();
  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(150);
  const metaUndo = await x();
  await page.keyboard.press("Meta+Shift+z");
  await page.waitForTimeout(150);
  const metaRedo = await x();
  // The layers list is a sidebar region: Ctrl/Meta combos must still pass.
  await page.locator("[data-layers-list]").focus();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(150);
  const fromListUndo = await x();
  console.log(JSON.stringify({ start, ctrlUndo, ctrlRedo, metaUndo, metaRedo, fromListUndo }));
  assert.equal(ctrlUndo, 100, "Ctrl+Z undoes");
  assert.equal(ctrlRedo, start, "Ctrl+Shift+Z redoes");
  assert.equal(metaUndo, 100, "Cmd+Z undoes");
  assert.equal(metaRedo, start, "Cmd+Shift+Z redoes");
  assert.equal(fromListUndo, 100, "Ctrl+Z passes through the layers sidebar");
});
