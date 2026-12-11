import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 2400, height: 1400, nodes: [] });
    useDesignStore.setState({ editorCamera: { zoom: 0.5, panX: -300, panY: -200 }, pendingArtboardFitId: null });
    document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
  });
  await page.waitForTimeout(300);
  await page.keyboard.press("Shift+1");
  await page.waitForTimeout(400);
  const fit = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="editor-pages"]').getBoundingClientRect();
    const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    return { zoom: window.__vooEditor.getViewport().zoom,
      inside: board.left >= stage.left - 1 && board.top >= stage.top - 1 && board.right <= stage.right + 1 && board.bottom <= stage.bottom + 1 };
  });
  assert.ok(fit.zoom < 1 && fit.inside, `Shift+1 fits a large canvas: ${JSON.stringify(fit)}`);

  const reset = async (count) => page.evaluate(async (count) => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), width: 600, height: 400, nodes: Array.from({ length: count }, (_, index) => ({
      ...createRectNode({ x: 100 + index * 160, y: 100, width: 80, height: 60 }), id: `node-${index}`, name: `Node ${index}`,
    })) });
    e.selectExactly(Array.from({ length: count }, (_, index) => `node-${index}`));
    document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
  }, count);
  const count = () => page.evaluate(() => window.__vooEditor.getDocument().nodes.length);
  const checks = {};
  await reset(1); await page.keyboard.press(`${modifier}+c`); await page.keyboard.press(`${modifier}+v`); await page.waitForTimeout(250);
  checks.copyPaste = (await count()) === 2;
  await page.evaluate(() => window.__vooEditor.undo()); await page.waitForTimeout(200);
  checks.copyPasteUndo = (await count()) === 1;
  await reset(1); await page.keyboard.press(`${modifier}+d`); await page.waitForTimeout(250);
  checks.duplicate = (await count()) === 2;
  await reset(2); await page.keyboard.press(`${modifier}+g`); await page.waitForTimeout(250);
  checks.group = await page.evaluate(() => window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));
  await page.evaluate(() => window.__vooEditor.undo()); await page.waitForTimeout(200);
  checks.groupUndo = await page.evaluate(() => !window.__vooEditor.getDocument().nodes.some((node) => node.kind === "group"));
  await reset(1); await page.keyboard.press("Delete"); await page.waitForTimeout(300);
  checks.delete = (await count()) === 0;
  await page.keyboard.press(`${modifier}+z`); await page.waitForTimeout(300);
  checks.deleteUndo = (await count()) === 1;
  for (const [name, value] of Object.entries(checks)) assert.equal(value, true, `${name} failed`);
  console.log(JSON.stringify({ fit, checks }));
});
