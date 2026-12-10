import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60, fill: "#ff0000" }), id: "field-target", name: "Field target" },
    ] });
    e.selectExactly(["field-target"]);
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 120, panY: 80 }, pendingArtboardFitId: null });
  });
  await page.waitForTimeout(300);
  const field = page.getByRole("spinbutton", { name: "X", exact: true }).first();
  await field.waitFor();
  const x = () => page.evaluate(() => window.__vooEditor.getNode("field-target").x);

  await field.focus();
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(100);
  const arrow = await x();
  await page.keyboard.press("Shift+ArrowUp");
  await page.waitForTimeout(100);
  const shifted = await x();
  assert.equal(arrow, 101, `ArrowUp steps one unit: ${arrow}`);
  assert.equal(shifted, 111, `Shift+ArrowUp steps ten units: ${shifted}`);

  await field.fill("250");
  await page.waitForTimeout(100);
  const preview = await x();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  const escaped = await x();
  assert.equal(preview, 250, `typing previews live: ${preview}`);
  assert.equal(escaped, 111, `Escape restores the committed value: ${escaped}`);

  await field.fill("150");
  await page.waitForTimeout(100);
  await field.evaluate((el) => el.blur());
  await page.waitForTimeout(150);
  const blurred = await x();
  assert.equal(blurred, 150, `blur commits: ${blurred}`);

  const unitControls = await page.evaluate(() => document.querySelectorAll('[data-testid="editor-properties-panel"] select, [data-testid="editor-properties-panel"] [aria-label*="unit" i]').length);
  console.log(JSON.stringify({ passed: ["arrow step", "shift acceleration", "escape restore", "blur commit"], arrow, shifted, escaped, blurred, unitControls }));
});
