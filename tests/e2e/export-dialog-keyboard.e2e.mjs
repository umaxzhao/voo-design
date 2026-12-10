// Export dialog keyboard walk: Tab order, Enter activation, Escape and focus return.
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

  const openDialog = async () => {
    await page.getByTestId("titlebar-export").click();
    await page.waitForTimeout(400);
    await page.locator('[role="dialog"]').last().waitFor({ timeout: 10_000 });
  };
  const focusInfo = () => page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
    return {
      inside: Boolean(dialog && dialog.contains(document.activeElement)),
      active: document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 24) || document.activeElement?.tagName,
    };
  });

  await openDialog();
  const start = await focusInfo();
  if (!start.inside) throw new Error(`Focus did not move into the Export dialog: ${start.active}`);

  const names = await page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
    return [...dialog.querySelectorAll("button:not([disabled]), input, select, [tabindex]:not([tabindex='-1'])")]
      .filter((node) => node.getClientRects().length)
      .map((node) => node.getAttribute("aria-label") || node.textContent?.trim().slice(0, 24) || node.tagName);
  });
  const seen = new Set();
  for (let step = 0; step < names.length + 5; step += 1) {
    await page.keyboard.press("Tab");
    const state = await focusInfo();
    if (!state.inside) throw new Error(`Tab escaped the Export dialog at step ${step}: ${state.active}`);
    seen.add(state.active);
  }
  console.log(JSON.stringify({ start, names, distinctStops: seen.size }));
  for (const name of names) {
    if (!seen.has(name)) throw new Error(`Control is not keyboard reachable: ${name}`);
  }

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const afterEscape = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="dialog"]')),
    active: document.activeElement?.getAttribute("data-testid") || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName,
  }));
  console.log("AFTER_ESCAPE", JSON.stringify(afterEscape));
  if (afterEscape.open) throw new Error("Escape did not close the Export dialog");
  if (afterEscape.active !== "titlebar-export") throw new Error(`Focus did not return after Escape: ${afterEscape.active}`);

  await openDialog();
  const cancel = page.getByRole("button", { name: /^Cancel$|^取消$/ }).first();
  await cancel.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const afterEnter = await page.evaluate(() => ({
    open: Boolean(document.querySelector('[role="dialog"]')),
    active: document.activeElement?.getAttribute("data-testid") || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName,
  }));
  console.log("AFTER_ENTER", JSON.stringify(afterEnter));
  if (afterEnter.open) throw new Error("Enter on Cancel did not close the Export dialog");
  if (afterEnter.active !== "titlebar-export") throw new Error(`Focus did not return after Enter: ${afterEnter.active}`);
  console.log("export dialog keyboard e2e passed");
}, { mcpLink: false, openDocument: false });
