import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const TEXT = "Hello 世界 world\n\nSecond paragraph 你好";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate((text) => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addTextAt({ x: 120, y: 120 }, text);
    e.selectExactly([node.id]);
    e.beginTextEdit(node.id);
  }, TEXT);
  const textarea = page.locator("textarea").first();
  await textarea.waitFor({ timeout: 10000 });
  const box = await textarea.boundingBox();
  const read = () => textarea.evaluate((el) => ({
    start: el.selectionStart, end: el.selectionEnd,
    selected: el.value.slice(el.selectionStart, el.selectionEnd),
  }));
  const x = box.x + 40;
  const firstLineY = box.y + 10;
  await page.mouse.dblclick(x, firstLineY);
  const word = await read();
  await page.mouse.click(x, firstLineY, { clickCount: 3 });
  const paragraph = await read();
  const value = await textarea.inputValue();
  await page.evaluate(() => window.__vooEditor.endTextEdit(undefined));
  console.log(JSON.stringify({ word, paragraph, value }));
  assert.ok(word.selected.trim().length > 0, "double-click selects a word");
  assert.ok(TEXT.slice(0, TEXT.indexOf("\n")).includes(word.selected.trim()), "the word comes from the first paragraph");
  assert.ok(paragraph.selected.includes("Hello"), "triple-click selects the first paragraph");
  assert.ok(!paragraph.selected.includes("Second"), "triple-click stops at the paragraph break");
  assert.equal(value, TEXT, "selection does not change the text");
});
