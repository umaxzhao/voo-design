import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");

    // A: leaving the editor, then undo -> text step, then the canvas step.
    const nodeA = e.addRectAt({ x: 100, y: 100 });
    e.updateNode(nodeA.id, { width: 50, height: 50 });
    const textA = e.addTextAt({ x: 100, y: 200 }, "hello");
    const aBefore = e.getNode(nodeA.id).x;
    e.selectExactly([nodeA.id]);
    e.moveNodesBy([nodeA.id], 20, 10);
    const aMoved = e.getNode(nodeA.id).x;
    const entriesBefore = e.getHistoryEntries().length;
    e.beginTextEdit(textA.id);
    e.updateTextEdit("hello world");
    e.updateTextEdit("hello world!");
    const entriesWhileEditing = e.getHistoryEntries().length;
    e.endTextEdit("hello world!");
    const aTextAfterEdit = e.getNode(textA.id).text;
    await e.undo();
    const aTextAfterUndo = e.getNode(textA.id).text;
    const aCanvasAfterTextUndo = e.getNode(nodeA.id).x;
    await e.undo();
    const aCanvasAfterSecondUndo = e.getNode(nodeA.id).x;
    await e.redo();
    await e.redo();
    const aTextAfterRedo = e.getNode(textA.id).text;
    const aCanvasAfterRedo = e.getNode(nodeA.id).x;

    // B: a canvas undo while the text editor is still open.
    const nodeB = e.addRectAt({ x: 300, y: 100 });
    e.updateNode(nodeB.id, { width: 50, height: 50 });
    const textB = e.addTextAt({ x: 300, y: 200 }, "base");
    const bBefore = e.getNode(nodeB.id).x;
    e.selectExactly([nodeB.id]);
    e.moveNodesBy([nodeB.id], 15, 0);
    const bMoved = e.getNode(nodeB.id).x;
    e.beginTextEdit(textB.id);
    e.updateTextEdit("changed");
    await e.undo();
    const bAfterUndo = {
      x: e.getNode(nodeB.id).x,
      textPresent: Boolean(e.getNode(textB.id)),
      canRedo: e.canRedo(),
      editing: e.getEditingTextId(),
    };
    await e.redo();
    const bAfterRedo = {
      x: e.getNode(nodeB.id).x,
      text: e.getNode(textB.id)?.text,
      canRedo: e.canRedo(),
    };
    e.endTextEdit(undefined);
    const bAfterEnd = { x: e.getNode(nodeB.id).x, text: e.getNode(textB.id)?.text };

    return {
      aBefore, aMoved, entriesBefore, entriesWhileEditing,
      aTextAfterEdit, aTextAfterUndo, aCanvasAfterTextUndo, aCanvasAfterSecondUndo,
      aTextAfterRedo, aCanvasAfterRedo,
      bBefore, bMoved, bAfterUndo, bAfterRedo, bAfterEnd,
    };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.entriesWhileEditing, result.entriesBefore, "typing must not push history entries");
  assert.equal(result.aTextAfterEdit, "hello world!");
  assert.equal(result.aTextAfterUndo, "hello", "one undo reverts the whole text edit");
  assert.equal(result.aCanvasAfterTextUndo, result.aMoved, "the canvas move survives the text undo");
  assert.equal(result.aCanvasAfterSecondUndo, result.aBefore, "the next undo reverts the canvas move");
  assert.equal(result.aTextAfterRedo, "hello world!");
  assert.equal(result.aCanvasAfterRedo, result.aMoved);
  assert.equal(result.bAfterUndo.x, result.bBefore, "undo while editing still reverts the canvas step");
  assert.equal(result.bAfterUndo.canRedo, true, "undo while editing leaves redo available");
  assert.equal(result.bAfterUndo.editing, null);
  assert.equal(result.bAfterRedo.x, result.bMoved, "redo restores the canvas step");
  assert.equal(result.bAfterRedo.text, "base", "the uncommitted text edit is discarded");
  assert.equal(result.bAfterEnd.x, result.bMoved);
});
