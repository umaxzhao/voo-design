// Multi-line editing and one-step undo: newline, select-all, large CJK paste,
// then a single undo back to the text before the edit session.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createTextNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), width: 600, height: 400, isCanvasRoot: true, nodes: [
      { ...createTextNode({ x: 80, y: 80, text: "original", fontSize: 24, fill: "#ffffff" }), id: "title", name: "title" },
    ] });
    e.selectExactly([]);
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 400, panY: 200 }, pendingArtboardFitId: null });
  });
  await page.waitForTimeout(300);
  const at = await page.evaluate(() => {
    const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    const doc = window.__vooEditor.getDocument();
    const node = window.__vooEditor.getNode("title");
    return { x: board.left + (node.x + node.width / 2) * board.width / doc.width, y: board.top + (node.y + node.height / 2) * board.height / doc.height };
  });
  await page.mouse.dblclick(at.x, at.y);
  const textarea = page.locator('textarea[aria-label="title"]');
  await textarea.waitFor({ state: "visible" });
  await textarea.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("第二行");
  await page.waitForTimeout(100);
  const multiline = await page.evaluate(() => window.__vooEditor.getNode("title").text);
  assert.ok(multiline.includes("\n"), `newline kept: ${JSON.stringify(multiline)}`);
  assert.ok(multiline.endsWith("第二行"), multiline);

  await page.keyboard.press("ControlOrMeta+a");
  const pasted = "这是一段很长的中文文本，用来验证全选粘贴不会逐字进入历史记录。";
  await page.keyboard.insertText(pasted);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__vooEditor.getNode("title").text), pasted);

  await textarea.press("Escape");
  await page.waitForTimeout(200);
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);
  const undone = await page.evaluate(() => window.__vooEditor.getNode("title").text);
  assert.equal(undone, "original", `one undo returns to the pre-edit text: ${JSON.stringify(undone)}`);
  await page.keyboard.press("Control+Shift+z");
  await page.waitForTimeout(200);
  const redone = await page.evaluate(() => window.__vooEditor.getNode("title").text);
  assert.equal(redone, pasted);
  console.log(JSON.stringify({ passed: ["newline", "select all paste", "one-step undo", "redo"], multilineLength: multiline.length, pastedLength: pasted.length }));
});
