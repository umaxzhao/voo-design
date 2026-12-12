// Real-browser check for mobile text editing with the on-screen keyboard:
// shrinking the visual viewport must lift the textarea (and the caret it owns)
// back into view, and closing the keyboard must restore its position.
import assert from "node:assert/strict";

import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, errors }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // No Bot split: the canvas keeps the room a phone gives it while typing.
  await page.evaluate(async () => {
    const { AGENT_ENABLED_SETTING, updateEditorSetting } = await import("/src/canvas/use_editor_setting.js");
    updateEditorSetting(AGENT_ENABLED_SETTING, false);
  });

  await page.evaluate(async () => {
    const { createTextNode } = await import("/src/canvas/editor/scene_model.js");
    const editor = window.__vooEditor;
    editor.setViewport?.({ zoom: 1, panX: 0, panY: 0 });
    const text = {
      ...createTextNode({ x: 80, y: 500, width: 220, height: 90, text: "Mobile caret", fontSize: 32, fill: "#ffffff" }),
      id: "keyboard-text",
    };
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes, text] });
    editor.select("keyboard-text");
    editor.beginTextEdit("keyboard-text");
  });

  const textarea = page.locator('[data-canvas-text-overlay="true"]');
  await textarea.waitFor();
  await page.waitForTimeout(150);
  const initial = await textarea.boundingBox();
  assert.ok(initial, "the text overlay has a box");
  assert.ok(initial.y > 400, `fixture sits low enough to be covered: ${initial.y}`);

  // A real keyboard shrinks only the visual viewport; page scale reproduces
  // that exactly (layout viewport stays 390 x 844) without a layout reflow.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-canvas-text-overlay="true"]');
    const visual = window.visualViewport;
    if (!element || !visual) return false;
    const rect = element.getBoundingClientRect();
    return rect.bottom <= visual.offsetTop + visual.height - 7;
  }, null, { timeout: 5000 });

  const shifted = await textarea.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const visual = window.visualViewport;
    return {
      top: rect.top,
      bottom: rect.bottom,
      visibleTop: visual.offsetTop,
      visibleBottom: visual.offsetTop + visual.height,
      focused: document.activeElement === element,
      styleTop: parseFloat(getComputedStyle(element).top),
      overflowY: getComputedStyle(element).overflowY,
      maxHeight: getComputedStyle(element).maxHeight,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    };
  });
  assert.equal(shifted.focused, true, "the textarea keeps the caret");
  assert.ok(shifted.top >= shifted.visibleTop - 1, `textarea top ${shifted.top} inside ${shifted.visibleTop}`);
  assert.ok(shifted.bottom <= shifted.visibleBottom - 7, `textarea bottom ${shifted.bottom} above keyboard ${shifted.visibleBottom}`);
  assert.ok(shifted.styleTop < initial.y, "the overlay moved up from its document position");
  assert.equal(shifted.overflowY, "auto", "a long text box scrolls instead of growing behind the keyboard");
  assert.notEqual(shifted.maxHeight, "none");
  assert.ok(shifted.scrollHeight <= shifted.clientHeight + 1, "the caret line fits inside the visible box");
  // Closing the keyboard restores the document-aligned position.
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
  await page.waitForFunction((top) => {
    const element = document.querySelector('[data-canvas-text-overlay="true"]');
    return element && Math.abs(element.getBoundingClientRect().top - top) <= 1;
  }, initial.y, { timeout: 5000 });

  assert.deepEqual(errors, []);
  console.log("mobile text overlay follows the visual viewport while typing.");
});
