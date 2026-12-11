// Settings drawer passes axe (WCAG 2A/AA) on open.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  const dialog = page.getByRole("dialog").first();
  await dialog.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => {
    const report = await window.axe.run(document.querySelector('[role="dialog"]'), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return report.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => ({ target: node.target, summary: node.failureSummary?.split("\n")[0] })),
    }));
  });
  console.log(JSON.stringify({ violations }, null, 1));
  if (violations.length) throw new Error(`axe violations: ${violations.map((violation) => violation.id).join(", ")}`);
  console.log("settings drawer axe e2e passed");
}, { mcpLink: false, openDocument: false });
