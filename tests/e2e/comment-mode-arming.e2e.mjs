import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
await withEditorBrowser(async ({ page }) => {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.evaluate(() => document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.());
  await page.keyboard.press(`Alt+${modifier}+Shift+m`); await page.waitForTimeout(400);
  const state = await page.evaluate(() => ({
    open: document.querySelector('[data-testid="design-editor"]')?.dataset?.commentsOpen ?? null,
    pressed: document.querySelector('[aria-label="Comment mode"]')?.getAttribute("aria-pressed") ?? null,
  }));
  assert.deepEqual(state, { open: "true", pressed: "true" });
  console.log(JSON.stringify(state));
});
