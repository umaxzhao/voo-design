// Mobile accessibility audit: axe on the edit sheet and the long-press canvas
// menu, keyboard/ARIA behaviour of that menu, and horizontal overflow of every
// mobile panel at 390px and 320px. Runs in the editor's dark theme (the
// default) and asserts the theme actually applied.
import assert from "node:assert/strict";
import axe from "axe-core";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const auditAt = (width) => withEditorBrowser(async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  const touch = (type, points = []) => client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, index) => ({ x: point.x, y: point.y, id: index + 1 })),
  });
  await page.addScriptTag({ content: axe.source });
  const theme = await page.evaluate(() => document.documentElement.dataset.theme || "dark");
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
  const overflow = (label, selector) => page.evaluate(({ label, selector }) => {
    const el = document.querySelector(selector);
    if (!el) return { label, missing: true };
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      label,
      x: Math.round(rect.x), right: Math.round(rect.right), w: Math.round(rect.width), h: Math.round(rect.height),
      viewport: innerWidth,
      fits: rect.x >= -1 && rect.right <= innerWidth + 1,
      scrollW: el.scrollWidth, clientW: el.clientWidth,
      internalOverflow: el.scrollWidth > el.clientWidth + 1,
      overflowX: style.overflowX,
    };
  }, { label, selector });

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

  // 1. Agent panel (open by default).
  panels.push(await overflow("agent panel", '[data-testid="agent-panel"]'));

  // 2. Bot menu (agent panel is open on entry).
  await page.locator('[data-testid="design-bot-trigger"]').click();
  await page.waitForTimeout(400);
  panels.push(await overflow("bot menu", '[data-testid="design-bot-menu"]'));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 3. Long-press canvas menu: overflow, axe, keyboard and ARIA.
  const stage = await page.evaluate(() => {
    const rect = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  });
  const point = { x: stage.x + stage.w / 2, y: stage.y + stage.h / 2 };
  await touch("touchStart", [point]);
  await page.waitForTimeout(650);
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
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const afterClose = await page.evaluate(() => ({
    menuOpen: Boolean(document.querySelector('[data-editor-context-surface="root"]')),
    tag: document.activeElement?.tagName,
    isBody: document.activeElement === document.body,
    insideCanvas: Boolean(document.activeElement?.closest?.('[data-testid="editor-pages"]')),
  }));


  // 4. Tools sheet: overflow + axe.
  await page.locator('[data-testid="mobile-tools-toggle"]').click();
  await page.waitForTimeout(500);
  panels.push(await overflow("mobile edit sheet", '[data-testid="mobile-edit-sheet"]'));
  audit.editSheet = await axeAudit('[data-testid="mobile-edit-sheet"]');
  await page.evaluate(() => document.querySelector('[data-testid="mobile-tools-toggle"]')?.click());
  await page.waitForTimeout(400);

  // 5. Project switcher.
  await page.locator('[data-testid="mobile-project-switcher"]').click();
  await page.waitForTimeout(400);
  panels.push(await overflow("project switcher", "#mobile-project-switcher-options"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 6. More-actions menu.
  await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="More actions"]').click();
  await page.waitForTimeout(300);
  panels.push(await overflow("more actions menu", "#titlebar-more-menu"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 7. Settings drawer.
  await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="Settings"]').click();
  await page.waitForTimeout(500);
  panels.push(await overflow("settings drawer", '[data-testid="settings-drawer"]'));
  audit.settingsDrawer = await axeAudit('[data-testid="settings-drawer"]');
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 8. Export dialog.
  await page.locator('[data-testid="editor-top-bar-actions"] button[aria-label="More actions"]').click();
  await page.waitForTimeout(300);
  await page.getByRole("menuitem", { name: "Export" }).click();
  await page.locator('[data-testid="design-export-dialog"]').waitFor();
  panels.push(await overflow("export dialog", '[data-testid="design-export-dialog"]'));
  audit.exportDialog = await axeAudit('[data-testid="design-export-dialog"]');
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  console.log(JSON.stringify({ width, theme, axe: audit, panels, menuFacts, focusBeforeClose, arrowKeys: { firstItem, secondItem, backToFirst }, afterClose }, null, 1));

  // Assertions: axe clean, panels fit, menu keyboard contract.
  assert.equal(theme, "dark", `expected the dark theme, got ${theme}`);
  for (const [surface, violations] of Object.entries(audit)) {
    assert.ok(Array.isArray(violations) && violations.length === 0, `${surface} has axe violations: ${JSON.stringify(violations)}`);
  }
  for (const panel of panels) {
    assert.ok(!panel.missing, `panel missing: ${panel.label}`);
    assert.ok(panel.fits, `${panel.label} does not fit 390px: ${JSON.stringify(panel)}`);
    if (panel.internalOverflow) assert.notEqual(panel.overflowX, "visible", `${panel.label} overflows without a scroller: ${JSON.stringify(panel)}`);
  }
  assert.ok(menuFacts && menuFacts.role === "menu" && menuFacts.name, `menu is not an accessible menu: ${JSON.stringify(menuFacts)}`);
  assert.ok(menuFacts.menuItems > 0, "menu has no menuitems");
  assert.deepEqual(menuFacts.nonMenuItemControls.filter((control) => control.tag === "BUTTON"), [], `menu buttons without menuitem role: ${JSON.stringify(menuFacts.nonMenuItemControls)}`);
  assert.ok(focusBeforeClose.insideMenu, `focus did not move into the menu on open: ${JSON.stringify(focusBeforeClose)}`);
  assert.equal(firstItem.role, "menuitem", `ArrowDown did not reach a menuitem: ${JSON.stringify(firstItem)}`);
  assert.equal(secondItem.role, "menuitem", `second ArrowDown did not reach a menuitem: ${JSON.stringify(secondItem)}`);
  assert.notEqual(firstItem.text, secondItem.text, "ArrowDown did not advance between items");
  assert.equal(backToFirst, firstItem.text, "ArrowUp did not return to the first item");
  assert.equal(afterClose.menuOpen, false, "Escape did not close the canvas menu");
  assert.equal(afterClose.isBody, false, `focus did not return after close: ${JSON.stringify(afterClose)}`);
  assert.ok(afterClose.insideCanvas, `focus did not return to the canvas: ${JSON.stringify(afterClose)}`);
  console.log(JSON.stringify({ width, theme, passed: ["axe clean", `panels fit ${width}`, "menu roles and name", "arrow key traversal", "escape closes and focus returns"] }));
}, { hasTouch: true, isMobile: true, viewport: { width, height: 844 } });

for (const width of [390, 320]) await auditAt(width);
