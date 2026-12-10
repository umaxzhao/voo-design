import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const a = e.addRectAt({ x: 50, y: 50 });
    const b = e.addRectAt({ x: 150, y: 50 });
    const c = e.addRectAt({ x: 250, y: 50 });
    e.updateNode(a.id, { width: 40, height: 40, fill: "#ff0000", opacity: 0.6, stroke: "#00ff00", strokeWidth: 3, cornerRadius: 7 });
    e.updateNode(b.id, { width: 20, height: 20, fill: "#0000ff", opacity: 1, stroke: "#ffffff", strokeWidth: 1, cornerRadius: 0 });
    const style = (id) => { const n = e.getNode(id); return { fill: n.fill, opacity: n.opacity, stroke: n.stroke, strokeWidth: n.strokeWidth, cornerRadius: n.cornerRadius }; };
    const bBefore = style(b.id);
    e.selectExactly([a.id]);
    e.copyStyle();
    e.selectExactly([b.id]);
    e.pasteStyle();
    const bAfter = style(b.id);
    await e.undo();
    const bUndo = style(b.id);

    const order = () => e.getDocument().nodes.map((n) => n.id);
    const initial = order();
    e.reorderNodeTo(a.id, 2);
    const bottom = order();
    await e.undo();
    const bottomUndo = order();
    e.reorderNodeTo(c.id, 0);
    const top = order();
    await e.undo();
    const topUndo = order();
    const beforeOob = order();
    e.reorderNodeTo(a.id, -5);
    const lowOob = order();
    e.reorderNodeTo(a.id, 99);
    const highOob = order();
    await e.undo();
    const highOobUndo = order();

    // Reordering must not disturb the selection or the property target.
    e.selectExactly([b.id]);
    const selectionBefore = e.getSelectedIds();
    e.reorderNodeTo(a.id, 2);
    const selectionAfter = e.getSelectedIds();
    const selectedAfter = e.getSelected()?.id ?? null;
    await e.undo();
    const selectionUndo = e.getSelectedIds();
    e.selectExactly([a.id, c.id]);
    e.reorderNodeTo(b.id, 0);
    const multiAfter = e.getSelectedIds().slice().sort();
    return {
      selectionBefore, selectionAfter, selectedAfter, selectionUndo, multiAfter,
      a: style(a.id), bBefore, bAfter, bUndo,
      initial, bottom, bottomUndo, top, topUndo, beforeOob, lowOob, highOob, highOobUndo,
    };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.bAfter, result.a, "paste style copies every appearance field");
  assert.deepEqual(result.bUndo, result.bBefore, "one undo restores the target style");
  assert.deepEqual(result.bottom, [result.initial[1], result.initial[2], result.initial[0]]);
  assert.deepEqual(result.bottomUndo, result.initial);
  assert.deepEqual(result.top, [result.initial[2], result.initial[0], result.initial[1]]);
  assert.deepEqual(result.topUndo, result.initial);
  for (const list of [result.lowOob, result.highOob]) {
    assert.equal(list.length, 3, "an out-of-range reorder never loses a layer");
    assert.equal(new Set(list).size, 3, "an out-of-range reorder never duplicates a layer");
  }
  assert.deepEqual(result.highOobUndo, result.beforeOob);
  assert.deepEqual(result.selectionAfter, result.selectionBefore, "a reorder keeps the selected id");
  assert.equal(result.selectedAfter, result.selectionBefore[0], "the property target is still the same layer");
  assert.deepEqual(result.selectionUndo, result.selectionBefore, "undoing the reorder keeps the selection");
  assert.deepEqual(result.multiAfter, [result.initial[0], result.initial[2]].sort(), "a multi-selection survives a reorder");
});
