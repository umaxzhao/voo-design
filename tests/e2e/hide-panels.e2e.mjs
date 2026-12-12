import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const trigger = page.getByTestId("editor-more-menu-trigger");
  await trigger.click();
  let item = page.getByTestId("editor-toggle-panels-menu");
  await item.waitFor();
  assert.equal(await item.getAttribute("aria-expanded"), "true");
  await item.click(); await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("editor-layers-panel").count(), 0, "menu hides panels");
  await trigger.click();
  item = page.getByTestId("editor-toggle-panels-menu");
  await item.waitFor();
  assert.equal(await item.getAttribute("aria-expanded"), "false");
  await item.click(); await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("editor-layers-panel").count(), 1, "menu restores panels");

  assert.equal(await page.getByTestId("editor-hide-panels").count(), 0,
    "Panel headers do not duplicate the Tab hide shortcut with close buttons");
  const surface = page.getByTestId("editor-pages");
  await surface.focus();
  await surface.press("Tab");
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("editor-layers-panel").count(), 0, "layers panel hidden");
  assert.equal(await page.getByTestId("editor-properties-panel").count(), 0, "properties panel hidden with layers");
  const show = page.getByTestId("editor-show-panels-left");
  assert.equal(await show.count(), 1, "show entry appears");
  const rails = await Promise.all([
    page.getByTestId("editor-show-panels-left").evaluate(el => ({
      left: getComputedStyle(el).left,
      shadow: getComputedStyle(el).boxShadow,
    })),
    page.getByTestId("editor-show-panels-right").evaluate(el => ({
      right: getComputedStyle(el).right,
      shadow: getComputedStyle(el).boxShadow,
    })),
  ]);
  assert.deepEqual(rails, [{ left: "8px", shadow: "none" }, { right: "8px", shadow: "none" }],
    "Reveal rails stay inset and shadow-free");
  await show.hover();
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("editor-layers-panel").count(), 1, "hover restores both panels without a click");
  assert.equal(await page.getByTestId("editor-properties-panel").count(), 1, "hover restores the properties panel");
  await surface.hover({ position: { x: 300, y: 200 } });
  await page.waitForTimeout(350);
  assert.equal(await page.getByTestId("editor-layers-panel").count(), 0, "leaving the hover rail hides the panels again");
  console.log(JSON.stringify({ passed: ["menu aria-expanded", "menu toggles", "Tab hides panels", "hover restores without a click", "leaving hides panels"] }));
});
