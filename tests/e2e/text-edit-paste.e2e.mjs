import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addTextAt({ x: 120, y: 120 }, "start");
    e.selectExactly([node.id]);
    e.beginTextEdit(node.id);
  });
  const textarea = page.locator("textarea").first();
  await textarea.waitFor({ timeout: 10000 });
  await textarea.focus();
  await textarea.press("End");

  await page.evaluate(() => navigator.clipboard.writeText("first\nsecond\nthird"));
  await page.keyboard.press("Meta+V");
  await page.waitForTimeout(200);
  const multiline = await textarea.inputValue();

  await page.evaluate(async () => {
    const item = new ClipboardItem({
      "text/plain": new Blob(["bold\nnext"], { type: "text/plain" }),
      "text/html": new Blob(["<b>bold</b><br>next"], { type: "text/html" }),
    });
    await navigator.clipboard.write([item]);
  });
  await page.keyboard.press("Meta+V");
  await page.waitForTimeout(200);
  const rich = await textarea.inputValue();
  const nodeText = await page.evaluate(() => {
    const e = window.__vooEditor;
    return e.getNode(e.getEditingTextId())?.text;
  });
  await page.evaluate(() => window.__vooEditor.endTextEdit(undefined));
  console.log(JSON.stringify({ multiline, rich, nodeText }));
  assert.ok(multiline.includes("\n"), "pasted line breaks survive");
  assert.ok(multiline.includes("first") && multiline.includes("second") && multiline.includes("third"));
  assert.ok(rich.includes("bold\nnext"), "rich text flattens to its plain text with breaks");
  assert.ok(!rich.includes("<b>"), "HTML markup is not inserted literally");
  assert.equal(nodeText, rich, "the document follows the textarea");
});
