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
  const search = page.getByTestId("properties-search");
  const visible = () => page.evaluate(() => [...document.querySelectorAll("[data-inspector-section]")].filter((el) => !el.hidden).map((el) => el.innerText.slice(0, 24)));
  await search.fill("opacity");
  await page.waitForTimeout(200);
  const filtered = await visible();
  assert.ok(filtered.some((text) => /Appearance/.test(text)), `Appearance stays: ${filtered}`);
  assert.ok(!filtered.some((text) => /Transform/.test(text)), `Transform hides: ${filtered}`);
  await search.fill("zzz");
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("properties-search-empty").count(), 1, "empty state appears");
  assert.equal((await visible()).length, 0, "all sections hidden");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("properties-search-empty").count(), 0, "empty state clears");
  assert.ok((await visible()).length > 0, "sections restore");
  console.log(JSON.stringify({ passed: ["filter by field name", "group hides", "empty state", "clear restores"] }));
});
