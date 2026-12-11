import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    const render = async (node) => {
      editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 500, height: 400, nodes: [{
        id: "effect-target", kind: "rect", x: 120, y: 100, width: 180, height: 120, fill: "#ff8800", visible: true, ...node,
      }] });
      editor.selectExactly(["effect-target"]);
      await settle();
      return editor.getNodeSvg("effect-target");
    };
    const control = await render({});
    const innerShadow = await render({ effects: { innerShadow: { enabled: true, color: "#000000", blur: 8, offsetX: 2, offsetY: 2, spread: 0, opacity: 75 } } });
    const backgroundBlur = await render({ backgroundBlur: 12 });
    return {
      controlRaster: /data-voo-raster/.test(control),
      innerShadowRaster: /data-voo-raster="true"/.test(innerShadow),
      backgroundBlurScene: /data-voo-raster="scene"/.test(backgroundBlur),
    };
  });
  assert.equal(result.controlRaster, false, "plain rect must stay vector");
  assert.equal(result.innerShadowRaster, true, "inner shadow must stay on the compositor");
  assert.equal(result.backgroundBlurScene, true, "background blur must use the scene raster");
  console.log(JSON.stringify({ passed: ["plain rect vector", "inner shadow raster", "background blur scene raster"], ...result }));
});
