import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addRectAt({ x: 60, y: 60 });
    e.updateNode(node.id, { width: 40, height: 40, prompt: "original" });
    const prompt = () => e.getNode(node.id)?.prompt ?? null;
    e.updateNode(node.id, { prompt: "first note" });
    const edited = prompt();
    await e.undo();
    const undo = prompt();
    await e.redo();
    const redo = prompt();
    e.updateNode(node.id, { prompt: "" });
    const cleared = prompt();
    await e.undo();
    const clearUndo = prompt();
    return { edited, undo, redo, cleared, clearUndo };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.edited, "first note");
  assert.equal(result.undo, "original", "one undo restores the previous note");
  assert.equal(result.redo, "first note");
  assert.equal(result.cleared, "");
  assert.equal(result.clearUndo, "first note", "clearing is undoable too");
});
