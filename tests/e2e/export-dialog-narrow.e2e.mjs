// Export dialog at 390px: no horizontal overflow and every button reachable.
import fs from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const bytes = fs.readFileSync(new URL("../../docs/examples/form-poster.voo", import.meta.url));

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async ({ b64, name }) => {
    const binary = atob(b64);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const mod = await import("/src/canvas/store/open-project.js");
    await mod.openVooProject({ fileOrPath: new File([data], name) });
  }, { b64: bytes.toString("base64"), name: "form-poster.voo" });
  await page.waitForTimeout(800);
  // At 390px the title-bar Export button is hidden; the "more" menu is the entry.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const more = page.locator(".app-title-mobile-more > button").first();
  await more.waitFor({ timeout: 10_000 });
  const moreLabel = await more.getAttribute("aria-label");
  await more.click();
  const exportItem = page.getByTestId("titlebar-export-menu-item");
  await exportItem.waitFor({ timeout: 10_000 });
  if (!(await exportItem.isVisible())) throw new Error("Export menu entry is not visible at 390px");
  await exportItem.click();
  await page.waitForTimeout(700);

  const metrics = await page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
    if (!dialog) return null;
    const rect = dialog.getBoundingClientRect();
    const buttons = [...dialog.querySelectorAll("button:not([disabled])")].filter((button) => button.getClientRects().length);
    return {
      viewport: window.innerWidth,
      dialog: { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), scrollWidth: dialog.scrollWidth, clientWidth: dialog.clientWidth },
      documentScrollWidth: document.documentElement.scrollWidth,
      buttons: buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return { name: button.getAttribute("aria-label") || button.textContent.trim().slice(0, 24), left: Math.round(box.left), right: Math.round(box.right) };
      }),
    };
  });
  console.log(JSON.stringify(metrics));
  if (!metrics) throw new Error("Export dialog did not open");
  if (metrics.viewport !== 390) throw new Error(`Viewport is not 390: ${metrics.viewport}`);
  if (metrics.documentScrollWidth > metrics.viewport + 1) throw new Error(`Page overflows horizontally: ${metrics.documentScrollWidth}`);
  if (metrics.dialog.left < 0 || metrics.dialog.right > metrics.viewport + 1) throw new Error(`Dialog overflows the viewport: ${JSON.stringify(metrics.dialog)}`);
  if (metrics.dialog.scrollWidth > metrics.dialog.clientWidth + 1) throw new Error(`Dialog content overflows horizontally: ${metrics.dialog.scrollWidth} > ${metrics.dialog.clientWidth}`);
  if (!metrics.buttons.length) throw new Error("Export dialog has no enabled buttons");
  for (const button of metrics.buttons) {
    if (button.left < 0 || button.right > metrics.viewport + 1) throw new Error(`Button is out of the viewport: ${JSON.stringify(button)}`);
  }

  // Keyboard: every enabled button is reachable with Tab.
  const reached = new Set();
  const names = metrics.buttons.map((button) => button.name);
  for (let step = 0; step < names.length + 6; step += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const node = document.activeElement;
      return node?.getAttribute("aria-label") || node?.textContent?.trim().slice(0, 24) || node?.tagName;
    });
    reached.add(focused);
  }
  console.log(JSON.stringify({ names, reached: [...reached] }));
  for (const name of names) {
    if (!reached.has(name)) throw new Error(`Button is not keyboard reachable: ${name}`);
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="dialog"]')),
    active: document.activeElement?.getAttribute("data-testid") || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName,
  }));
  console.log("AFTER", JSON.stringify(after));
  if (after.open) throw new Error("Escape did not close the Export dialog");
  if (after.active !== moreLabel) throw new Error(`Focus did not return to the More trigger: ${after.active} != ${moreLabel}`);
  console.log("export dialog narrow e2e passed");
}, { mcpLink: false, openDocument: false });
