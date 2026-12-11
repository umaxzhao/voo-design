// Settings drawer axe + horizontal overflow at 390px.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");

await withEditorBrowser(async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async () => {
    const dialog = document.querySelector('[role="dialog"]');
    const rect = dialog.getBoundingClientRect();
    const report = await window.axe.run(dialog, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return {
      viewport: window.innerWidth,
      dialog: { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) },
      documentScrollWidth: document.documentElement.scrollWidth,
      scrollWidth: dialog.scrollWidth,
      clientWidth: dialog.clientWidth,
      violations: report.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => node.target) })),
    };
  });
  console.log(JSON.stringify(result, null, 1));
  if (result.documentScrollWidth > result.viewport + 1) throw new Error(`Page overflows horizontally: ${result.documentScrollWidth}`);
  if (result.dialog.left < 0 || result.dialog.right > result.viewport + 1) throw new Error(`Dialog overflows: ${JSON.stringify(result.dialog)}`);
  if (result.scrollWidth > result.clientWidth + 1) throw new Error(`Dialog content overflows: ${result.scrollWidth} > ${result.clientWidth}`);
  if (result.violations.length) throw new Error(`axe violations: ${JSON.stringify(result.violations)}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  console.log("settings drawer narrow axe e2e passed");
}, { mcpLink: false, openDocument: false });
