import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const textId = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const node = e.addTextAt({ x: 200, y: 150 }, "Hello world");
    e.selectExactly([node.id]);
    e.setViewport({ zoom: 1.5, panX: -100, panY: 40 });
    e.beginTextEdit(node.id);
    return node.id;
  });
  await page.locator("textarea").first().waitFor({ timeout: 10000 });
  const measure = () => page.evaluate((id) => {
    const e = window.__vooEditor;
    const node = e.getNode(id);
    const stage = document.querySelector('[data-ui-guide="artwork"]') ?? document.querySelector('[data-testid="editor-page"]');
    const stageRect = stage.getBoundingClientRect();
    const viewport = e.getViewport();
    const overlay = document.querySelector("textarea");
    const rect = overlay?.getBoundingClientRect();
    return {
      expected: { x: stageRect.left + node.x * viewport.zoom + viewport.panX, y: stageRect.top + node.y * viewport.zoom + viewport.panY },
      actual: rect ? { x: rect.left, y: rect.top } : null,
      overlay: overlay ? { value: overlay.value, width: rect.width, height: rect.height } : null,
    };
  }, textId);
  const near = await measure();
  await page.evaluate(() => window.__vooEditor.setViewport({ zoom: 0.5, panX: 200, panY: 80 }));
  await page.waitForTimeout(300);
  const far = await measure();
  await page.evaluate(() => window.__vooEditor.endTextEdit(undefined));
  console.log(JSON.stringify({ near, far }));
  for (const [name, run] of Object.entries({ near, far })) {
    assert.ok(run.actual, `${name}: the text overlay is mounted`);
    assert.ok(Math.abs(run.actual.x - run.expected.x) <= 2, `${name}: x matches the node (${JSON.stringify(run)})`);
    assert.ok(Math.abs(run.actual.y - run.expected.y) <= 2, `${name}: y matches the node (${JSON.stringify(run)})`);
    assert.equal(run.overlay.value, "Hello world");
  }
});
