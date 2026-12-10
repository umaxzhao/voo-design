import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByTestId("editor-zoom-percent").waitFor();
  const percent = page.getByTestId("editor-zoom-percent");
  const initial = await percent.innerText();
  assert.match(initial, /^\d+%$/);
  assert.equal(await percent.getAttribute("aria-live"), "polite");
  const zoom = () => page.evaluate(() => window.__vooEditor.getViewport().zoom);
  const before = await zoom();
  const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
  await zoomIn.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  const after = await zoom();
  assert.ok(after > before, `keyboard zoom in: ${before} -> ${after}`);
  assert.notEqual(await percent.innerText(), initial);
  await percent.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  assert.equal(await percent.innerText(), "100%");
  const statusItems = await page.evaluate(() => ({
    cursor: document.querySelectorAll('[data-testid*="cursor-coordinate"], [data-testid*="pointer-position"]').length,
    save: document.querySelectorAll('[data-testid*="save-status"], [data-testid*="status-bar"]').length,
    selection: document.querySelectorAll('[data-testid*="selection-status"]').length,
  }));
  console.log(JSON.stringify({ passed: ["zoom percent text", "aria-live", "keyboard zoom", "keyboard reset"], initial, zoom: [before, after], statusItems }));
});
