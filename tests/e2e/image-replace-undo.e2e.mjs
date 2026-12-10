import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const paint = (colour) => {
      const c = document.createElement("canvas");
      c.width = 24; c.height = 18;
      const ctx = c.getContext("2d");
      ctx.fillStyle = colour; ctx.fillRect(0, 0, 24, 18);
      return c.toDataURL("image/png");
    };
    const node = await e.insertImage(paint("#ff0000"), { x: 100, y: 100 });
    e.updateNode(node.id, { width: 120, height: 80, crop: { x: 4, y: 6, width: 40, height: 30 } });
    const before = e.getNode(node.id);
    const oldImageId = before.imageId;
    const replaced = await e.replaceNodeBitmap(node.id, paint("#00ff00"));
    const after = e.getNode(node.id);
    await e.undo();
    const undo = e.getNode(node.id);
    return {
      replaced,
      sameSize: after.width === before.width && after.height === before.height,
      sameCrop: JSON.stringify(after.crop) === JSON.stringify(before.crop),
      newImage: after.imageId !== oldImageId,
      undoImage: undo.imageId === oldImageId,
      undoCrop: JSON.stringify(undo.crop) === JSON.stringify(before.crop),
    };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.replaced, true);
  assert.equal(result.newImage, true);
  assert.equal(result.sameSize, true, "replacing keeps the layer size");
  assert.equal(result.sameCrop, true, "replacing keeps the crop");
  assert.equal(result.undoImage, true, "one undo restores the old image");
  assert.equal(result.undoCrop, true);
});
