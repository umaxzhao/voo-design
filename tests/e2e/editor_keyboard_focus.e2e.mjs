// External-keyboard focus order. Tab must walk the visible editor chrome and
// must keep working inside the settings drawer; Escape still closes it.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const active = () => page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { tag: "BODY" };
    const rect = el.getBoundingClientRect();
    return {
      tag: el.tagName,
      label: (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40),
      testid: el.getAttribute("data-testid"),
      x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height),
      inSettings: Boolean(el.closest('[data-testid="settings-drawer"]')),
    };
  });
  const tabOrder = async (count) => {
    const order = [];
    for (let index = 0; index < count; index += 1) {
      await page.keyboard.press("Tab");
      await page.waitForTimeout(60);
      order.push(await active());
    }
    return order;
  };

  await page.evaluate(() => document.activeElement?.blur?.());
  const order = await tabOrder(10);
  assert.equal(order.filter((entry) => entry.tag === "BODY").length, 0, `Tab reached no control: ${JSON.stringify(order)}`);
  assert.ok(new Set(order.map((entry) => entry.label)).size >= 6, `Tab did not walk distinct controls: ${JSON.stringify(order)}`);
  assert.ok(order.every((entry) => entry.w > 0 && entry.h > 0), `Tab focused a zero-size control: ${JSON.stringify(order)}`);
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert.ok(
    order.every((entry) => {
      const centreX = entry.x + entry.w / 2;
      const centreY = entry.y + entry.h / 2;
      return centreX >= 0 && centreX <= viewport.width && centreY >= 0 && centreY <= viewport.height;
    }),
    `Tab focused an off-screen control: ${JSON.stringify(order)}`,
  );

  const previous = await active();
  await page.keyboard.press("Shift+Tab");
  await page.waitForTimeout(60);
  const backward = await active();
  assert.notDeepEqual(backward, previous, "Shift+Tab did not move focus backwards");

  await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="Settings"]').click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-testid="settings-drawer"]').count(), 1, "settings drawer did not open");
  // Start from no focused control: Tab must still reach the drawer's controls.
  await page.evaluate(() => document.activeElement?.blur?.());
  const settingsOrder = await tabOrder(6);
  assert.ok(settingsOrder.filter((entry) => entry.inSettings).length >= 4, `Tab did not move inside the settings drawer: ${JSON.stringify(settingsOrder)}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  assert.equal(await page.locator('[data-testid="settings-drawer"]').count(), 0, "Escape did not close the settings drawer");

  console.log(JSON.stringify({
    passed: ["editor tab order", "shift+tab reverse", "settings drawer tab order", "escape closes settings"],
    order: order.map((entry) => entry.label),
    settingsOrder: settingsOrder.map((entry) => entry.label),
  }));
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
