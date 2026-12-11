import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const focused = (page) =>
  page.evaluate(() => document.activeElement?.getAttribute("data-testid"));

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { mountModalFocusHarness } = await import("/tests/e2e/modal-focus-harness.jsx");
    window.__modalFocusHarness = mountModalFocusHarness();
  });
  const opener = page.getByTestId("modal-focus-opener");
  await opener.click();
  const dialog = page.getByTestId("modal-focus-demo");
  await dialog.waitFor();

  // Initial focus enters the dialog, and Tab/Shift+Tab wrap inside it.
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "modal-focus-first",
  );
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "modal-focus-second");
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "modal-focus-first");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focused(page), "modal-focus-second");

  // Escape closes through the hook and restores the opener.
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "modal-focus-opener",
  );
  await page.evaluate(() => window.__modalFocusHarness.close());
}, {
  openDocument: false,
  mcpLink: false,
  viewport: { width: 390, height: 844 },
  preparePage: (page) =>
    page.addInitScript(() => {
      localStorage.setItem("ciw.locale", "en");
    }),
});
console.log("Modal focus hook: initial focus, Tab wrap, Shift+Tab wrap, Escape and focus restore passed.");
