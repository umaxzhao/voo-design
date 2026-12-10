import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const open = async (format) => {
    await page.evaluate((format) => window.dispatchEvent(new CustomEvent("voo:editor-export", { detail: { format } })), format);
    await page.getByTestId("design-export-dialog").waitFor();
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await page.getByTestId("design-export-dialog").waitFor({ state: "detached" });
  };
  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 120, height: 80, fill: "#ff0000" }), id: "plain", name: "Plain layer" },
      { ...createRectNode({ x: 260, y: 100, width: 120, height: 80, fill: "#00ff00" }), id: "raster", name: "Raster bevel",
        effects: { bevel: { enabled: true, depth: 60, size: 8, angle: 135, softness: 30 } } },
    ] });
  });
  await page.waitForTimeout(300);
  await open("svg");
  const hint = page.getByTestId("design-export-raster-hint");
  assert.equal(await hint.count(), 1, "hint appears for the raster effect");
  assert.match(await hint.innerText(), /Raster bevel/, "hint names the layer");
  assert.equal(await hint.locator("svg").count() > 0, true, "hint carries an icon");
  await close();

  await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), nodes: [
      { ...createRectNode({ x: 100, y: 100, width: 120, height: 80, fill: "#ff0000" }), id: "plain", name: "Plain layer" },
    ] });
  });
  await page.waitForTimeout(300);
  await open("svg");
  assert.equal(await page.getByTestId("design-export-raster-hint").count(), 0, "no hint without raster effects");
  await close();
  console.log(JSON.stringify({ passed: ["hint with raster effect", "names the layer", "icon", "no hint without effect"] }));
});
