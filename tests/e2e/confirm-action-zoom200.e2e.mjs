// confirmAction host at 200% zoom (halved CSS viewport): layout + axe.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const axeSource = fs.readFileSync(new URL("./vendor/axe.min.js", import.meta.url), "utf8");

await withEditorBrowser(async ({ page }) => {
  // 200% browser zoom is equivalent to halving the CSS viewport.
  await page.setViewportSize({ width: 640, height: 400 });
  await page.evaluate(async () => {
    const { confirmAction } = await import("/src/canvas/components/confirm_action_service.js");
    window.__confirmResult = null;
    confirmAction({
      title: "Delete this page?",
      body: "This page and its content will be removed.",
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
    }).then((value) => { window.__confirmResult = value; });
  });
  await page.getByRole("dialog").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(300);

  const metrics = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const rect = dialog.getBoundingClientRect();
    const buttons = [...dialog.querySelectorAll("button:not([disabled])")].filter((button) => button.getClientRects().length);
    return {
      viewport: [window.innerWidth, window.innerHeight],
      dialog: { left: Math.round(rect.left), right: Math.round(rect.right), top: Math.round(rect.top), bottom: Math.round(rect.bottom) },
      documentScrollWidth: document.documentElement.scrollWidth,
      scrollWidth: dialog.scrollWidth,
      clientWidth: dialog.clientWidth,
      buttons: buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return { name: button.textContent.trim().slice(0, 20), left: Math.round(box.left), right: Math.round(box.right) };
      }),
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.viewport[0] !== 640) throw new Error(`Viewport is not the 200% equivalent: ${metrics.viewport}`);
  if (metrics.documentScrollWidth > metrics.viewport[0] + 1) throw new Error(`Page overflows horizontally: ${metrics.documentScrollWidth}`);
  if (metrics.dialog.left < 0 || metrics.dialog.right > metrics.viewport[0] + 1) throw new Error(`Dialog overflows: ${JSON.stringify(metrics.dialog)}`);
  if (metrics.scrollWidth > metrics.clientWidth + 1) throw new Error(`Dialog content overflows: ${metrics.scrollWidth} > ${metrics.clientWidth}`);
  if (!metrics.buttons.length) throw new Error("Confirm dialog has no buttons");
  for (const button of metrics.buttons) {
    if (button.left < 0 || button.right > metrics.viewport[0] + 1) throw new Error(`Button is out of the viewport: ${JSON.stringify(button)}`);
  }

  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => {
    const report = await window.axe.run(document.querySelector('[role="dialog"]'), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return report.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length }));
  });
  console.log("AXE", JSON.stringify(violations));
  if (violations.length) throw new Error(`axe violations: ${JSON.stringify(violations)}`);

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const closed = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="dialog"]')),
    result: window.__confirmResult,
  }));
  console.log("CLOSED", JSON.stringify(closed));
  if (closed.open) throw new Error("Escape did not close the confirm dialog");
  if (closed.result !== false) throw new Error(`Escape did not resolve false: ${closed.result}`);
  console.log("confirm action zoom 200 e2e passed");
}, { mcpLink: false, openDocument: false });
