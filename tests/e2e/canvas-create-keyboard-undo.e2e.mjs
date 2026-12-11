import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const start = await page.evaluate(() => {
    const e = window.__vooEditor;
    e.setTool("select");
    const p = e.toScreenPoint(220, 220);
    return { x: p.x, y: p.y };
  });

  // Shape tool: draw, then undo.
  await page.keyboard.press("r");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 80, start.y + 60, { steps: 5 });
  await page.mouse.up();
  const afterRect = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);
  await page.evaluate(() => window.__vooEditor.undo());
  const rectUndo = await page.evaluate(() => window.__vooEditor.getDocument().nodes.length);

  // Empty-canvas context menu: keyboard only.
  await page.mouse.click(start.x + 300, start.y + 200, { button: "right" });
  await page.getByRole("menu").first().waitFor({ timeout: 10000 });
  await page.getByRole("menuitem").first().waitFor({ timeout: 10000 });
  const labels = await page.getByRole("menuitem").allTextContents();
  await page.keyboard.press("Escape");
  await page.getByRole("menu").first().waitFor({ state: "detached", timeout: 10000 });

  await page.mouse.click(start.x + 300, start.y + 200, { button: "right" });
  await page.getByRole("menu").first().waitFor({ timeout: 10000 });
  const selectAllIndex = labels.findIndex((label) => /select all|全选/i.test(label));
  for (let i = 0; i <= selectAllIndex; i += 1) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const selected = await page.evaluate(() => window.__vooEditor.getSelectedIds().length);

  console.log(JSON.stringify({ afterRect, rectUndo, labels, selectAllIndex, selected }));
  assert.equal(afterRect, 1, "R draws one rectangle");
  assert.equal(rectUndo, 0, "undo removes the drawn rectangle");
  assert.ok(labels.some((label) => /duplicate canvas|复制画布/i.test(label)), "the canvas menu opened");
  assert.ok(selectAllIndex >= 0, "Select all is in the menu");
  assert.equal(selected, 0, "Select all on an empty canvas selects nothing");
});
