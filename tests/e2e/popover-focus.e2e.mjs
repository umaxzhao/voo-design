import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const focused = (page) =>
  page.evaluate(() => document.activeElement?.getAttribute("data-testid"));

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { mountPopoverFocusHarness } = await import("/tests/e2e/popover-focus-harness.jsx");
    window.__popoverFocusHarness = mountPopoverFocusHarness();
  });
  await page.getByTestId("popover-focus-opener").click();
  const popover = page.getByTestId("popover-focus-demo");
  await popover.waitFor();

  // Initial focus enters the popover and Tab/Shift+Tab wrap inside it.
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "popover-focus-first",
  );
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "popover-focus-second");
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "popover-focus-first");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focused(page), "popover-focus-second");

  // Escape closes and returns focus to the opener.
  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "detached" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "popover-focus-opener",
  );
  await page.evaluate(() => window.__popoverFocusHarness.close());
}, {
  openDocument: false,
  mcpLink: false,
  viewport: { width: 390, height: 844 },
  preparePage: (page) =>
    page.addInitScript(() => {
      localStorage.setItem("ciw.locale", "en");
    }),
});
console.log("Popover focus hook: initial focus, Tab wrap, Shift+Tab wrap, Escape and focus restore passed.");
