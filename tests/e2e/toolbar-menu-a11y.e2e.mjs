import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "a" },
      { ...createRectNode({ x: 260, y: 100, width: 80, height: 60 }), id: "b" },
    ] });
    e.selectExactly(["a", "b"]);
    document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
  });
  await page.waitForTimeout(300);

  // Tab is reserved for focus navigation; Cmd/Ctrl+\ toggles the panels.
  await page.keyboard.press("Control+\\"); await page.waitForTimeout(200);
  const hidden = { count: await page.getByTestId("editor-show-panels-left").count(), expanded: await page.getByTestId("editor-show-panels-left").getAttribute("aria-expanded").catch(() => null) };
  assert.equal(hidden.count, 1, "Control+\\ hides the panels");
  assert.equal(hidden.expanded, "false");
  await page.keyboard.press("Control+\\"); await page.waitForTimeout(200);
  assert.equal(await page.getByTestId("editor-show-panels-left").count(), 0, "Control+\\ restores the panels");

  const pressed = page.locator('[data-testid="editor-properties-panel"] [aria-pressed]');
  const pressedCount = await pressed.count();
  assert.ok(pressedCount >= 2, `axis toggles expose aria-pressed: ${pressedCount}`);
  const inactive = page.locator('[data-testid="editor-properties-panel"] [aria-pressed="false"]').first();
  const axisName = await inactive.getAttribute("aria-label");
  await inactive.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  assert.equal(await page.getByRole("button", { name: axisName, exact: true }).getAttribute("aria-pressed"), "true", "Enter activates the focused axis");

  const trigger = page.getByTestId("editor-more-menu-trigger");
  await trigger.click();
  const menu = page.getByTestId("editor-more-menu");
  await menu.waitFor();
  assert.equal(await trigger.getAttribute("aria-expanded"), "true");
  const firstFocus = await page.evaluate(() => ({ role: document.activeElement?.getAttribute("role"), text: document.activeElement?.innerText?.trim().slice(0, 30) }));
  assert.equal(firstFocus.role, "menuitem", "opening focuses a menu item");
  await page.keyboard.press("ArrowDown"); await page.waitForTimeout(100);
  const secondFocus = await page.evaluate(() => document.activeElement?.innerText?.trim().slice(0, 30));
  assert.notEqual(secondFocus, firstFocus.text, "ArrowDown moves focus");
  await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  assert.equal(await menu.count(), 0, "Escape closes the menu");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "editor-more-menu-trigger", "Escape returns focus");
  console.log(JSON.stringify({ passed: ["Control+\\ toggles panels", "aria-expanded", "axis aria-pressed", "Enter toggles axis", "menu focus", "ArrowDown", "Escape restores focus"], hidden, pressedCount }));
});
