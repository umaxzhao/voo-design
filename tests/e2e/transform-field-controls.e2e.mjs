import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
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
  const read = () => page.evaluate(() => { const n = window.__vooEditor.getNode("target"); return { x: n.x, y: n.y, width: n.width, height: n.height }; });

  const xField = page.getByRole("spinbutton", { name: "X", exact: true }).first();
  await xField.waitFor();
  const label = xField.locator("xpath=..").locator('[data-inspector-part="label"]').first();
  const box = await label.boundingBox();
  const beforeScrub = await read();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const afterScrub = await read();
  assert.notEqual(afterScrub.x, beforeScrub.x, "label scrub changes X");

  await page.evaluate(() => window.__vooEditor.updateNode("target", { x: 100 }));
  await page.waitForTimeout(150);
  await page.keyboard.down("Shift");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.waitForTimeout(200);
  const afterShiftScrub = await read();
  assert.ok(afterShiftScrub.x - 100 > (afterScrub.x - beforeScrub.x) * 3, `Shift accelerates: ${JSON.stringify({ afterScrub, afterShiftScrub })}`);

  const lock = page.getByRole("button", { name: "Lock aspect ratio", exact: true });
  assert.equal(await lock.getAttribute("aria-pressed"), "true", "ratio lock starts on for a shape");
  const width = page.getByRole("spinbutton", { name: "W", exact: true }).first();
  await width.fill("160"); await width.press("Enter");
  await page.waitForTimeout(200);
  const locked = await read();
  assert.equal(locked.width, 160);
  assert.ok(Math.abs(locked.height - 120) < 1, `locked height follows width: ${JSON.stringify(locked)}`);
  await lock.click();
  await page.waitForTimeout(150);
  assert.equal(await lock.getAttribute("aria-pressed"), "false", "second click unlocks");
  await width.fill("200"); await width.press("Enter");
  await page.waitForTimeout(200);
  const unlocked = await read();
  assert.equal(unlocked.width, 200);
  assert.ok(Math.abs(unlocked.height - locked.height) < 1, `unlocked height stays: ${JSON.stringify(unlocked)}`);

  await page.evaluate(() => window.__vooEditor.updateNode("target", { x: 100, y: 100, rotation: 30, shear: 10, flipH: true }));
  await page.waitForTimeout(150);
  const beforeReset = await page.evaluate(() => { const n = window.__vooEditor.getNode("target"); return { x: n.x, y: n.y, rotation: n.rotation, shear: n.shear, flipH: n.flipH }; });
  await page.getByTestId("transform-reset").click();
  await page.waitForTimeout(200);
  const afterReset = await page.evaluate(() => { const n = window.__vooEditor.getNode("target"); return { x: n.x, y: n.y, rotation: n.rotation, shear: n.shear, flipH: Boolean(n.flipH) }; });
  assert.deepEqual(afterReset, { x: 0, y: 0, rotation: 0, shear: 0, flipH: false }, `identity reset: ${JSON.stringify(afterReset)}`);
  await page.evaluate(() => window.__vooEditor.undo());
  await page.waitForTimeout(150);
  const resetUndone = await page.evaluate(() => { const n = window.__vooEditor.getNode("target"); return { x: n.x, y: n.y, rotation: n.rotation, shear: n.shear, flipH: n.flipH }; });
  assert.deepEqual(resetUndone, beforeReset, "one undo restores the transform");
  console.log(JSON.stringify({ passed: ["label scrub", "Shift acceleration", "ratio lock", "ratio unlock", "identity reset", "reset undo"], beforeScrub, afterScrub, afterShiftScrub, locked, unlocked, beforeReset, afterReset }));
});
