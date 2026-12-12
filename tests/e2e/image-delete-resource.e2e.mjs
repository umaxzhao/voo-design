import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const canvas = document.createElement("canvas");
    canvas.width = 8; canvas.height = 8;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#00ff00"; ctx.fillRect(0, 0, 8, 8);
    const node = await e.insertImage(canvas.toDataURL("image/png"), { x: 40, y: 40 });
    const id = node.id;
    const imageId = e.getNode(id).imageId ?? null;
    const before = Boolean(e.exportSelectionPng([id])?.dataUrl);

    e.selectExactly([id]);
    e.deleteSelected();
    const afterDelete = Boolean(e.getNode(id));

    await e.undo();
    const restored = Boolean(e.getNode(id));
    const restoredImageId = e.getNode(id)?.imageId ?? null;
    const afterUndoExport = Boolean(e.exportSelectionPng([id])?.dataUrl);

    await e.redo();
    const afterRedo = Boolean(e.getNode(id));
    await e.undo();
    const secondUndo = Boolean(e.exportSelectionPng([id])?.dataUrl);
    return { id, imageId, before, afterDelete, restored, restoredImageId, afterUndoExport, afterRedo, secondUndo };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.before, true);
  assert.equal(result.afterDelete, false);
  assert.equal(result.restored, true, "undo restores the image node");
  assert.equal(result.restoredImageId, result.imageId, "the image reference survives");
  assert.equal(result.afterUndoExport, true, "the bitmap is available after undo");
  assert.equal(result.afterRedo, false);
  assert.equal(result.secondUndo, true, "a second undo/redo cycle keeps the bitmap");
});
