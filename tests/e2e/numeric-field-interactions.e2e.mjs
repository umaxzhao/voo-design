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

  await field.focus();
  await field.fill("abc");
  await page.waitForTimeout(100);
  const invalid = await field.getAttribute("aria-invalid");
  const afterInvalid = await x();
  assert.equal(invalid, "true", "invalid draft is flagged");
  assert.equal(afterInvalid, 150, "invalid draft does not change geometry");
  const errorId = await field.getAttribute("aria-errormessage");
  assert.ok(errorId, "invalid input points at an error message");
  assert.match(await page.locator(`[id="${errorId}"]`).innerText(), /valid number/, "error text is present");
  assert.match(String(await field.getAttribute("title")), /valid number/, "hover title explains the error");
  await field.fill("200");
  await page.waitForTimeout(100);
  assert.equal(await field.getAttribute("aria-invalid"), null, "valid draft clears the flag");
  assert.equal(await field.getAttribute("aria-errormessage"), null, "valid draft clears the error reference");
  await field.evaluate((el) => el.blur());
  await page.waitForTimeout(150);
  assert.equal(await x(), 200);

  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 40, height: 40 }), id: "mixed-a" },
      { ...createRectNode({ x: 300, y: 200, width: 40, height: 40 }), id: "mixed-b" },
    ] });
    e.selectExactly(["mixed-a", "mixed-b"]);
  });
  await page.waitForTimeout(250);
  const mixed = page.getByRole("spinbutton", { name: "X", exact: true }).first();
  await mixed.waitFor();
  assert.match(String(await mixed.getAttribute("placeholder")), /Mixed/, "multi-selection shows a mixed field");
  await mixed.fill("50");
  await mixed.press("Enter");
  await page.waitForTimeout(200);
  const batch = await page.evaluate(() => ["mixed-a", "mixed-b"].map((id) => window.__vooEditor.getNode(id).x));
  assert.deepEqual(batch, [50, 50], `batch edit applies to every selected layer: ${batch}`);
  await page.evaluate(() => window.__vooEditor.undo());
  await page.waitForTimeout(150);
  const undoneBatch = await page.evaluate(() => ["mixed-a", "mixed-b"].map((id) => window.__vooEditor.getNode(id).x));
  assert.deepEqual(undoneBatch, [100, 300], `one undo restores the group: ${undoneBatch}`);

  const unitControls = await page.evaluate(() => document.querySelectorAll('[data-testid="editor-properties-panel"] select, [data-testid="editor-properties-panel"] [aria-label*="unit" i]').length);
  console.log(JSON.stringify({ passed: ["arrow step", "shift acceleration", "escape restore", "blur commit", "invalid flag", "mixed batch edit", "one-step undo"], arrow, shifted, escaped, blurred, unitControls }));
});
