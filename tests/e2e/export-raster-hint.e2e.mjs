import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const open = async (format) => {
    await page.evaluate((format) => window.dispatchEvent(new CustomEvent("voo:editor-export", { detail: { format } })), format);
    await page.getByTestId("design-export-dialog").waitFor();
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await page.getByTestId("design-export-dialog").waitFor({ state: "detached" });
  };
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 120, height: 80, fill: "#ff0000" }), id: "plain", name: "Plain layer" },
      ...[1,2,3,4,5].map((index) => ({ ...createRectNode({ x: 100 + index * 90, y: 220, width: 80, height: 60, fill: "#00ff00" }), id: `raster-${index}`, name: `Raster ${index}`,
        effects: { bevel: { enabled: true, depth: 60, size: 8, angle: 135, softness: 30 } } })),
    ] });
  });
  await page.waitForTimeout(300);
  await open("svg");
  const hint = page.getByTestId("design-export-raster-hint");
  assert.equal(await hint.count(), 1, "hint appears for the raster effect");
  const summary = page.getByTestId("design-export-raster-summary");
  assert.match(await summary.innerText(), /Raster 1, Raster 2, Raster 3 \+2/, "summary shows three names plus the count");
  assert.equal(await page.getByTestId("design-export-raster-list").count(), 0, "list starts collapsed");
  assert.equal(await hint.locator("svg").count() > 0, true, "hint carries an icon");
  const toggle = hint.getByRole("button");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  assert.equal(await toggle.getAttribute("aria-expanded"), "true", "keyboard expands the hint");
  const items = page.getByTestId("design-export-raster-list").locator("li");
  assert.equal(await items.count(), 5, "expanded list shows every raster layer");
  assert.match(await page.getByTestId("design-export-raster-list").innerText(), /Raster 5/);
  await close();

  for (const format of ["png", "jpeg"]) {
    await open(format);
    assert.equal(await page.getByTestId("design-export-raster-hint").count(), 0, `no raster hint for ${format}`);
    await close();
  }

  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 120, height: 80, fill: "#ff0000" }), id: "plain", name: "Plain layer" },
    ] });
  });
  await page.waitForTimeout(300);
  await open("svg");
  assert.equal(await page.getByTestId("design-export-raster-hint").count(), 0, "no hint without raster effects");
  await close();
  console.log(JSON.stringify({ passed: ["hint with raster effect", "summary three + count", "aria-expanded", "expanded lists all", "no hint without effect", "no hint on png/jpeg"] }));
});
