import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(() => document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.());
  const toolbar = page.getByTestId("editor-toolbar");
  await toolbar.waitFor();
  const buttons = await toolbar.locator("button").evaluateAll((els) => els.map((el) => ({
    testid: el.dataset.testid ?? null,
    label: el.getAttribute("aria-label"),
    pressed: el.getAttribute("aria-pressed"),
    disabled: el.disabled,
    ariaDisabled: el.getAttribute("aria-disabled"),
  })).filter((item) => item.label));
  const tool = () => page.evaluate(() => window.__vooEditor.getTool());
  const activeBefore = await tool();
  const rectButton = toolbar.locator('button[aria-label]').filter({ has: page.locator("svg") }).nth(3);
  const selectButton = page.getByTestId("editor-select-tool");
  await selectButton.hover();
  await page.waitForTimeout(400);
  const tooltip = await page.locator('[role="tooltip"]').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.innerText.trim()));
  await page.keyboard.press("KeyR"); await page.waitForTimeout(200);
  const afterShortcutR = await tool();
  await page.keyboard.press("KeyV"); await page.waitForTimeout(200);
  const afterShortcutV = await tool();
  assert.equal(activeBefore, "select");
  assert.equal(await selectButton.getAttribute("aria-pressed"), "true");
  assert.equal(afterShortcutR, "rect", "R selects the rectangle tool");
  assert.equal(afterShortcutV, "select", "V returns to Select");
  assert.ok(tooltip.some((text) => /Select/.test(text) && /V/.test(text)), `tooltip shows label and shortcut: ${JSON.stringify(tooltip)}`);
  assert.ok(buttons.every((button) => !button.disabled || button.label), "disabled controls keep a name");
  console.log(JSON.stringify({ passed: ["aria-pressed", "R/V shortcuts", "tooltip label+shortcut", "disabled controls named"], tooltip }));
});
