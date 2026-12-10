import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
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
  console.log(JSON.stringify({ passed: ["close button labelled", "click hides", "show restores"] }));
});
