import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const setup = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const n = e.addRectAt({ x: 140 + i * 80, y: 140 });
      e.updateNode(n.id, { width: 50, height: 50 });
      ids.push(n.id);
    }
    e.selectExactly(ids.slice(0, 2));
    return { ids, viewport: e.getViewport(), history: e.getHistoryEntries().length, selected: e.getSelectedIds() };
  });

  const afterView = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setViewport({ zoom: 1.5, panX: -120, panY: 60 });
    return { viewport: e.getViewport(), history: e.getHistoryEntries().length, selected: e.getSelectedIds() };
  });
  const afterZoom = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.zoomAt(0.8, { x: 300, y: 300 });
    return { viewport: e.getViewport(), history: e.getHistoryEntries().length, selected: e.getSelectedIds() };
  });

  const edit = await page.evaluate((ids) => {
    const e = window.__vooEditor;
    e.selectExactly(ids.slice(0, 2));
    e.moveNodesBy(ids.slice(0, 2), 25, 15);
    return ids.slice(0, 2).map((id) => { const n = e.getNode(id); return [Math.round(n.x), Math.round(n.y)]; });
  }, setup.ids);
  await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setViewport({ ...e.getViewport(), panX: e.getViewport().panX + 90 });
  });
  await page.evaluate(() => window.__vooEditor.undo());
  const afterUndo = await page.evaluate((ids) => ids.slice(0, 2).map((id) => { const n = window.__vooEditor.getNode(id); return [Math.round(n.x), Math.round(n.y)]; }), setup.ids);

  console.log(JSON.stringify({ setup, afterView, afterZoom, edit, afterUndo }));
  assert.notDeepEqual(afterView.viewport, setup.viewport, "setting the viewport changes it");
  assert.deepEqual(afterView.selected, setup.selected, "the viewport keeps the selection");
  assert.equal(afterView.history, setup.history, "the viewport adds no history entry");
  assert.notEqual(afterZoom.viewport.zoom, afterView.viewport.zoom, "zoomAt changes the zoom");
  assert.deepEqual(afterZoom.selected, setup.selected, "zoom keeps the selection");
  assert.equal(afterZoom.history, setup.history, "zoom adds no history entry");
  assert.deepEqual(afterUndo, [[140, 140], [220, 140]], "undo reverts the move, not the view");
});
