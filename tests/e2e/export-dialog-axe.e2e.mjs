// axe + keyboard audit of the Export dialog opened from the title bar.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");
const bytes = fs.readFileSync(new URL("../../docs/examples/form-poster.voo", import.meta.url));

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async ({ b64, name }) => {
    const binary = atob(b64);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const mod = await import("/src/canvas/store/open-project.js");
    await mod.openVooProject({ fileOrPath: new File([data], name) });
  }, { b64: bytes.toString("base64"), name: "form-poster.voo" });
  await page.waitForTimeout(800);
  const trigger = page.getByTestId("titlebar-export");
  await trigger.click();
  await page.waitForTimeout(400);
  const dialog = page.locator('[role="dialog"]').last();
  const opened = await dialog.isVisible();
  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => {
    const target = [...document.querySelectorAll('[role="dialog"]')].at(-1);
    const report = await window.axe.run(target, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return report.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length }));
  });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="dialog"]')),
    active: document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName,
  }));
  console.log(JSON.stringify({ opened, violations, after }));
  if (!opened) throw new Error("Export dialog did not open");
  if (violations.length) throw new Error(`axe violations: ${JSON.stringify(violations)}`);
  if (after.open) throw new Error("Escape did not close the Export dialog");
  if (after.active !== "titlebar-export") throw new Error(`Focus did not return to the Export trigger: ${after.active}`);
  console.log("export dialog axe e2e passed");
}, { mcpLink: false, openDocument: false });
