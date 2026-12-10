// Mobile touch targets at 390px and 320px, in the editor's dark theme:
// titlebar, edit-sheet tools/undo/redo, layer rows, eye/lock, export chips and
// bot-menu pins must all be at least 44x44 CSS pixels without being clipped
// horizontally.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const targetsAt = (width) => withEditorBrowser(async ({ page }) => {
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({
      ...editor.getDocument(),
      isCanvasRoot: true,
      nodes: [{ id: "target-rect", kind: "rect", visible: true, x: 40, y: 40, width: 120, height: 80, fill: "#ff5a1f", name: "Target Rect" }],
    });
    editor.selectExactly(["target-rect"]);
  });
  await page.waitForTimeout(400);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme || "dark");
  assert.equal(theme, "dark", `expected the dark theme, got ${theme}`);
  const readSizes = (selector, scope = null) => page.evaluate(({ selector, scope }) => {
    const root = scope ? document.querySelector(scope) : document;
    return [...root.querySelectorAll(selector)].filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 1 && rect.height > 1 && style.visibility !== "hidden" && style.display !== "none";
    }).map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        id: (el.getAttribute("aria-label") || el.textContent || el.getAttribute("data-testid") || "").trim().replace(/\s+/g, " ").slice(0, 28),
        testid: el.getAttribute("data-testid"),
        x: Math.round(rect.x), right: Math.round(rect.right), w: Math.round(rect.width), h: Math.round(rect.height),
      };
    });
  }, { selector, scope });
  const passed = [];

  // Titlebar actions.
  const titlebar = await readSizes("button", '[data-testid="editor-top-bar"]');
  assert.ok(titlebar.length >= 5, `expected titlebar actions, got ${JSON.stringify(titlebar)}`);
  for (const control of titlebar) {
    assert.ok(control.w >= 44 && control.h >= 44, `titlebar ${control.id} is ${control.w}x${control.h}`);
    assert.ok(control.x >= 0 && control.right <= width, `titlebar ${control.id} is clipped: ${JSON.stringify(control)}`);
  }
  passed.push("titlebar >= 44x44 and unclipped");

  // Bot menu pins.
  await page.locator('[data-testid="design-bot-trigger"]').click();
  await page.waitForTimeout(400);
  const pins = await readSizes('[data-testid^="design-bot-pin-"]');
  assert.ok(pins.length >= 6, `expected bot pins, got ${JSON.stringify(pins)}`);
  for (const pin of pins) assert.ok(pin.w >= 44 && pin.h >= 44, `${pin.testid} is ${pin.w}x${pin.h}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  passed.push("bot-menu pins >= 44x44");

  // Edit sheet: tools, history, layer rows, eye/lock.
  await page.locator('[data-testid="mobile-tools-toggle"]').click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-testid="mobile-edit-sheet"]').count(), 1, "tools sheet did not open");
  const tools = await readSizes('[data-testid^="mobile-tool-"]');
  assert.ok(tools.length >= 12, `expected 12 tools, got ${tools.length}`);
  for (const tool of tools) assert.ok(tool.w >= 44 && tool.h >= 44, `tool ${tool.testid} is ${tool.w}x${tool.h}`);
  const history = (await readSizes("button", '[data-testid="mobile-edit-sheet"]')).filter((entry) => /^(undo|redo)$/i.test(entry.id));
  assert.equal(history.length, 2, `expected undo and redo, got ${JSON.stringify(history)}`);
  for (const action of history) assert.ok(action.w >= 44 && action.h >= 44, `${action.id} is ${action.w}x${action.h}`);
  const rows = await readSizes('[data-testid="mobile-layer-select"]', '[data-testid="mobile-edit-layers"]');
  assert.ok(rows.length >= 1, "no layer rows rendered");
  for (const row of rows) assert.ok(row.h >= 44, `layer row ${row.id} is ${row.h}px tall`);
  const layerActions = (await readSizes("button", '[data-testid="mobile-edit-layers"]')).filter((entry) => /layer/i.test(entry.id));
  assert.ok(layerActions.length >= 2, `expected eye and lock actions, got ${JSON.stringify(layerActions)}`);
  for (const action of layerActions) assert.ok(action.w >= 44 && action.h >= 44, `${action.id} is ${action.w}x${action.h}`);
  const overflow = await page.evaluate(() => ({ innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  assert.ok(overflow.scrollWidth <= overflow.innerWidth, `page overflows horizontally: ${JSON.stringify(overflow)}`);
  passed.push("tools/undo/redo/layer rows/eye/lock >= 44x44", "no horizontal overflow");

  // Export format chips.
  await page.evaluate(() => document.querySelector('[data-testid="mobile-tools-toggle"]')?.click());
  await page.waitForTimeout(400);
  await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="More actions"]').click();
  await page.waitForTimeout(300);
  await page.getByRole("menuitem", { name: "Export" }).click();
  await page.locator('[data-testid="design-export-dialog"]').waitFor();
  const exportButtons = await readSizes("button", '[data-testid="design-export-dialog"]');
  assert.ok(exportButtons.length >= 15, `expected export options, got ${exportButtons.length}`);
  for (const control of exportButtons) assert.ok(control.w >= 44 && control.h >= 44, `export ${control.id} is ${control.w}x${control.h}`);
  await page.keyboard.press("Escape");
  passed.push("export chips >= 44x44");

  console.log(JSON.stringify({
    width,
    theme,
    passed,
    titlebar: titlebar.map((entry) => `${entry.id}:${entry.w}x${entry.h}`),
    pins: pins.length,
    tools: tools.length,
    layerRow: rows[0],
    layerActions: layerActions.map((entry) => `${entry.id}:${entry.w}x${entry.h}`),
    exportButtons: exportButtons.length,
  }));
}, { viewport: { width, height: 844 }, hasTouch: true, isMobile: true });

for (const width of [390, 320]) await targetsAt(width);
