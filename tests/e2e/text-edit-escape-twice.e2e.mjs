import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const point = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const text = e.addTextAt({ x: 150, y: 150 }, "Hello");
    e.selectExactly([text.id]);
    return { id: text.id, p: e.toScreenPoint(160, 160) };
  });
  await page.mouse.dblclick(point.p.x, point.p.y);
  const textarea = page.locator("textarea").first();
  await textarea.waitFor({ timeout: 10000 });
  await textarea.press("End");
  await page.keyboard.type(" there");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const first = await page.evaluate((id) => {
    const e = window.__vooEditor;
    return { text: e.getNode(id)?.text, editing: e.getEditingTextId(), selected: e.getSelectedIds() };
  }, point.id);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const second = await page.evaluate(() => {
    const e = window.__vooEditor;
    return { editing: e.getEditingTextId(), selected: e.getSelectedIds() };
  });
  console.log(JSON.stringify({ first, second }));
  assert.equal(first.text, "Hello there");
  assert.equal(first.editing, null, "the first Escape closes the editor");
  assert.deepEqual(first.selected, [point.id], "the first Escape keeps the selection");
  assert.deepEqual(second.selected, [], "the second Escape clears the selection");
});
