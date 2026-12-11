import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const ids = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const n = e.addRectAt({ x: 120 + i * 90, y: 120 + i * 40 });
      e.updateNode(n.id, { width: 50, height: 50, fill: `hsl(${i * 90}, 70%, 50%)` });
      ids.push(n.id);
    }
    e.selectExactly(ids);
    return ids;
  });
  const positions = () => page.evaluate((ids) => ids.map((id) => { const n = window.__vooEditor.getNode(id); return n ? [Math.round(n.x), Math.round(n.y)] : null; }), ids);
  const drag = async (dx, dy, { shift = false, alt = false } = {}) => {
    const from = await page.evaluate((id) => {
      const e = window.__vooEditor;
      const n = e.getNode(id);
      return n ? e.toScreenPoint(n.x + n.width / 2, n.y + n.height / 2) : null;
    }, ids[0]);
    if (!from) throw new Error("source layer missing");
    if (alt) await page.keyboard.down("Alt");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y + 5, { steps: 2 });
    if (shift) await page.keyboard.down("Shift");
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
    await page.mouse.up();
    if (shift) await page.keyboard.up("Shift");
    if (alt) await page.keyboard.up("Alt");
    await page.waitForTimeout(200);
  };
  const delta = (list, base) => list.map(([x, y], i) => [x - base[i][0], y - base[i][1]]);

  const initial = await positions();
  await drag(60, 30);
  const moved = await positions();
  const movedDelta = delta(moved, initial);
  const selectedAfterMove = await page.evaluate(() => window.__vooEditor.getSelectedIds().slice().sort());

  await drag(70, 20, { alt: true });
  const alt = await page.evaluate((ids) => {
    const e = window.__vooEditor;
    const nodes = e.getDocument().nodes;
    return {
      count: nodes.length,
      originals: ids.map((id) => { const n = e.getNode(id); return n ? [Math.round(n.x), Math.round(n.y)] : null; }),
      copies: nodes.filter((n) => !ids.includes(n.id)).map((n) => [Math.round(n.x), Math.round(n.y)]),
      selected: e.getSelectedIds(),
    };
  }, ids);
  await page.evaluate(() => window.__vooEditor.undo());
  const afterAltUndo = await positions();
  const countAfterAltUndo = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);

  await page.evaluate((ids) => window.__vooEditor.selectExactly(ids), ids);
  await drag(60, 30, { shift: true });
  const shifted = await positions();
  const shiftedDelta = delta(shifted, moved);
  const selectedAfterShift = await page.evaluate(() => window.__vooEditor.getSelectedIds().slice().sort());
  await page.evaluate(() => window.__vooEditor.undo());
  const afterShiftUndo = await positions();

  console.log(JSON.stringify({ initial, moved, movedDelta, selectedAfterMove, alt, afterAltUndo, countAfterAltUndo, shifted, shiftedDelta, selectedAfterShift, afterShiftUndo }));
  assert.ok(movedDelta.every(([dx, dy]) => dx === movedDelta[0][0] && dy === movedDelta[0][1]), "every selected layer moves by the same delta");
  assert.deepEqual(selectedAfterMove, ids.slice().sort(), "the whole selection stays selected after a move");
  assert.ok(movedDelta[0][0] !== 0 && movedDelta[0][1] !== 0);
  assert.equal(alt.count, 6, "Alt duplicates the whole multi-selection");
  assert.deepEqual(alt.originals, moved, "the originals stay put");
  assert.equal(alt.copies.length, 3);
  assert.equal(alt.copies.every(([x, y], i) => x > moved[i][0] && y > moved[i][1]), true, "the copies are offset");
  assert.equal(alt.selected.length, 3, "the copies are selected");
  assert.deepEqual(afterAltUndo, moved);
  assert.equal(countAfterAltUndo, 3, "one undo removes all copies");
  assert.ok(shiftedDelta.every(([dx, dy]) => dy === 0 || dx === 0), "Shift constrains to one axis");
  assert.ok(shiftedDelta.every(([dx, dy]) => dx === shiftedDelta[0][0] && dy === shiftedDelta[0][1]), "the constrained delta is shared");
  assert.notDeepEqual(shifted, moved);
  assert.deepEqual(selectedAfterShift, ids.slice().sort(), "the whole selection stays selected after a constrained move");
  assert.deepEqual(afterShiftUndo, moved);
});
