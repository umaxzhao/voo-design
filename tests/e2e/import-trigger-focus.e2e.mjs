// Cancelling the native import picker keeps focus on the Import trigger.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const trigger = page.getByTestId("titlebar-import");
  await trigger.waitFor({ timeout: 10_000 });
  const chooserPromise = page.waitForEvent("filechooser", { timeout: 5_000 });
  await trigger.click();
  const chooser = await chooserPromise;
  await chooser.setFiles([]); // cancels: no file is selected
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    active: document.activeElement?.getAttribute("data-testid") || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName,
    dialogs: document.querySelectorAll('[role="dialog"]').length,
  }));
  console.log(JSON.stringify({ multiple: chooser.isMultiple(), after }));
  if (after.active !== "titlebar-import") throw new Error(`Focus left the Import trigger after cancelling: ${after.active}`);
  if (after.dialogs !== 0) throw new Error("Cancelling the picker opened a dialog");
  console.log("import trigger focus e2e passed");
}, { mcpLink: false, openDocument: false });
