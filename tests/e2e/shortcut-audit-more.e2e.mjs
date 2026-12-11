// Five more cheatsheet entries checked against the real editor bindings.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const reset = async () => {
    await page.evaluate(async () => {
      const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
      const e = window.__vooEditor;
      e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
        { ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "target", name: "Target" },
        { ...createRectNode({ x: 300, y: 100, width: 80, height: 60 }), id: "other", name: "Other" },
      ] });
      e.selectExactly(["target"]);
      document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
    });
    await page.waitForTimeout(200);
  };
  const checks = {};
  await reset();
  await page.keyboard.press(`${modifier}+a`); await page.waitForTimeout(150);
  checks.selectAll = await page.evaluate(() => window.__vooEditor.getSelectedIds().length === window.__vooEditor.getDocument().nodes.length);

  await reset();
  const x = await page.evaluate(() => window.__vooEditor.getNode("target").x);
  await page.keyboard.press("ArrowRight"); await page.waitForTimeout(150);
  checks.nudge = (await page.evaluate(() => window.__vooEditor.getNode("target").x)) === x + 1;

  await reset();
  await page.keyboard.press(`${modifier}+r`); await page.waitForTimeout(200);
  checks.rename = (await page.locator('input[aria-label="Rename layer"]').count()) === 1;
  await page.keyboard.press("Escape");

  await reset();
  await page.keyboard.press(`${modifier}+k`); await page.waitForTimeout(250);
  checks.palette = (await page.getByTestId("command-palette").count()) === 1;
  await page.keyboard.press("Escape");

  await reset();
  await page.keyboard.press(`${modifier}+f`); await page.waitForTimeout(250);
  checks.find = (await page.getByTestId("find-replace-bar").count()) === 1;
  await page.keyboard.press("Escape");

  for (const [name, value] of Object.entries(checks)) assert.equal(value, true, `${name} failed`);
  console.log(JSON.stringify({ passed: Object.keys(checks) }));
});
