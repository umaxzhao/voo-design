import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 100 + i * 60, y: 100 });
      e.updateNode(node.id, { width: 40, height: 40, fill: `hsl(${i * 60}, 70%, 50%)` });
      ids.push(node.id);
    }
    const order = () => e.getDocument().nodes.map((n) => n.id);
    const parents = () => Object.fromEntries(ids.map((id) => [id, e.getNode(id)?.parentId ?? null]));
    const before = { order: order(), parents: parents() };
    e.selectExactly(ids);
    const groupId = e.groupSelection();
    const grouped = { order: order(), parents: parents(), groupPresent: Boolean(e.getNode(groupId)) };
    await e.undo();
    const undone = { order: order(), parents: parents(), groupPresent: Boolean(e.getNode(groupId)) };
    await e.redo();
    const redone = { order: order(), parents: parents(), groupPresent: Boolean(e.getNode(groupId)) };
    // Ungrouping is one undoable step too, restoring the group and the parents.
    e.selectExactly([groupId]);
    e.ungroupSelection();
    const ungrouped = { order: order(), parents: parents(), groupPresent: Boolean(e.getNode(groupId)) };
    await e.undo();
    const ungroupUndone = { order: order(), parents: parents(), groupPresent: Boolean(e.getNode(groupId)) };
    await e.redo();
    const ungroupRedone = { order: order(), parents: parents(), groupPresent: Boolean(e.getNode(groupId)) };
    return { ids, groupId, before, grouped, undone, redone, ungrouped, ungroupUndone, ungroupRedone };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.grouped.parents, Object.fromEntries(result.ids.map((id) => [id, result.groupId])));
  assert.deepEqual(result.undone.parents, result.before.parents, "undo restores every parent");
  assert.deepEqual(result.undone.order, result.before.order, "undo restores stacking order");
  assert.equal(result.undone.groupPresent, false);
  assert.deepEqual(result.redone.parents, result.grouped.parents);
  assert.deepEqual(result.redone.order, result.grouped.order);
  assert.equal(result.ungrouped.groupPresent, false);
  assert.deepEqual(result.ungrouped.parents, result.before.parents);
  assert.equal(result.ungroupUndone.groupPresent, true, "undo restores the group");
  assert.deepEqual(result.ungroupUndone.parents, result.grouped.parents, "undo restores the group parents");
  assert.deepEqual(result.ungroupUndone.order, result.grouped.order, "undo restores the grouped order");
  assert.deepEqual(result.ungroupRedone.parents, result.before.parents);
  assert.deepEqual(result.ungroupRedone.order, result.before.order);
});
