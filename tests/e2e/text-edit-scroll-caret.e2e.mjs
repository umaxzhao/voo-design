import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const textId = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of a long text layer`);
    const node = e.addTextAt({ x: 40, y: 300 }, lines.join("\n"));
    e.selectExactly([node.id]);
    e.beginTextEdit(node.id);
    return node.id;
  });
  const textarea = page.locator("textarea").first();
  await textarea.waitFor({ timeout: 10000 });
  const metrics = await page.evaluate(() => {
    const el = document.querySelector("textarea");
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    return {
      valueLength: el.value.length,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
      overflow: getComputedStyle(el).overflow,
      maxHeight: getComputedStyle(el).maxHeight,
      ancestors: (() => { const out = []; let n = el.parentElement; for (let i = 0; i < 6 && n; i += 1) { out.push({ tag: n.tagName, cls: String(n.className).slice(0, 40), h: n.clientHeight, w: n.clientWidth }); n = n.parentElement; } return out; })(),
    };
  });
  await textarea.press("Control+End");
  await page.waitForTimeout(100);
  const afterKey = await page.evaluate(() => { const el = document.querySelector("textarea"); return { scrollTop: el.scrollTop, selectionStart: el.selectionStart, length: el.value.length }; });
  const manual = await page.evaluate(() => { const el = document.querySelector("textarea"); el.scrollTop = el.scrollHeight; return el.scrollTop; });
  await page.evaluate(() => window.__vooEditor.endTextEdit(undefined));
  console.log(JSON.stringify({ metrics, afterKey, manual }));
  assert.ok(metrics.scrollHeight > metrics.clientHeight, "the long text exceeds the box");
  assert.equal(metrics.clientHeight < metrics.scrollHeight, true, "the box is capped and scrollable");
  assert.ok(manual > 0, "the textarea can scroll to the end");
});
