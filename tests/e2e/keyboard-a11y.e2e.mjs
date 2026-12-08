// Keyboard and screen-reader contract for the comments panel and the mobile
// tools drawer: labelled dialog roles, focus moved in on open, Tab contained,
// Escape closing, and focus returned to the control that opened it.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const activeTestId = (page) =>
  page.evaluate(() => document.activeElement?.dataset?.testid ?? null);

const focusInside = (page, testId) =>
  page.evaluate((id) => {
    const dialog = document.querySelector(`[data-testid="${id}"]`);
    return Boolean(dialog && dialog.contains(document.activeElement));
  }, testId);

await withEditorBrowser(async ({ page }) => {
  const checks = [];

  // Wide layout: the comments entry lives in the top toolbar.
  const commentsToggle = page.getByTestId("editor-comments-toggle");
  await commentsToggle.focus();
  await page.keyboard.press("Enter");
  const commentsPanel = page.getByTestId("editor-comments-panel");
  await commentsPanel.waitFor();
  assert.equal(await commentsPanel.getAttribute("role"), "dialog");
  assert.equal(await commentsPanel.getAttribute("aria-modal"), "false");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "Close comments",
    "focus moves to the panel's close control",
  );
  for (let step = 0; step < 14; step += 1) await page.keyboard.press("Tab");
  assert.equal(await focusInside(page, "editor-comments-panel"), true, "Tab stays in the comments panel");
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("Shift+Tab");
  assert.equal(await focusInside(page, "editor-comments-panel"), true, "Shift+Tab stays in the comments panel");
  await page.keyboard.press("Escape");
  await commentsPanel.waitFor({ state: "hidden" });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  assert.equal(await activeTestId(page), "editor-comments-toggle", "Escape returns focus to the comments entry");
  checks.push("comments: labelled dialog, initial focus, trapped Tab/Shift+Tab, Escape closes and restores focus");

  // 641-1023px: both panels are grabber pills whose ARIA state follows the
  // hover/focus expansion.
  await page.setViewportSize({ width: 800, height: 700 });
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="design-editor"]')?.classList.contains("editor-compact-rail"));
  const layersRail = page.getByTestId("editor-layers-panel");
  assert.equal(await layersRail.getAttribute("aria-expanded"), "false");
  assert.ok(await layersRail.getAttribute("aria-controls"));
  await layersRail.hover();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="editor-layers-panel"]')?.getAttribute("aria-expanded") === "true");
  checks.push("compact rail: aria-expanded/aria-controls mirror the hover expansion");

  // Phone layout: the tools drawer is a modal with the same keyboard contract.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="design-editor"]')?.classList.contains("editor-narrow"));
  const toolsToggle = page.getByTestId("mobile-tools-toggle");
  await toolsToggle.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByTestId("mobile-edit-sheet");
  await sheet.waitFor();
  assert.equal(await sheet.getAttribute("role"), "dialog");
  assert.equal(await sheet.getAttribute("aria-modal"), "true");
  assert.equal(await focusInside(page, "mobile-edit-sheet"), true, "focus moves into the tools drawer");
  for (let step = 0; step < 30; step += 1) await page.keyboard.press("Tab");
  assert.equal(await focusInside(page, "mobile-edit-sheet"), true, "Tab stays in the tools drawer");
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  assert.equal(await activeTestId(page), "mobile-tools-toggle", "Escape returns focus to the tools button");
  checks.push("mobile tools: modal dialog, focus moved in, trapped Tab, Escape closes and restores focus");

  console.log(checks.join("\n"));
});
