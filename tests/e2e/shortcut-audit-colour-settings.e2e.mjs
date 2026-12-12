import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 80, height: 60, fill: "#123456" }), id: "target", name: "Target" },
    ] });
    e.selectExactly(["target"]);
    e.setColor("#112233");
    e.setBackgroundColor("#445566");
    document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
  });
  await page.waitForTimeout(250);
  const checks = {};
  await page.keyboard.press(`${modifier}+Backslash`); await page.waitForTimeout(150);
  checks.fillForeground = await page.evaluate(() => window.__vooEditor.getNode("target").fill === "#112233");
  await page.keyboard.press(`Alt+Backslash`); await page.waitForTimeout(150);
  checks.fillBackground = await page.evaluate(() => window.__vooEditor.getNode("target").fill === "#445566");

  const settings = () => page.evaluate(() => ({
    guides: localStorage.getItem("voo.editor.showGuides"),
    snap: localStorage.getItem("voo.editor.snapToGrid"),
    comments: document.querySelector('[data-testid="design-editor"]')?.dataset?.commentsOpen ?? null,
  }));
  const before = await settings();
  await page.keyboard.press(`${modifier}+;`); await page.waitForTimeout(200);
  const afterGuides = await settings();
  checks.guidesToggle = before.guides !== afterGuides.guides;
  await page.keyboard.press(`Alt+${modifier}+'`); await page.waitForTimeout(200);
  const afterSnap = await settings();
  checks.snapToggle = afterGuides.snap !== afterSnap.snap;
  await page.keyboard.press(`Alt+${modifier}+m`); await page.waitForTimeout(300);
  const afterComments = await settings();
  checks.commentsToggle = afterSnap.comments !== afterComments.comments;

  for (const [name, value] of Object.entries(checks)) assert.equal(value, true, `${name} failed: ${JSON.stringify({ before, afterGuides, afterSnap, afterComments })}`);
  console.log(JSON.stringify({ passed: Object.keys(checks), before, afterGuides, afterSnap, afterComments }));
});
