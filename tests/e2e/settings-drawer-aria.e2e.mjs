// Settings drawer ARIA wiring: dialog naming plus tab/tabpanel relationships.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(300);

  const dialog = await page.evaluate(() => {
    const node = document.querySelector('[role="dialog"]');
    const labelledby = node?.getAttribute("aria-labelledby");
    return {
      modal: node?.getAttribute("aria-modal"),
      label: node?.getAttribute("aria-label"),
      labelledbyText: labelledby ? document.getElementById(labelledby)?.textContent?.trim() : null,
    };
  });
  console.log("DIALOG", JSON.stringify(dialog));
  if (dialog.modal !== "true") throw new Error("Settings drawer is not aria-modal");
  if (!dialog.label && !dialog.labelledbyText) throw new Error("Settings drawer has no accessible name");

  const sections = [];
  for (const index of [0, 1, 4]) {
    await page.locator('[role="tab"]').nth(index).click();
    await page.waitForTimeout(300);
    sections.push(await page.evaluate(() => {
      const tab = document.querySelector('[role="tab"][aria-selected="true"]');
      const panel = document.querySelector('[role="tabpanel"]');
      return {
        tab: tab?.textContent?.trim(),
        tabControls: tab?.getAttribute("aria-controls"),
        panelId: panel?.id,
        panelLabelledby: panel?.getAttribute("aria-labelledby"),
        tabId: tab?.id,
        heading: panel?.querySelector("h1, h2, h3")?.textContent?.trim(),
      };
    }));
  }
  console.log(JSON.stringify({ sections }, null, 1));
  for (const section of sections) {
    if (!section.tabControls || section.tabControls !== section.panelId) throw new Error(`Tab does not control its panel: ${JSON.stringify(section)}`);
    if (!section.panelLabelledby || section.panelLabelledby !== section.tabId) throw new Error(`Panel is not labelled by its tab: ${JSON.stringify(section)}`);
  }
  console.log("settings drawer aria e2e passed");
}, { mcpLink: false, openDocument: false });
