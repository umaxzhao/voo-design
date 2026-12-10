import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, origin }) => {
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60, fill: "#ff0000" }), id: "target", name: "Target" },
    ] });
    e.selectExactly(["target"]);
    useDesignStore.setState({ editorCamera: { zoom: 1, panX: 120, panY: 80 }, pendingArtboardFitId: null });
  });
  await page.waitForTimeout(300);
  const field = page.getByRole("spinbutton", { name: "X", exact: true }).first();
  await field.waitFor();
  const x = () => page.evaluate(() => window.__vooEditor.getNode("target").x);

  await field.fill("140"); await field.press("Enter"); await page.waitForTimeout(150);
  assert.equal(await x(), 140, "Enter commits");
  assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "X", "Enter blurs the field");

  await field.fill("250"); await page.waitForTimeout(100);
  const preview = await x();
  await field.press("Escape"); await page.waitForTimeout(150);
  assert.equal(preview, 250, "typing previews");
  assert.equal(await x(), 140, "Escape restores the committed value");
  assert.equal(await field.inputValue(), "140", "Escape restores the draft");

  await field.focus();
  const sequence = [];
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("Tab"); await page.waitForTimeout(80);
    sequence.push(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")));
  }
  assert.deepEqual(sequence, ["Y", "Add keyframe", "Add keyframe"], `Tab order: ${JSON.stringify(sequence)}`);

  const wField = page.getByRole("spinbutton", { name: "W", exact: true }).first();
  await wField.focus();
  const whSequence = [];
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press("Tab"); await page.waitForTimeout(80);
    whSequence.push(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")));
  }
  assert.deepEqual(whSequence, ["H", "Lock aspect ratio", "Add keyframe", "Add keyframe"], `W/H order: ${JSON.stringify(whSequence)}`);

  const rField = page.getByRole("spinbutton", { name: "Rotation", exact: true }).first();
  await rField.focus();
  const rsSequence = [];
  for (let step = 0; step < 2; step += 1) {
    await page.keyboard.press("Tab"); await page.waitForTimeout(80);
    rsSequence.push(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")));
  }
  assert.deepEqual(rsSequence, ["Shear", "Add keyframe"], `R/S order: ${JSON.stringify(rsSequence)}`);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.evaluate(() => navigator.clipboard.writeText("123"));
  await field.focus();
  await page.keyboard.press("ControlOrMeta+V");
  await page.waitForTimeout(150);
  await field.evaluate((el) => el.blur());
  await page.waitForTimeout(150);
  assert.equal(await x(), 123, "valid paste commits");

  await page.evaluate(() => navigator.clipboard.writeText("abc"));
  await field.focus();
  await page.keyboard.press("ControlOrMeta+V");
  await page.waitForTimeout(150);
  assert.equal(await field.getAttribute("aria-invalid"), "true", "invalid paste is flagged");
  assert.equal(await x(), 123, "invalid paste does not change geometry");
  console.log(JSON.stringify({ passed: ["Enter commit", "Enter blur", "Escape restore", "Tab order X-Y-keyframes", "valid paste", "invalid paste"], sequence, whSequence, rsSequence }));
});
