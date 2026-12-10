// Skills settings panel renders after activating its tab from the keyboard.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.waitForTimeout(300);
  await page.getByText(/^MCP & Skills$|^MCP 与技能$/).first().click();
  await page.waitForTimeout(300);
  await page.getByTestId("mcp-skills-tab-skills").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("agent-skills-unified").waitFor({ timeout: 10_000 });
  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => {
    const report = await window.axe.run(document.querySelector('[data-testid="agent-skills-unified"]'), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return report.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length }));
  });
  console.log(JSON.stringify({ violations }));
  if (violations.length) throw new Error(`axe violations: ${JSON.stringify(violations)}`);
  console.log("skills panel e2e passed");
}, { mcpLink: false, openDocument: false });
