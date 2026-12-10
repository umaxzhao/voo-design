// axe WCAG 2A/2AA audit of the community style dialog.
// axe-core 4.14.1 is vendored at tests/e2e/vendor/axe.min.js so it stays out of node_modules.
import fs from "node:fs";
import path from "node:path";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(path.join(import.meta.dirname, "vendor/axe.min.js"), "utf8");

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "VOO Create" }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /Community|社区/ }).first().click();
  await page.waitForTimeout(300);
  await page.getByTestId("community-tab-styles").click();
  await page.waitForTimeout(300);
  await page.getByTestId("community-style-card-native").click();
  await page.waitForTimeout(400);
  await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async () => {
    const dialog = document.querySelector('[data-testid="community-style-dialog"]');
    const report = await window.axe.run(dialog, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return {
      violations: report.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length })),
      ariaModal: dialog?.getAttribute("aria-modal"),
      labelledBy: dialog?.getAttribute("aria-labelledby"),
      labelText: document.getElementById(dialog?.getAttribute("aria-labelledby") || "")?.innerText,
    };
  });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  result.afterEscape = await page.evaluate(() =>
    document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName);
  console.log(JSON.stringify(result));
  if (result.violations.length) throw new Error("axe reported violations");
  if (result.ariaModal !== "true") throw new Error("The modal dialog must set aria-modal");
  if (result.labelText !== "Native") throw new Error("The dialog must be named by its title");
  if (result.afterEscape !== "community-style-card-native") throw new Error("Escape must return focus to the card");
  console.log("dialog axe e2e passed");
}, { mcpLink: false, openDocument: false });
