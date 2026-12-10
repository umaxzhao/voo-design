// Settings drawer: focus moves into the dialog on open and returns to the
// trigger after Escape.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Settings" }).first();
  await trigger.waitFor({ timeout: 10_000 });
  const triggerId = await trigger.evaluate((node) => node.id || node.getAttribute("aria-label") || node.textContent.trim());
  await trigger.click();
  const dialog = page.getByRole("dialog").first();
  await dialog.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(300);

  const opened = await page.evaluate(() => {
    const drawer = document.querySelector('[role="dialog"]');
    return {
      focusInside: Boolean(drawer && drawer.contains(document.activeElement)),
      active: document.activeElement?.getAttribute("data-testid") || document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 24) || document.activeElement?.tagName,
    };
  });
  console.log(JSON.stringify({ triggerId, opened }));
  if (!opened.focusInside) throw new Error(`Focus did not move into the drawer: ${opened.active}`);

  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  const closed = await page.evaluate(() => ({
    dialogs: document.querySelectorAll('[role="dialog"]').length,
    active: document.activeElement?.id || document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 24) || document.activeElement?.tagName,
  }));
  console.log("CLOSED", JSON.stringify(closed));
  if (closed.dialogs !== 0) throw new Error("Escape did not close the settings drawer");
  if (closed.active !== triggerId) throw new Error(`Focus did not return to the trigger: ${closed.active} != ${triggerId}`);
  console.log("settings drawer focus e2e passed");
}, { mcpLink: false, openDocument: false });
