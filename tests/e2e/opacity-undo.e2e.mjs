import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addRectAt({ x: 40, y: 40 });
    e.updateNode(node.id, { width: 40, height: 40, opacity: 1 });
    const opacity = () => e.getNode(node.id).opacity;
    e.updateNode(node.id, { opacity: 0 });
    const zero = opacity();
    await e.undo();
    const zeroUndo = opacity();
    await e.redo();
    const zeroRedo = opacity();
    e.updateNode(node.id, { opacity: 1 });
    const hundred = opacity();
    await e.undo();
    const hundredUndo = opacity();
    return { zero, zeroUndo, zeroRedo, hundred, hundredUndo };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.zero, 0, "0 is stored, not replaced by the default");
  assert.equal(result.zeroUndo, 1);
  assert.equal(result.zeroRedo, 0);
  assert.equal(result.hundred, 1);
  assert.equal(result.hundredUndo, 0);
});
