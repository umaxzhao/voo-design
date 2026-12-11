// The editor must reach an interactive document without a render-order crash.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByTestId("editor-top-bar").waitFor({ timeout: 30000 });
  const ready = await page.evaluate(() => Boolean(window.__vooStore?.activeDocumentId && window.__vooEditor));
  assert.equal(ready, true, "the editor opened a document");
  assert.equal(await page.getByTestId("design-editor").count(), 1);
  console.log("editor startup ok");
});
