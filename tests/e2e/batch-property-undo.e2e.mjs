import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
await withEditorBrowser(async ({ page }) => {
  const r = await page.evaluate(async () => {
    const e = window.__vooEditor; e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) { const n = e.addRectAt({ x: 100 + i * 60, y: 100 }); e.updateNode(n.id, { width: 40, height: 40, fill: `#00000${i}`, opacity: 1 - i * 0.25, cornerRadius: i * 4 }); ids.push(n.id); }
    const state = () => ids.map((id) => ({ fill: e.getNode(id).fill, opacity: e.getNode(id).opacity }));
    const before = state();
    e.selectExactly(ids);
    for (const id of ids) e.updateNode(id, { fill: "#123456", opacity: 0.5 }, { commit: false });
    e.commit("editor.history.entry.layer");
    const after = state();
    await e.undo();
    const undo = state();
    await e.redo();
    const redo = state();
    const radius = () => ids.map((id) => e.getNode(id).cornerRadius);
    const radiusBefore = radius();
    for (const id of ids) e.updateNode(id, { cornerRadius: 12 }, { commit: false });
    e.commit("editor.history.entry.layer");
    const radiusAfter = radius();
    await e.undo();
    const radiusUndo = radius();
    return { before, after, undo, redo, radiusBefore, radiusAfter, radiusUndo };
  });
  console.log(JSON.stringify(r));
  assert.deepEqual(r.after, r.after.map(() => ({ fill: "#123456", opacity: 0.5 })));
  assert.deepEqual(r.undo, r.before, "one undo restores every selected layer");
  assert.deepEqual(r.redo, r.after);
  assert.deepEqual(r.radiusBefore, [0, 4, 8]);
  assert.deepEqual(r.radiusAfter, [12, 12, 12]);
  assert.deepEqual(r.radiusUndo, r.radiusBefore, "one undo restores a second mixed property");
});
