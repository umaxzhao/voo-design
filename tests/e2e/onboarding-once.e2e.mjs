import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const guide = page.locator('[role="dialog"][aria-labelledby="onboarding-guide-title"]');
  await guide.waitFor({ timeout: 8000 });
  await page.waitForFunction(() => localStorage.getItem("voo.onboarding.seen") === "true");
  assert.equal(await page.evaluate(() => localStorage.getItem("voo.onboarding.completedVersion")), null);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("editor-top-bar").waitFor();
  assert.equal(await guide.count(), 0, "refresh before completion must not show the guide again");
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("voo:open-onboarding")));
  await guide.waitFor({ timeout: 5000 });
  await page.getByTestId("onboarding-close-btn").click();
  await guide.waitFor({ state: "hidden" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("editor-top-bar").waitFor();
  assert.equal(await guide.count(), 0, "dismissed guides remain closed on the next visit");
  console.log("PASS guide appears on first visit, stays closed on refresh before completion, and can be reopened manually");
}, {
  openDocument: false,
  mcpLink: false,
  preparePage: (page) => page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { value: false, configurable: true });
  }),
});
