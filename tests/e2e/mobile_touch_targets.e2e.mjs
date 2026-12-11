// Mobile touch targets in the editor's dark theme: titlebar, edit-sheet
// tools/undo/redo, layer rows, eye/lock, export chips and bot-menu pins must
// all be at least 44x44 CSS pixels without being clipped horizontally.
// Runs in portrait, in landscape and with simulated notch insets. At 844px
// wide the app uses its desktop layout, so mobile-only surfaces are reported
// as skipped instead of failing.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const SCENARIOS = [
  { label: "portrait-390", width: 390, height: 844 },
  { label: "portrait-320", width: 320, height: 844 },
  { label: "landscape-844x390", width: 844, height: 390 },
  { label: "portrait-390-notch", width: 390, height: 844, insets: { top: 47, bottom: 34 } },
  { label: "landscape-844x390-notch", width: 844, height: 390, insets: { left: 47, right: 47, bottom: 21 } },
  { label: "boundary-640x1024", width: 640, height: 1024 },
  { label: "boundary-641x1024", width: 641, height: 1024 },
  { label: "boundary-767x1024", width: 767, height: 1024 },
  { label: "tablet-portrait-768x1024", width: 768, height: 1024 },
  { label: "tablet-landscape-1024x768", width: 1024, height: 768 },
  { label: "desktop-1440x900", width: 1440, height: 900 },
];

const targetsAt = (scenario) => withEditorBrowser(async ({ page }) => {
  const { label, width, height, insets } = scenario;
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
  const layout = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    mobileLayout: matchMedia("(max-width: 768px)").matches,
    theme: document.documentElement.dataset.theme || "dark",
    safeArea: (() => {
      const probe = document.createElement("div");
      probe.style.cssText = "position:fixed;top:0;left:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
      document.body.appendChild(probe);
      const style = getComputedStyle(probe);
      const value = { top: style.paddingTop, right: style.paddingRight, bottom: style.paddingBottom, left: style.paddingLeft };
      probe.remove();
      return value;
    })(),
  }));
  assert.equal(layout.theme, "dark", `${label}: expected the dark theme, got ${layout.theme}`);
  if (insets) {
    assert.equal(layout.safeArea.top, insets.top ? `${insets.top}px` : "0px", `${label}: top safe-area was not applied: ${JSON.stringify(layout.safeArea)}`);
    assert.equal(layout.safeArea.right, insets.right ? `${insets.right}px` : "0px", `${label}: right safe-area was not applied: ${JSON.stringify(layout.safeArea)}`);
  }
  const present = async (selector) => (await page.locator(selector).count()) > 0;
  const visible = async (selector) => page.locator(selector).first().isVisible().catch(() => false);
  const readSizes = (selector, scope = null) => page.evaluate(({ selector, scope }) => {
    const root = scope ? document.querySelector(scope) : document;
    if (!root) return [];
    return [...root.querySelectorAll(selector)].filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 1 && rect.height > 1 && style.visibility !== "hidden" && style.display !== "none";
    }).map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        id: (el.getAttribute("aria-label") || el.textContent || el.getAttribute("data-testid") || "").trim().replace(/\s+/g, " ").slice(0, 28),
        testid: el.getAttribute("data-testid"),
        x: Math.round(rect.x), y: Math.round(rect.y), right: Math.round(rect.right), bottom: Math.round(rect.bottom),
        w: Math.round(rect.width), h: Math.round(rect.height),
      };
    });
  }, { selector, scope });
  const passed = [];
  const skipped = [];

  // Titlebar actions.
  const titlebar = await readSizes("button", '[data-testid="editor-top-bar"]');
  assert.ok(titlebar.length >= 5, `${label}: expected titlebar actions, got ${JSON.stringify(titlebar)}`);
  for (const control of titlebar) {
    assert.ok(control.w >= 44 && control.h >= 44, `${label}: titlebar ${control.id} is ${control.w}x${control.h}`);
    assert.ok(control.x >= 0 && control.right <= layout.width, `${label}: titlebar ${control.id} is clipped: ${JSON.stringify(control)}`);
    if (insets) {
      assert.ok(control.x >= (insets.left ?? 0) - 2, `${label}: titlebar ${control.id} starts inside the left inset: ${JSON.stringify(control)}`);
      assert.ok(control.right <= layout.width - (insets.right ?? 0) + 2, `${label}: titlebar ${control.id} ends inside the right inset: ${JSON.stringify(control)}`);
      assert.ok(control.y >= (insets.top ?? 0) - 2, `${label}: titlebar ${control.id} starts inside the top inset: ${JSON.stringify(control)}`);
    }
  }
  passed.push("titlebar >= 44x44 and unclipped");

  // Bot menu pins (mobile layout only).
  let pins = [];
  if (await visible('[data-testid="design-bot-trigger"]')) {
    await page.locator('[data-testid="design-bot-trigger"]').click();
    await page.waitForTimeout(400);
    pins = await readSizes('[data-testid^="design-bot-pin-"]');
    assert.ok(pins.length >= 6, `${label}: expected bot pins, got ${JSON.stringify(pins)}`);
    for (const pin of pins) assert.ok(pin.w >= 44 && pin.h >= 44, `${label}: ${pin.testid} is ${pin.w}x${pin.h}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    passed.push("bot-menu pins >= 44x44");
  } else {
    skipped.push("bot menu");
  }

  // Edit sheet: tools, history, layer rows, eye/lock (mobile layout only).
  let tools = [], rows = [], layerActions = [];
  if (await visible('[data-testid="mobile-tools-toggle"]')) {
    await page.locator('[data-testid="mobile-tools-toggle"]').click();
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[data-testid="mobile-edit-sheet"]').count(), 1, `${label}: tools sheet did not open`);
    tools = await readSizes('[data-testid^="mobile-tool-"]');
    assert.ok(tools.length >= 12, `${label}: expected 12 tools, got ${tools.length}`);
    for (const tool of tools) assert.ok(tool.w >= 44 && tool.h >= 44, `${label}: tool ${tool.testid} is ${tool.w}x${tool.h}`);
    const history = (await readSizes("button", '[data-testid="mobile-edit-sheet"]')).filter((entry) => /^(undo|redo)$/i.test(entry.id));
    assert.equal(history.length, 2, `${label}: expected undo and redo, got ${JSON.stringify(history)}`);
    for (const action of history) assert.ok(action.w >= 44 && action.h >= 44, `${label}: ${action.id} is ${action.w}x${action.h}`);
    rows = await readSizes('[data-testid="mobile-layer-select"]', '[data-testid="mobile-edit-layers"]');
    assert.ok(rows.length >= 1, `${label}: no layer rows rendered`);
    for (const row of rows) assert.ok(row.h >= 44, `${label}: layer row ${row.id} is ${row.h}px tall`);
    layerActions = (await readSizes("button", '[data-testid="mobile-edit-layers"]')).filter((entry) => /layer/i.test(entry.id));
    assert.ok(layerActions.length >= 2, `${label}: expected eye and lock actions, got ${JSON.stringify(layerActions)}`);
    for (const action of layerActions) assert.ok(action.w >= 44 && action.h >= 44, `${label}: ${action.id} is ${action.w}x${action.h}`);
    await page.evaluate(() => document.querySelector('[data-testid="mobile-tools-toggle"]')?.click());
    await page.waitForTimeout(400);
    passed.push("tools/undo/redo/layer rows/eye/lock >= 44x44");
  } else {
    skipped.push("mobile edit sheet");
  }

  // Export format chips: direct Export button, or through More actions.
  if (await visible('[data-testid="editor-top-bar"] button[aria-label="Export"]')) {
    await page.locator('[data-testid="editor-top-bar"] button[aria-label="Export"]').click();
  } else {
    await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="More actions"]').click();
    await page.waitForTimeout(300);
    await page.getByRole("menuitem", { name: "Export" }).click();
  }
  await page.locator('[data-testid="design-export-dialog"]').waitFor();
  const exportRect = await page.locator('[data-testid="design-export-dialog"]').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { x: Math.round(rect.x), right: Math.round(rect.right), y: Math.round(rect.y), bottom: Math.round(rect.bottom) };
  });
  if (insets) {
    assert.ok(exportRect.x >= (insets.left ?? 0) - 2, `${label}: export dialog starts inside the left inset: ${JSON.stringify(exportRect)}`);
    assert.ok(exportRect.right <= layout.width - (insets.right ?? 0) + 2, `${label}: export dialog ends inside the right inset: ${JSON.stringify(exportRect)}`);
    assert.ok(exportRect.y >= (insets.top ?? 0) - 2, `${label}: export dialog starts inside the top inset: ${JSON.stringify(exportRect)}`);
    assert.ok(exportRect.bottom <= layout.height - (insets.bottom ?? 0) + 2, `${label}: export dialog ends inside the bottom inset: ${JSON.stringify(exportRect)}`);
  }
  const exportButtons = await readSizes("button", '[data-testid="design-export-dialog"]');
  assert.ok(exportButtons.length >= 15, `${label}: expected export options, got ${exportButtons.length}`);
  for (const control of exportButtons) assert.ok(control.w >= 44 && control.h >= 44, `${label}: export ${control.id} is ${control.w}x${control.h}`);
  await page.keyboard.press("Escape");
  passed.push("export chips >= 44x44");

  const pageOverflow = await page.evaluate(() => ({ innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  assert.ok(pageOverflow.scrollWidth <= pageOverflow.innerWidth, `${label}: page overflows horizontally: ${JSON.stringify(pageOverflow)}`);
  passed.push("no horizontal overflow");

  console.log(JSON.stringify({
    label,
    layout: layout.mobileLayout ? "mobile" : "desktop",
    theme: layout.theme,
    safeArea: layout.safeArea,
    passed,
    skipped,
    titlebar: titlebar.map((entry) => `${entry.id}:${entry.w}x${entry.h}`),
    pins: pins.length,
    tools: tools.length,
    layerRow: rows[0] ?? null,
    layerActions: layerActions.map((entry) => `${entry.id}:${entry.w}x${entry.h}`),
    exportButtons: exportButtons.length,
    exportRect,
  }));
}, {
  hasTouch: true,
  isMobile: true,
  viewport: { width: scenario.width, height: scenario.height },
  ...(scenario.insets ? {
    preparePage: async (page) => {
      const client = await page.context().newCDPSession(page);
      await client.send("Emulation.setSafeAreaInsetsOverride", { insets: scenario.insets });
    },
  } : {}),
});

for (const scenario of SCENARIOS) await targetsAt(scenario);
