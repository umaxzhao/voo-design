import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const ids = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    return ["Red", "Blue", "Green"].map((name, i) => {
      const node = e.addRectAt({ x: 60 + i * 80, y: 60 });
      e.updateNode(node.id, { width: 50, height: 50, name });
      return node.id;
    });
  });
  const searchButton = page.getByRole("button", { name: /search|搜索/i }).first();
  await searchButton.click();
  const input = page.getByRole("textbox", { name: /filter layers|筛选图层/i }).first();
  await input.fill("re");
  await page.waitForTimeout(300);
  const visible = await page.evaluate(() =>
    [...document.querySelectorAll("[data-layer-row-id]")].map((row) => row.getAttribute("data-layer-row-id")),
  );
  assert.deepEqual(visible.sort(), [ids[0], ids[2]].sort(), "the search filters the rows");
  await page.evaluate((visibleIds) => {
    const e = window.__vooEditor;
    e.selectExactly(visibleIds);
    e.deleteSelected();
  }, visible);
  const remaining = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map((n) => n.id));
  assert.deepEqual(remaining, [ids[1]], "only the search results are deleted");
  await page.evaluate(() => window.__vooEditor.undo());
  const restored = await page.evaluate(() => window.__vooEditor.getDocument().nodes.map((n) => n.id).sort());
  assert.deepEqual(restored, [...ids].sort(), "one undo restores the deleted results");
  await input.fill("");
  await page.waitForTimeout(300);
  const allRows = await page.evaluate(() => document.querySelectorAll("[data-layer-row-id]").length);
  assert.equal(allRows, 3, "clearing the search shows every row again");
  console.log(JSON.stringify({ visible, remaining, restored, allRows }));
});
