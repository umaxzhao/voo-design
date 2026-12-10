// Settings drawer keyboard walk at 390px: focus in, Tab trap, Escape, return.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);

  const inside = () => page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return {
      inside: Boolean(dialog && dialog.contains(document.activeElement)),
      active: document.activeElement?.getAttribute("data-testid") || document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 24) || document.activeElement?.tagName,
    };
  });
  const start = await inside();
  if (!start.inside) throw new Error(`Focus did not move into the drawer: ${start.active}`);

  const seen = new Set();
  for (let step = 0; step < 24; step += 1) {
    await page.keyboard.press("Tab");
    const state = await inside();
    if (!state.inside) throw new Error(`Tab escaped the drawer at step ${step}: ${state.active}`);
    seen.add(state.active);
  }
  console.log(JSON.stringify({ start, distinctStops: seen.size }));

  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    dialogs: document.querySelectorAll('[role="dialog"]').length,
    active: document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 24) || document.activeElement?.tagName,
  }));
  console.log("AFTER", JSON.stringify(after));
  if (after.dialogs !== 0) throw new Error("Escape did not close the drawer");
  if (after.active === "BODY") throw new Error("Focus was lost to BODY after closing at 390px");
  console.log("settings drawer narrow keyboard e2e passed");
}, { mcpLink: false, openDocument: false });
