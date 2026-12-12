import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const source = e.addRectAt({ x: 100, y: 100 });
    e.updateNode(source.id, { width: 50, height: 50, fill: "#ff0000" });
    e.selectExactly([source.id]);
    const selected = () => e.getSelectedIds();
    const node = (id) => e.getDocument().nodes.find((n) => n.id === id);
    const pos = () => { const n = node(selected()[0]); return [n.x, n.y]; };

    e.duplicateSelected();
    const first = { selected: selected(), pos: pos(), size: (() => { const n = node(selected()[0]); return [n.width, n.height]; })() };
    // Moving the copy teaches Power Duplicate the step.
    e.moveNodesBy([selected()[0]], 30, 20);
    const moved = pos();
    e.duplicateSelected();
    const second = { selected: selected(), pos: pos(), count: e.getDocument().nodes.length };

    await e.undo();
    const undoOne = { count: e.getDocument().nodes.length, selected: selected() };
    await e.undo();
    const undoTwo = { count: e.getDocument().nodes.length, pos: (() => { const n = node(selected()[0]); return [n.x, n.y]; })() };
    await e.undo();
    const undoThree = { count: e.getDocument().nodes.length };
    await e.redo();
    await e.redo();
    await e.redo();
    return { source: [source.x, source.y], first, moved, second, undoOne, undoTwo, undoThree, redoCount: e.getDocument().nodes.length };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.first.selected.length, 1, "the copy is selected");
  assert.deepEqual(result.first.pos, result.source, "the first duplicate is in place");
  assert.deepEqual(result.first.size, [50, 50]);
  assert.deepEqual(result.moved, [130, 120]);
  assert.deepEqual(result.second.pos, [160, 140], "the next duplicate repeats the move");
  assert.equal(result.second.count, 3);
  assert.equal(result.undoOne.count, 2);
  assert.deepEqual(result.undoTwo, { count: 2, pos: [100, 100] }, "the move is undone before the duplicate");
  assert.equal(result.undoThree.count, 1);
  assert.equal(result.redoCount, 3);
});
