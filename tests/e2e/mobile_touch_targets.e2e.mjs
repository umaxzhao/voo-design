// Mobile edit-sheet touch targets: tools, undo/redo, layer rows and the
// eye/lock actions must each be at least 44x44 CSS pixels at 390px width.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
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
  await page.locator('[data-testid="mobile-tools-toggle"]').click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-testid="mobile-edit-sheet"]').count(), 1, "tools sheet did not open");

  const measured = await page.evaluate(() => {
    const size = (el) => {
      const rect = el.getBoundingClientRect();
      return { w: Math.round(rect.width), h: Math.round(rect.height) };
    };
    const sheet = document.querySelector('[data-testid="mobile-edit-sheet"]');
    const layers = document.querySelector('[data-testid="mobile-edit-layers"]');
    const tools = [...sheet.querySelectorAll('[data-testid^="mobile-tool-"]')].map((el) => ({ id: el.dataset.testid, ...size(el) }));
    const history = [...sheet.querySelectorAll("button")].filter((el) => /^(undo|redo)$/i.test(el.getAttribute("aria-label") || "")).map((el) => ({ id: el.getAttribute("aria-label"), ...size(el) }));
    const rows = [...layers.querySelectorAll('[role="button"]')].map((el) => ({ id: (el.textContent || "").trim().slice(0, 20), ...size(el) }));
    const layerActions = [...layers.querySelectorAll("button")].filter((el) => /layer/i.test(el.getAttribute("aria-label") || "")).map((el) => ({ id: el.getAttribute("aria-label"), ...size(el) }));
    return { tools, history, rows, layerActions, overflow: { innerWidth, scrollWidth: document.documentElement.scrollWidth } };
  });

  assert.ok(measured.tools.length >= 12, `expected 12 tools, got ${measured.tools.length}`);
  for (const tool of measured.tools) assert.ok(tool.w >= 44 && tool.h >= 44, `tool ${tool.id} is ${tool.w}x${tool.h}`);
  assert.equal(measured.history.length, 2, `expected undo and redo, got ${JSON.stringify(measured.history)}`);
  for (const action of measured.history) assert.ok(action.w >= 44 && action.h >= 44, `${action.id} is ${action.w}x${action.h}`);
  assert.ok(measured.rows.length >= 1, "no layer rows rendered");
  for (const row of measured.rows) assert.ok(row.h >= 44, `layer row ${row.id} is ${row.h}px tall`);
  assert.ok(measured.layerActions.length >= 2, `expected eye and lock actions, got ${JSON.stringify(measured.layerActions)}`);
  for (const action of measured.layerActions) assert.ok(action.w >= 44 && action.h >= 44, `${action.id} is ${action.w}x${action.h}`);
  assert.ok(measured.overflow.scrollWidth <= measured.overflow.innerWidth, `page overflows horizontally: ${JSON.stringify(measured.overflow)}`);

  console.log(JSON.stringify({
    passed: ["tools >= 44x44", "undo/redo >= 44x44", "layer rows >= 44 tall", "eye/lock >= 44x44", "no horizontal overflow"],
    tools: measured.tools.length, history: measured.history, rows: measured.rows, layerActions: measured.layerActions,
  }));
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
