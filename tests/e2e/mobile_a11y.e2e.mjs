// Mobile accessibility audit: axe on the edit sheet and the long-press canvas
// menu, keyboard/ARIA behaviour of that menu, and horizontal overflow of every
// mounted panel in portrait, in landscape and with simulated notch insets.
// Runs in the editor's dark theme (the default) and asserts the theme applied.
//
// At 844px wide (a phone in landscape) the app's responsive breakpoint
// (max-width: 768px) selects the desktop layout, so the mobile-only sheet is
// not mounted; each surface is reported as skipped instead of failing.
import assert from "node:assert/strict";
import axe from "axe-core";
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

const auditAt = (scenario) => withEditorBrowser(async ({ page }) => {
  const { label, width, height, insets } = scenario;
  const client = await page.context().newCDPSession(page);
  const touch = (type, points = []) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, index) => ({ x: point.x, y: point.y, id: index + 1 })),
  });
  await page.addScriptTag({ content: axe.source });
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
  const present = async (selector) => (await page.locator(selector).count()) > 0;
  const visible = async (selector) => page.locator(selector).first().isVisible().catch(() => false);
  const axeAudit = (selector) => page.evaluate(async (contextSelector) => {
    const context = document.querySelector(contextSelector);
    if (!context) return { error: `missing ${contextSelector}` };
    const result = await window.axe.run(context, { resultTypes: ["violations"], runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 5).map((node) => ({ target: node.target.join(" "), summary: node.failureSummary?.split("\n").slice(0, 3).join(" ") })),
      count: violation.nodes.length,
    }));
  }, selector);
  const overflow = (panelLabel, selector) => page.evaluate(({ panelLabel, selector }) => {
    const el = document.querySelector(selector);
    if (!el) return { label: panelLabel, missing: true };
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      label: panelLabel,
      x: Math.round(rect.x), right: Math.round(rect.right), y: Math.round(rect.y), bottom: Math.round(rect.bottom),
      w: Math.round(rect.width), h: Math.round(rect.height),
      viewport: innerWidth,
      fits: rect.x >= -1 && rect.right <= innerWidth + 1,
      scrollW: el.scrollWidth, clientW: el.clientWidth,
      internalOverflow: el.scrollWidth > el.clientWidth + 1,
      overflowX: style.overflowX,
    };
  }, { panelLabel, selector });
  const panel = async (panelLabel, selector) => {
    if (!await present(selector)) return { label: panelLabel, skipped: "not mounted in this layout" };
    return overflow(panelLabel, selector);
  };

  // Deterministic document so menus have real items.
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({
      ...editor.getDocument(),
      isCanvasRoot: true,
      nodes: [
        { id: "a11y-frame", kind: "group", isFrame: true, frame: true, visible: true, x: 40, y: 40, width: 300, height: 240, fill: "#1a1a1a", name: "A11y Frame" },
        { id: "a11y-rect", kind: "rect", parentId: "a11y-frame", visible: true, x: 70, y: 80, width: 120, height: 80, fill: "#ff5a1f", name: "A11y Rect" },
      ],
    });
    editor.selectExactly(["a11y-rect"]);
  });
  await page.waitForTimeout(400);

  const audit = {};
  const panels = [];

  // 1. Agent panel (open by default on mobile).
  panels.push(await panel("agent panel", '[data-testid="agent-panel"]'));

  // 2. Bot menu.
  if (await visible('[data-testid="design-bot-trigger"]')) {
    await page.locator('[data-testid="design-bot-trigger"]').click();
    await page.waitForTimeout(400);
    panels.push(await panel("bot menu", '[data-testid="design-bot-menu"]'));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } else {
    panels.push({ label: "bot menu", skipped: "not mounted in this layout" });
  }

  // 3. Long-press canvas menu: overflow, axe, keyboard and ARIA.
  // Pick a point that is really canvas: at 768px the layers/properties panels
  // float over the left half and the geometric centre lands on a panel.
  const point = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]');
    const rect = stage.getBoundingClientRect();
    // Touch adjustment retargets a press to a nearby button even when
    // elementFromPoint says canvas, so keep a margin around every control.
    const margin = 20;
    const obstacles = [...document.querySelectorAll('button, input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')]
      .map((el) => el.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0);
    const clear = (x, y) => obstacles.every((box) =>
      x < box.left - margin || x > box.right + margin || y < box.top - margin || y > box.bottom + margin);
    for (let gy = 0.2; gy <= 0.81; gy += 0.1) {
      for (let gx = 0.2; gx <= 0.81; gx += 0.1) {
        const x = rect.x + rect.width * gx;
        const y = rect.y + rect.height * gy;
        const el = document.elementFromPoint(x, y);
        if (el && stage.contains(el) && clear(x, y)) return { x, y };
      }
    }
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await touch("touchStart", [point]);
  // The menu chunk is lazy: wait for a real item instead of a fixed delay
  // (a cold Vite transform made the old 650ms flaky on the first scenario).
  await page.locator('[data-editor-context-surface="root"] [role="menuitem"]').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(100);
  const focusBeforeClose = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    role: document.activeElement?.getAttribute?.("role"),
    testid: document.activeElement?.getAttribute?.("data-testid"),
    insideMenu: Boolean(document.activeElement?.closest?.('[data-editor-context-surface="root"]')),
  }));
  panels.push(await overflow("long-press canvas menu", '[data-editor-context-surface="root"]'));
  audit.longPressMenu = await axeAudit('[data-editor-context-surface="root"]');
  const menuFacts = await page.evaluate(() => {
    const root = document.querySelector('[data-editor-context-surface="root"]');
    if (!root) return null;
    const items = [...root.querySelectorAll("button, [role]")].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1;
    });
    return {
      role: root.getAttribute("role"),
      name: root.getAttribute("aria-label"),
      menuItems: root.querySelectorAll('[role="menuitem"]').length,
      nonMenuItemControls: items.filter((el) => el.getAttribute("role") !== "menuitem").map((el) => ({ tag: el.tagName, role: el.getAttribute("role"), label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30) })),
    };
  });
  // Arrow-key traversal.
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(100);
  const firstItem = await page.evaluate(() => ({ role: document.activeElement?.getAttribute("role"), text: (document.activeElement?.textContent || "").trim().slice(0, 30) }));
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(100);
  const secondItem = await page.evaluate(() => ({ role: document.activeElement?.getAttribute("role"), text: (document.activeElement?.textContent || "").trim().slice(0, 30) }));
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(100);
  const backToFirst = await page.evaluate(() => (document.activeElement?.textContent || "").trim().slice(0, 30));
  // Lift the finger, then Escape closes and returns focus.
  await touch("touchEnd", []);
  await page.waitForTimeout(200);
  // Lifting the finger synthesises a click at the press point. The menu opens
  // under that point, so the click must not activate the item underneath.
  const afterLift = await page.evaluate(() => ({
    menuOpen: Boolean(document.querySelector('[data-editor-context-surface="root"]')),
    active: document.activeElement?.tagName,
  }));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const afterClose = await page.evaluate(() => ({
    menuOpen: Boolean(document.querySelector('[data-editor-context-surface="root"]')),
    tag: document.activeElement?.tagName,
    isBody: document.activeElement === document.body,
    insideCanvas: Boolean(document.activeElement?.closest?.('[data-testid="editor-pages"]')),
  }));

  // 4. Tools sheet (mobile layout only): overflow + axe.
  if (await visible('[data-testid="mobile-tools-toggle"]')) {
    await page.locator('[data-testid="mobile-tools-toggle"]').click();
    await page.waitForTimeout(500);
    panels.push(await panel("mobile edit sheet", '[data-testid="mobile-edit-sheet"]'));
    audit.editSheet = await axeAudit('[data-testid="mobile-edit-sheet"]');
    await page.evaluate(() => document.querySelector('[data-testid="mobile-tools-toggle"]')?.click());
    await page.waitForTimeout(400);
  } else {
    panels.push({ label: "mobile edit sheet", skipped: "not mounted in this layout" });
  }

  // 5. Project switcher.
  if (await visible('[data-testid="mobile-project-switcher"]')) {
    await page.locator('[data-testid="mobile-project-switcher"]').click();
    await page.waitForTimeout(400);
    panels.push(await panel("project switcher", "#mobile-project-switcher-options"));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } else {
    panels.push({ label: "project switcher", skipped: "not mounted in this layout" });
  }

  // 6. More-actions menu.
  if (await visible('[data-testid="editor-top-bar-actions"] button[aria-label="More actions"]')) {
    await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="More actions"]').click();
    await page.waitForTimeout(300);
    panels.push(await panel("more actions menu", "#titlebar-more-menu"));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } else {
    panels.push({ label: "more actions menu", skipped: "not mounted in this layout" });
  }

  // 7. Settings drawer.
  const settingsButton = await visible('[data-testid="editor-top-bar-actions"] button[aria-label="Settings"]')
    ? '[data-testid="editor-top-bar-actions"] button[aria-label="Settings"]'
    : '[data-testid="editor-top-bar"] button[aria-label="Settings"]';
  await page.locator(settingsButton).click();
  await page.waitForTimeout(500);
  panels.push(await overflow("settings drawer", '[data-testid="settings-drawer"]'));
  audit.settingsDrawer = await axeAudit('[data-testid="settings-drawer"]');
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 8. Export dialog: direct Export button when the titlebar shows one,
  // otherwise through the More-actions menu.
  if (await visible('[data-testid="editor-top-bar"] button[aria-label="Export"]')) {
    await page.locator('[data-testid="editor-top-bar"] button[aria-label="Export"]').click();
  } else {
    await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="More actions"]').click();
    await page.waitForTimeout(300);
    await page.getByRole("menuitem", { name: "Export" }).click();
  }
  await page.locator('[data-testid="design-export-dialog"]').waitFor();
  panels.push(await overflow("export dialog", '[data-testid="design-export-dialog"]'));
  audit.exportDialog = await axeAudit('[data-testid="design-export-dialog"]');
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // Panels are measured against the viewport; record where that crosses a notch.
  // Centred portalled dialogs must clear it on both axes; bottom-anchored
  // sheets legitimately reach the viewport edge and pad their content instead.
  const VERTICAL_SAFE = new Set(["settings drawer", "export dialog"]);
  const inViewport = (entry) => !entry.skipped && !entry.missing;
  const outsideSafeArea = insets
    ? panels.filter((entry) => inViewport(entry) &&
        (entry.x < (insets.left ?? 0) - 2 || entry.right > layout.width - (insets.right ?? 0) + 2))
      .map((entry) => `${entry.label} ${entry.x}..${entry.right}`)
    : [];
  const outsideSafeAreaY = insets
    ? panels.filter((entry) => inViewport(entry) && VERTICAL_SAFE.has(entry.label) &&
        (entry.y < (insets.top ?? 0) - 2 || entry.bottom > layout.height - (insets.bottom ?? 0) + 2))
      .map((entry) => `${entry.label} ${entry.y}..${entry.bottom}`)
    : [];
  console.log(JSON.stringify({ label, layout, insets: insets ?? null, axe: audit, panels, outsideSafeArea, outsideSafeAreaY, menuFacts, focusBeforeClose, arrowKeys: { firstItem, secondItem, backToFirst }, afterClose }, null, 1));

  // Assertions: dark theme, axe clean, mounted panels fit, menu keyboard contract.
  assert.equal(layout.theme, "dark", `${label}: expected the dark theme, got ${layout.theme}`);
  if (insets) {
    const expectedTop = insets.top ? `${insets.top}px` : "0px";
    const expectedRight = insets.right ? `${insets.right}px` : "0px";
    assert.equal(layout.safeArea.top, expectedTop, `${label}: top safe-area was not applied: ${JSON.stringify(layout.safeArea)}`);
    assert.equal(layout.safeArea.right, expectedRight, `${label}: right safe-area was not applied: ${JSON.stringify(layout.safeArea)}`);
  }
  for (const [surface, violations] of Object.entries(audit)) {
    assert.ok(Array.isArray(violations) && violations.length === 0, `${label}: ${surface} has axe violations: ${JSON.stringify(violations)}`);
  }
  for (const entry of panels) {
    if (entry.skipped) continue;
    assert.ok(!entry.missing, `${label}: panel missing: ${entry.label}`);
    assert.ok(entry.fits, `${label}: ${entry.label} does not fit ${layout.width}px: ${JSON.stringify(entry)}`);
    if (entry.internalOverflow) assert.notEqual(entry.overflowX, "visible", `${label}: ${entry.label} overflows without a scroller: ${JSON.stringify(entry)}`);
  }
  // Every inset scenario must keep panels inside the notch on the horizontal
  // axis, in the desktop layout at 844px as well as the mobile one.
  if (insets) {
    assert.deepEqual(outsideSafeArea, [], `${label}: panels outside the safe area: ${outsideSafeArea.join(", ")}`);
    assert.deepEqual(outsideSafeAreaY, [], `${label}: dialogs outside the safe area vertically: ${outsideSafeAreaY.join(", ")}`);
  }
  assert.ok(menuFacts && menuFacts.role === "menu" && menuFacts.name, `${label}: menu is not an accessible menu: ${JSON.stringify(menuFacts)}`);
  assert.ok(menuFacts.menuItems > 0, `${label}: menu has no menuitems`);
  assert.deepEqual(menuFacts.nonMenuItemControls.filter((control) => control.tag === "BUTTON"), [], `${label}: menu buttons without menuitem role: ${JSON.stringify(menuFacts.nonMenuItemControls)}`);
  assert.ok(focusBeforeClose.insideMenu, `${label}: focus did not move into the menu on open: ${JSON.stringify(focusBeforeClose)}`);
  assert.equal(firstItem.role, "menuitem", `${label}: ArrowDown did not reach a menuitem: ${JSON.stringify(firstItem)}`);
  assert.equal(secondItem.role, "menuitem", `${label}: second ArrowDown did not reach a menuitem: ${JSON.stringify(secondItem)}`);
  assert.notEqual(firstItem.text, secondItem.text, `${label}: ArrowDown did not advance between items`);
  assert.equal(backToFirst, firstItem.text, `${label}: ArrowUp did not return to the first item`);
  assert.equal(afterLift.menuOpen, true, `${label}: lifting the finger activated the menu item under it: ${JSON.stringify(afterLift)}`);
  assert.equal(afterClose.menuOpen, false, `${label}: Escape did not close the canvas menu`);
  assert.equal(afterClose.isBody, false, `${label}: focus did not return after close: ${JSON.stringify(afterClose)}`);
  assert.ok(afterClose.insideCanvas, `${label}: focus did not return to the canvas: ${JSON.stringify(afterClose)}`);
  console.log(JSON.stringify({ label, layout: layout.mobileLayout ? "mobile" : "desktop", theme: layout.theme, passed: ["axe clean", `panels fit ${layout.width}`, "menu roles and name", "arrow key traversal", "escape closes and focus returns"] }));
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

for (const scenario of SCENARIOS) await auditAt(scenario);
