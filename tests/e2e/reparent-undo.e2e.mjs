import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 100 + i * 80, y: 100 + i * 40 });
      e.updateNode(node.id, { width: 50, height: 50, fill: `hsl(${i * 90}, 70%, 50%)` });
      ids.push(node.id);
    }
    e.selectExactly(ids.slice(0, 2));
    const groupId = e.groupSelection();
    const mover = ids[2];
    const pos = (id) => { const n = e.getNode(id); return n ? [Math.round(n.x), Math.round(n.y)] : null; };
    const parent = (id) => e.getNode(id)?.parentId ?? null;
    const before = { pos: pos(mover), parent: parent(mover), groupChildren: e.getDocument().nodes.filter((n) => n.parentId === groupId).length };

    e.moveIntoGroup(mover, groupId);
    const movedIn = { pos: pos(mover), parent: parent(mover), groupChildren: e.getDocument().nodes.filter((n) => n.parentId === groupId).length };
    await e.undo();
    const inUndo = { pos: pos(mover), parent: parent(mover), groupChildren: e.getDocument().nodes.filter((n) => n.parentId === groupId).length };
    await e.redo();
    const inRedo = { pos: pos(mover), parent: parent(mover) };

    e.moveNodeToRoot(mover, e.getDocument().nodes.length);
    const movedOut = { pos: pos(mover), parent: parent(mover), groupChildren: e.getDocument().nodes.filter((n) => n.parentId === groupId).length };
    await e.undo();
    const outUndo = { pos: pos(mover), parent: parent(mover), groupChildren: e.getDocument().nodes.filter((n) => n.parentId === groupId).length };
    await e.redo();
    const outRedo = { pos: pos(mover), parent: parent(mover) };
    return { before, movedIn, inUndo, inRedo, movedOut, outUndo, outRedo };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.movedIn.pos, result.before.pos, "moving into a group keeps coordinates");
  assert.equal(result.movedIn.groupChildren, 3);
  assert.deepEqual(result.inUndo, result.before, "undo restores the parent and the group");
  assert.deepEqual(result.inRedo, { pos: result.movedIn.pos, parent: result.movedIn.parent });
  assert.deepEqual(result.movedOut.pos, result.before.pos, "moving out keeps coordinates");
  assert.equal(result.movedOut.parent, null);
  assert.equal(result.movedOut.groupChildren, 2);
  assert.deepEqual(result.outUndo, { pos: result.movedIn.pos, parent: result.movedIn.parent, groupChildren: 3 }, "undo re-enters the group");
  assert.deepEqual(result.outRedo, { pos: result.movedOut.pos, parent: null });
});
