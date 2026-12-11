import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const start = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addRectAt({ x: 120, y: 120 });
    e.updateNode(node.id, { width: 60, height: 60, fill: "#00ff00" });
    e.selectExactly([node.id]);
    const p = e.toScreenPoint(node.x + 30, node.y + 30);
    return { id: node.id, x: p.x, y: p.y, count: e.getDocument().nodes.length };
  });
  await page.keyboard.down("Alt");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 25, start.y + 20, { steps: 5 });
  await page.mouse.move(start.x + 50, start.y + 40, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await page.waitForTimeout(300);
  const afterDrag = await page.evaluate((sourceId) => {
    const e = window.__vooEditor;
    const nodes = e.getDocument().nodes;
    const source = nodes.find((n) => n.id === sourceId);
    const copy = nodes.find((n) => n.id !== sourceId);
    return { count: nodes.length, source: [source.x, source.y], copy: copy ? [copy.x, copy.y] : null, selected: e.getSelectedIds() };
  }, start.id);
  await page.evaluate(() => window.__vooEditor.undo());
  const afterUndo = await page.evaluate((sourceId) => {
    const e = window.__vooEditor;
    const nodes = e.getDocument().nodes;
    return { count: nodes.length, source: [nodes[0].x, nodes[0].y], hasSource: nodes.some((n) => n.id === sourceId) };
  }, start.id);
  await page.evaluate(() => window.__vooEditor.redo());
  const afterRedo = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);
  console.log(JSON.stringify({ start, afterDrag, afterUndo, afterRedo }));
  assert.equal(afterDrag.count, start.count + 1, "Alt-drag creates one copy");
  assert.notDeepEqual(afterDrag.copy, afterDrag.source, "the copy moved");
  assert.equal(afterUndo.count, start.count, "one undo removes the copy and the move");
  assert.deepEqual(afterUndo.source, [120, 120], "the source returns to its origin");
  assert.equal(afterRedo, afterDrag.count);
});
