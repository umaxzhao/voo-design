// Settings drawer: Escape closes it and returns focus to the Settings button.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.waitForTimeout(300);
  if (!(await page.getByTestId("settings-drawer").isVisible())) throw new Error("Settings drawer did not open");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[data-testid="settings-drawer"]')),
    active: document.activeElement?.innerText?.trim().slice(0, 20) || document.activeElement?.tagName,
  }));
  console.log(JSON.stringify(result));
  if (result.open) throw new Error("Escape did not close Settings");
  if (result.active !== "Settings") throw new Error(`Focus did not return to Settings: ${result.active}`);
  console.log("settings dialog focus e2e passed");
}, { mcpLink: false, openDocument: false });
