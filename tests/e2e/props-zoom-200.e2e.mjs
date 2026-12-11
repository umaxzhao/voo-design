import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60, fill: "#ff0000" }), id: "target", name: "Target" },
    ] });
    e.selectExactly(["target"]);
  });
  await page.waitForTimeout(300);
  const measure = () => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="editor-properties-panel"]');
    const content = panel?.querySelector(".overflow-y-auto");
    const field = document.querySelector('input[aria-label="X"]');
    const box = (el) => el?.getBoundingClientRect().toJSON() ?? null;
    return { panel: box(panel), content: box(content), field: box(field),
      panelScroll: panel ? [panel.clientWidth, panel.scrollWidth] : null,
      contentScroll: content ? [content.clientWidth, content.scrollWidth] : null,
      innerWidth: window.innerWidth, zoom: getComputedStyle(document.documentElement).zoom };
  });
  const normal = await measure();
  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  await page.waitForTimeout(300);
  const doubled = await measure();
  await page.evaluate(() => { document.documentElement.style.zoom = ""; });
  assert.equal(doubled.zoom, "2");
  assert.ok(doubled.panel.right <= doubled.innerWidth + 1, `panel fits the viewport: ${JSON.stringify(doubled)}`);
  assert.ok(doubled.panelScroll[1] <= doubled.panelScroll[0] + 1, "panel has no horizontal overflow");
  assert.ok(doubled.contentScroll[1] <= doubled.contentScroll[0] + 1, "panel content has no horizontal overflow");
  assert.ok(doubled.field && doubled.field.right <= doubled.innerWidth, "numeric field stays on screen");
  const search = await page.evaluate(() => document.querySelectorAll('[data-testid="editor-properties-panel"] input[type="search"], [data-testid="editor-properties-panel"] input[placeholder*="Search" i]').length);
  assert.equal(search, 0, "properties search/filter does not exist yet (recorded requirement)");
  console.log(JSON.stringify({ passed: ["200% panel fits", "no horizontal overflow", "field on screen", "no properties search (requirement)"], doubled: { panel: doubled.panel, field: doubled.field } }));
});
