// External-keyboard focus order at phone width. Tab must walk the visible
// chrome in reading order - title bar, canvas, floating controls, agent panel -
// wrap back to the top, reverse with Shift+Tab, keep working inside the tools
// sheet, and keep working inside the settings drawer.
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
      sections: ["editor-top-bar", "editor-pages", "agent-panel", "mobile-edit-sheet", "editor-toolbar", "editor-contextual-taskbar"]
        .filter((id) => el.closest(`[data-testid="${id}"]`)),
      inSettings: Boolean(el.closest('[data-testid="settings-drawer"]')),
      inSheet: Boolean(el.closest('[data-testid="mobile-edit-sheet"]')),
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
  const identity = (entry) => entry.testid || entry.label;

  // Full cycle from a clean start: title bar -> canvas -> floating controls
  // -> agent panel -> wrap. Recorded once and asserted as a sequence.
  await page.evaluate(() => document.activeElement?.blur?.());
  const cycle = [];
  let wrapAt = -1;
  for (let index = 0; index < 60; index += 1) {
    await page.keyboard.press("Tab");
    await page.waitForTimeout(40);
    const entry = await active();
    if (entry.tag === "BODY" && wrapAt < 0) wrapAt = cycle.length;
    cycle.push(entry);
    if (wrapAt >= 0 && cycle.length > wrapAt + 4) break;
  }
  assert.ok(wrapAt > 0, `Tab never wrapped through the document: ${JSON.stringify(cycle)}`);
  const beforeWrap = cycle.slice(0, wrapAt);
  const afterWrap = cycle.slice(wrapAt + 1);
  assert.deepEqual(afterWrap.slice(0, 4).map(identity), beforeWrap.slice(0, 4).map(identity), "the cycle does not repeat from the top");
  assert.ok(beforeWrap.length >= 15, `the tab cycle is unexpectedly short: ${JSON.stringify(beforeWrap.map(identity))}`);
  assert.ok(new Set(beforeWrap.map((entry) => entry.label)).size >= 6, `Tab did not walk distinct controls: ${JSON.stringify(beforeWrap)}`);
  assert.ok(beforeWrap.every((entry) => entry.w > 1 && entry.h > 1), `Tab focused a zero-size control: ${JSON.stringify(beforeWrap)}`);
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert.ok(
    beforeWrap.every((entry) => {
      const centreX = entry.x + entry.w / 2;
      const centreY = entry.y + entry.h / 2;
      return centreX >= 0 && centreX <= viewport.width && centreY >= 0 && centreY <= viewport.height;
    }),
    `Tab focused an off-screen control: ${JSON.stringify(beforeWrap)}`,
  );
  assert.equal(viewport.width, 390, "this contract is recorded at 390px");

  const titlebar = beforeWrap.slice(0, 5);
  assert.ok(titlebar.every((entry) => entry.sections.includes("editor-top-bar")),
    `the first five stops are not the title bar: ${JSON.stringify(titlebar)}`);
  assert.deepEqual(titlebar.map(identity), [
    "Home / Welcome", "mobile-project-switcher", "editor-comments-toggle", "More actions", "Settings",
  ], `title bar order changed: ${JSON.stringify(titlebar.map(identity))}`);
  const canvasIndex = beforeWrap.findIndex((entry) => entry.testid === "editor-pages");
  assert.equal(canvasIndex, 5, `the canvas is not the stop after the title bar: ${JSON.stringify(beforeWrap.map(identity))}`);
  const toolsIndex = beforeWrap.findIndex((entry) => entry.testid === "mobile-tools-toggle");
  const perchIndex = beforeWrap.findIndex((entry) => entry.testid === "mobile-bot-perch");
  const handleIndex = beforeWrap.findIndex((entry) => entry.testid === "mobile-split-handle");
  const panelIndex = beforeWrap.findIndex((entry) => entry.sections.includes("agent-panel"));
  assert.ok(toolsIndex > canvasIndex, "the tools toggle comes before the canvas");
  assert.ok(perchIndex > -1 && handleIndex > perchIndex,
    `the bot perch does not precede the split handle: ${JSON.stringify(beforeWrap.map(identity))}`);
  assert.ok(beforeWrap[perchIndex].y < beforeWrap[handleIndex].y,
    `DOM order does not match visual order: perch y=${beforeWrap[perchIndex].y}, handle y=${beforeWrap[handleIndex].y}`);
  assert.ok(panelIndex > handleIndex, "the agent panel comes before the split handle");
  assert.ok(beforeWrap.some((entry) => entry.label.startsWith("Describe what to create")), "the composer is unreachable");

  // And back: Shift+Tab from the canvas returns to the last title bar control.
  await page.locator('[data-testid="editor-pages"]').focus();
  await page.keyboard.press("Shift+Tab");
  await page.waitForTimeout(60);
  assert.equal((await active()).label, "Settings", "Shift+Tab from the canvas did not return to the last title bar control");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(60);
  assert.equal((await active()).testid, "editor-pages", "Tab from the title bar did not return to the canvas");

  // Tools sheet: focus moves in, its controls are reachable, Escape returns.
  const toolsToggle = page.getByTestId("mobile-tools-toggle");
  await toolsToggle.focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("mobile-edit-sheet").waitFor();
  await page.waitForTimeout(200);
  const sheetEnter = await active();
  assert.equal(sheetEnter.inSheet, true, `focus did not move into the tools sheet: ${JSON.stringify(sheetEnter)}`);
  const sheetOrder = await tabOrder(12);
  assert.ok(sheetOrder.every((entry) => entry.inSheet), `Tab escaped the tools sheet: ${JSON.stringify(sheetOrder)}`);
  assert.ok(sheetOrder.some((entry) => entry.testid?.startsWith("mobile-tool-")), "no tool button reachable in the sheet");
  await page.keyboard.press("Escape");
  await page.getByTestId("mobile-edit-sheet").waitFor({ state: "hidden" });
  await page.waitForTimeout(200);
  assert.equal((await active()).testid, "mobile-tools-toggle", "Escape did not return focus to the tools toggle");

  // Settings drawer keeps its own order contract.
  await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="Settings"]').click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-testid="settings-drawer"]').count(), 1, "settings drawer did not open");
  await page.evaluate(() => document.activeElement?.blur?.());
  const settingsOrder = await tabOrder(6);
  assert.ok(settingsOrder.filter((entry) => entry.inSettings).length >= 4, `Tab did not move inside the settings drawer: ${JSON.stringify(settingsOrder)}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  assert.equal(await page.locator('[data-testid="settings-drawer"]').count(), 0, "Escape did not close the settings drawer");

  console.log(JSON.stringify({
    passed: ["editor tab order", "full cycle order", "shift+tab reverse", "tools sheet order", "settings drawer tab order", "escape restores focus"],
    order: beforeWrap.map((entry) => entry.testid || entry.label),
    sheetOrder: sheetOrder.map((entry) => entry.testid || entry.label),
    settingsOrder: settingsOrder.map((entry) => entry.label),
  }, null, 1));
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
