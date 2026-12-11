import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 100 + i * 60, y: 100 });
      e.updateNode(node.id, { width: 40, height: 40 });
      ids.push(node.id);
    }
    const locks = () => ids.map((id) => Boolean(e.getNode(id).locked));

    e.selectExactly(ids);
    e.toggleLockNodes(ids);
    const locked = locks();
    await e.undo();
    const lockUndo = locks();
    await e.redo();
    const lockRedo = locks();

    // A mixed selection toggles each layer, still as one history step.
    await e.undo();
    e.toggleLockNode(ids[0]);
    const mixedBefore = locks();
    e.toggleLockNodes(ids);
    const mixedAfter = locks();
    await e.undo();
    const mixedUndo = locks();

    // Visibility is a single node update and undoes on its own.
    const visibleBefore = e.getNode(ids[1]).visible !== false;
    e.updateNode(ids[1], { visible: false });
    const hidden = e.getNode(ids[1]).visible === false;
    await e.undo();
    const visibleUndo = e.getNode(ids[1]).visible !== false;

    return { locked, lockUndo, lockRedo, mixedBefore, mixedAfter, mixedUndo, visibleBefore, hidden, visibleUndo };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.locked, [true, true, true]);
  assert.deepEqual(result.lockUndo, [false, false, false], "one undo unlocks the whole batch");
  assert.deepEqual(result.lockRedo, [true, true, true]);
  assert.deepEqual(result.mixedBefore, [true, false, false]);
  assert.deepEqual(result.mixedAfter, [false, true, true], "toggle keeps per-layer state");
  assert.deepEqual(result.mixedUndo, [true, false, false], "one undo restores the mixed state");
  assert.equal(result.visibleBefore, true);
  assert.equal(result.hidden, true);
  assert.equal(result.visibleUndo, true, "hide is undone on its own");
});
