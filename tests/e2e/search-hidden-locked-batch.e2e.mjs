import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const ids = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const specs = [
      { name: "Layer-A" },
      { name: "Layer-B", visible: false },
      { name: "Layer-C", locked: true },
      { name: "Layer-D" },
    ];
    return specs.map((spec, i) => {
      const n = e.addRectAt({ x: 100 + i * 60, y: 100 });
      e.updateNode(n.id, { width: 40, height: 40, ...spec });
      return n.id;
    });
  });
  await page.waitForTimeout(800);
  const rowsBeforeSearch = await page.evaluate(() =>
    [...document.querySelectorAll("[data-layer-row-id]")].map((row) => row.getAttribute("data-layer-row-id")),
  );
  await page.getByRole("button", { name: /search/i }).first().click();
  const input = page.getByRole("textbox", { name: /filter layers|筛选图层/i }).first();
  await input.fill("Layer");
  await page.waitForTimeout(300);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("[data-layer-row-id]")].map((row) => row.getAttribute("data-layer-row-id")),
  );
  await page.evaluate((rowIds) => {
    const e = window.__vooEditor;
    e.selectExactly(rowIds);
    e.deleteSelected();
  }, rows);
  const remaining = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map((n) => n.id));
  await page.evaluate(() => window.__vooEditor.undo());
  const restored = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map((n) => n.id).sort());
  console.log(JSON.stringify({ rowsBeforeSearch: rowsBeforeSearch.sort(), rows: rows.sort(), remaining, restored, expected: ids.slice().sort() }));
  // A hidden layer is not listed at all, before or after filtering.
  assert.equal(rowsBeforeSearch.length, 3);
  assert.deepEqual(rows, rowsBeforeSearch, "search does not change which layers are listed");
  assert.deepEqual(remaining, [ids[2]], "a batch delete skips the locked layer");
  assert.deepEqual(restored, ids.slice().sort(), "one undo restores the deleted layers");
});
