import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const MIXED = "Hello 世界 world 你好";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate((text) => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addTextAt({ x: 120, y: 120 }, text);
    e.selectExactly([node.id]);
    e.beginTextEdit(node.id);
  }, MIXED);
  const textarea = page.locator("textarea").first();
  await textarea.waitFor({ timeout: 10000 });
  const read = () => textarea.evaluate((el) => ({ start: el.selectionStart, end: el.selectionEnd, value: el.value }));
  await textarea.evaluate((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); });
  const atEnd = await read();
  await page.keyboard.press("Home");
  const home = await read();
  await page.keyboard.press("End");
  const end = await read();
  await page.keyboard.press("Control+ArrowLeft");
  const ctrlWord = await read();
  await textarea.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
  await page.keyboard.press("Alt+ArrowLeft");
  const altWord = await read();
  await textarea.evaluate((el) => el.setSelectionRange(8, 8));
  await page.evaluate(() => window.__vooEditor.setViewport({ zoom: 0.75, panX: 40, panY: 20 }));
  await page.waitForTimeout(200);
  const afterViewport = await read();
  await page.keyboard.press("Shift+End");
  const shiftEnd = await read();
  await page.evaluate(() => window.__vooEditor.endTextEdit(undefined));
  console.log(JSON.stringify({ atEnd, home, end, ctrlWord, altWord, afterViewport, shiftEnd }));
  assert.equal(atEnd.value, MIXED);
  assert.equal(home.start, 0, "Home goes to the line start");
  assert.equal(end.start, MIXED.length, "End goes to the line end");
  // macOS: Ctrl+Left is line start; Option+Left is the word motion.
  assert.equal(ctrlWord.start, 0, "Ctrl+Left follows the platform (line start on macOS)");
  assert.ok(altWord.start > 0 && altWord.start < MIXED.length, "Option+Left moves by a word");
  assert.equal(afterViewport.start, 8, "a viewport change keeps the caret");
  assert.equal(afterViewport.end, 8, "a viewport change keeps the selection");
  assert.deepEqual([shiftEnd.start, shiftEnd.end], [8, MIXED.length], "Shift+End selects to the end");
});
