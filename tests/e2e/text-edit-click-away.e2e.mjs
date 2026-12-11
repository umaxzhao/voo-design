import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const points = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const text = e.addTextAt({ x: 150, y: 150 }, "Hello");
    const rect = e.addRectAt({ x: 400, y: 150 });
    e.updateNode(rect.id, { width: 60, height: 60, fill: "#00ff00" });
    return { textId: text.id, rectId: rect.id, text: e.toScreenPoint(160, 160), rect: e.toScreenPoint(430, 180) };
  });
  await page.mouse.dblclick(points.text.x, points.text.y);
  const textarea = page.locator("textarea").first();
  await textarea.waitFor({ timeout: 10000 });
  await textarea.press("End");
  await page.keyboard.type(" world");
  const during = await textarea.inputValue();
  await page.mouse.click(points.rect.x, points.rect.y);
  await page.waitForTimeout(300);
  const after = await page.evaluate(({ textId, rectId }) => {
    const e = window.__vooEditor;
    return {
      text: e.getNode(textId)?.text,
      editing: e.getEditingTextId(),
      selected: e.getSelectedIds(),
      rectSelected: e.getSelectedIds().includes(rectId),
    };
  }, points);
  await page.evaluate(() => window.__vooEditor.undo());
  const undo = await page.evaluate((textId) => window.__vooEditor.getNode(textId)?.text, points.textId);
  console.log(JSON.stringify({ during, after, undo }));
  assert.equal(during, "Hello world");
  assert.equal(after.text, "Hello world", "clicking away commits the typed text");
  assert.equal(after.editing, null, "the text session closes");
  assert.equal(after.rectSelected, true, "the clicked layer becomes the selection");
  assert.equal(undo, "Hello", "one undo reverts the text edit");
});
