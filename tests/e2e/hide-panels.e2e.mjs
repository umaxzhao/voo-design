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

  const close = page.getByTestId("editor-hide-panels").first();
  await close.waitFor();
  assert.equal(await close.getAttribute("aria-label"), "Hide panels");
  assert.equal(await close.getAttribute("title"), "Hide panels");
  await close.click();
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("editor-layers-panel").count(), 0, "layers panel hidden");
  const show = page.getByTestId("editor-show-panels-left");
  assert.equal(await show.count(), 1, "show entry appears");
  await show.click();
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("editor-layers-panel").count(), 1, "layers panel restored");
  console.log(JSON.stringify({ passed: ["menu aria-expanded", "menu toggles", "close button labelled", "click hides", "show restores"] }));
});
