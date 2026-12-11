import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    const count = () => e.getDocument().nodes.length;
    const before = count();
    let badError = null;
    try {
      await e.insertImage("data:image/png;base64,bm90LWFuLWltYWdl");
    } catch (error) {
      badError = String(error?.message ?? error);
    }
    const afterBad = count();
    const canvas = document.createElement("canvas");
    canvas.width = 2; canvas.height = 2;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ff0000"; ctx.fillRect(0, 0, 2, 2);
    const valid = canvas.toDataURL("image/png");
    const inserted = await e.insertImage(valid, { x: 50, y: 50 });
    const afterGood = count();
    await e.undo();
    const afterUndo = count();
    await e.redo();
    const afterRedo = count();
    return { before, badError, afterBad, insertedId: inserted?.id ?? null, afterGood, afterUndo, afterRedo };
  });
  console.log(JSON.stringify(result));
  assert.ok(result.badError, "a broken image reports an error");
  assert.equal(result.afterBad, result.before, "a broken image leaves the document unchanged");
  assert.ok(result.insertedId, "a valid image inserts");
  assert.equal(result.afterGood, result.before + 1);
  assert.equal(result.afterUndo, result.before, "one undo removes the inserted image");
  assert.equal(result.afterRedo, result.afterGood, "redo restores it");
});
