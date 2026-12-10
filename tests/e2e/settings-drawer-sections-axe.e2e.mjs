// Axe scan of at least three Settings drawer sections.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  await page.addScriptTag({ content: axeSource });

  const results = [];
  const tabCount = await page.locator('[role="tab"]').count();
  if (tabCount < 5) throw new Error(`Expected settings tabs, found ${tabCount}`);
  for (const index of [0, 1, 4]) {
    const tab = page.locator('[role="tab"]').nth(index);
    await tab.click();
    await page.waitForTimeout(600);
    const section = await page.evaluate(async () => {
      const panel = document.querySelector('[role="tabpanel"]') || document.querySelector('[role="dialog"]');
      const report = await window.axe.run(panel, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
      return {
        label: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim(),
        violations: report.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => node.target) })),
      };
    });
    results.push(section);
  }
  console.log(JSON.stringify({ results }, null, 1));
  const failing = results.filter((section) => section.violations.length);
  if (failing.length) throw new Error(`axe violations: ${JSON.stringify(failing)}`);
  console.log("settings drawer sections axe e2e passed");
}, { mcpLink: false, openDocument: false });
