import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    e.selectExactly([]);
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 100 + i * 60, y: 100 });
      e.updateNode(node.id, { width: 40, height: 40, fill: `hsl(${i * 60}, 70%, 50%)` });
      ids.push(node.id);
    }
    const box = () => ids.map((id) => { const n = e.getNode(id); return n ? [Math.round(n.x), Math.round(n.y)] : null; });
    e.selectExactly(ids);
    const before = box();
    e.moveNodesBy(ids, 30, 20);
    const moved = box();
    await e.undo();
    const moveUndo = box();
    await e.redo();
    const moveRedo = box();

    e.selectExactly(ids);
    e.deleteSelected();
    const afterDelete = ids.map((id) => Boolean(e.getNode(id)));
    await e.undo();
    const deleteUndo = ids.map((id) => Boolean(e.getNode(id)));
    await e.redo();
    const deleteRedo = ids.map((id) => Boolean(e.getNode(id)));

    await e.undo();
    e.selectExactly(ids);
    const countBeforePaste = e.getDocument().nodes.length;
    e.copy();
    e.paste();
    const countAfterPaste = e.getDocument().nodes.length;
    await e.undo();
    const countAfterPasteUndo = e.getDocument().nodes.length;
    await e.redo();
    const countAfterPasteRedo = e.getDocument().nodes.length;
    return { before, moved, moveUndo, moveRedo, afterDelete, deleteUndo, deleteRedo, countBeforePaste, countAfterPaste, countAfterPasteUndo, countAfterPasteRedo };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.moveUndo, result.before, "move undo restores every selected node");
  assert.deepEqual(result.moveRedo, result.moved, "move redo restores the moved set");
  assert.deepEqual(result.afterDelete, [false, false, false]);
  assert.deepEqual(result.deleteUndo, [true, true, true], "delete undo restores all nodes");
  assert.deepEqual(result.deleteRedo, [false, false, false]);
  assert.equal(result.countAfterPaste, result.countBeforePaste + 3);
  assert.equal(result.countAfterPasteUndo, result.countBeforePaste, "one undo removes the whole paste");
  assert.equal(result.countAfterPasteRedo, result.countAfterPaste);
});
