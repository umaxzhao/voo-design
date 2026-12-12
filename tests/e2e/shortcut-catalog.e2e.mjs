import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, nodes: [{ ...createRectNode({ x: 100, y: 100, width: 80, height: 60 }), id: "target", name: "Target" }] });
    e.selectExactly(["target"]);
    document.querySelector('[data-testid="editor-pages"] canvas')?.focus?.();
  });
  await page.waitForTimeout(250);
  await page.keyboard.press("Shift+L");
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.__vooEditor.getTool()), "arrow", "Shift+L is the Arrow tool");
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor.getNode("target").locked)), false, "Shift+L does not lock");
  await page.keyboard.press(`${modifier}+Shift+L`);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor.getNode("target").locked)), true, "Cmd/Ctrl+Shift+L locks");
  await page.evaluate(() => window.__vooEditor.undo());
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => Boolean(window.__vooEditor.getNode("target").locked)), false, "lock undoes");

  await page.evaluate(() => window.__vooEditor.setTool("select"));
  await page.keyboard.press("q"); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__vooEditor.getTool()), "perspective", "Q is the perspective tool");
  await page.evaluate(() => window.__vooEditor.setTool("select"));
  await page.keyboard.press("g"); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__vooEditor.getTool()), "fill", "G arms Fill; Gradient comes from its menu");
  await page.keyboard.press(`${modifier}+/`);
  await page.waitForTimeout(300);
  const sheet = page.getByRole("dialog");
  await sheet.waitFor();
  assert.equal(await sheet.getByText("⇧L", { exact: true }).count() > 0, true, "cheatsheet lists ⇧L");
  assert.equal(await sheet.getByText("Arrow", { exact: true }).count() > 0, true, "cheatsheet lists Arrow");
  await sheet.getByText("Arrow", { exact: true }).first().waitFor({ timeout: 10000 });
  assert.equal(await sheet.getByText("⌘T / Q", { exact: true }).count(), 0, "Q is not documented as transform");
  assert.equal(await sheet.getByText("⌘T", { exact: true }).count(), 0, "unsupported Transform shortcut is not documented");
  assert.ok(await sheet.getByText("Only in a tool with sub-modes", { exact: false }).count() > 0, "Cmd+1-7 explains its context");
  assert.ok(await sheet.getByText("Perspective", { exact: true }).count() > 0, "Q is documented as perspective");
  assert.ok(await sheet.getByText("Then choose Gradient in the Fill menu", { exact: false }).count() > 0, "Gradient explains the G family");
  assert.ok(await sheet.getByText("Requires an image or shape selection", { exact: false }).count() > 0, "gated entries carry a note");
  assert.ok(await sheet.getByText("Requires a colour tool", { exact: false }).count() > 0, "X explains its colour-tool context");
  console.log(JSON.stringify({ passed: ["⇧L switches to Arrow", "⇧L does not lock", "modified Shift+L locks and undoes", "cheatsheet shows ⇧L Arrow", "gated note shown only for gated tools"] }));
});
