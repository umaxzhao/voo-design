import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const reset = async () => {
    await page.evaluate(async () => {
      const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
      const e = window.__vooEditor;
      e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: ["a", "b", "c"].map((id, index) => ({
        ...createRectNode({ x: 100 + index * 160, y: 100, width: 80, height: 60 }), id, name: id.toUpperCase(),
      })) });
      e.selectExactly(["b"]);
      document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
    });
    await page.waitForTimeout(200);
  };
  const order = () => page.evaluate(() => window.__vooEditor.getDocument().nodes.map((node) => node.id));
  const checks = {};
  await reset();
  const base = await order();
  await page.keyboard.press("]"); await page.waitForTimeout(150);
  checks.bringForward = JSON.stringify(await order()) !== JSON.stringify(base);
  await page.evaluate(() => window.__vooEditor.undo()); await page.waitForTimeout(150);
  checks.bringForwardUndo = JSON.stringify(await order()) === JSON.stringify(base);

  await reset();
  await page.keyboard.press("["); await page.waitForTimeout(150);
  checks.sendBackward = JSON.stringify(await order()) !== JSON.stringify(base);
  await page.evaluate(() => window.__vooEditor.undo()); await page.waitForTimeout(150);

  await reset();
  await page.keyboard.press(`${modifier}+]`); await page.waitForTimeout(150);
  checks.toFront = (await order()).at(-1) === "b";
  await page.evaluate(() => window.__vooEditor.undo()); await page.waitForTimeout(150);

  await reset();
  await page.keyboard.press(`${modifier}+[`); await page.waitForTimeout(150);
  checks.toBack = (await order())[0] === "b";
  await page.evaluate(() => window.__vooEditor.undo()); await page.waitForTimeout(150);

  await reset();
  await page.keyboard.press("5"); await page.waitForTimeout(150);
  checks.opacityDigit = await page.evaluate(() => Math.round((window.__vooEditor.getNode("b").opacity ?? 1) * 100) === 50);
  await page.evaluate(() => window.__vooEditor.undo()); await page.waitForTimeout(150);
  checks.opacityUndo = await page.evaluate(() => Math.round((window.__vooEditor.getNode("b").opacity ?? 1) * 100) === 100);

  for (const [name, value] of Object.entries(checks)) assert.equal(value, true, `${name} failed`);
  console.log(JSON.stringify({ passed: Object.keys(checks) }));
});
