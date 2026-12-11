import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    const effects = {
      glow: { enabled: true, color: "#00ff00", blur: 8, opacity: 80 },
      bevel: { enabled: true, depth: 50, size: 8, angle: 120 },
      satin: { enabled: true, color: "#000000", blur: 8, distance: 5, angle: 120, opacity: 75 },
      glass: { enabled: true, blur: 8, opacity: 50 },
      texture: { enabled: true, opacity: 50, scale: 1 },
    };
    const out = {};
    for (const [name, effect] of Object.entries(effects)) {
      editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 500, height: 400, nodes: [{
        id: "effect-target", kind: "rect", x: 120, y: 100, width: 180, height: 120, fill: "#ff8800", visible: true,
        effects: { [name]: effect },
      }] });
      editor.selectExactly(["effect-target"]);
      await settle();
      const svg = editor.getNodeSvg("effect-target");
      out[name] = { raster: /data-voo-raster/.test(svg), vectorRect: /<rect/.test(svg) && !/data-voo-raster/.test(svg) };
    }
    editor.setDoc({ ...editor.getDocument(), nodes: [{ id: "effect-target", kind: "rect", x: 120, y: 100, width: 180, height: 120, fill: "#ff8800", visible: true }] });
    await settle();
    out.control = { raster: /data-voo-raster/.test(editor.getNodeSvg("effect-target")) };
    return out;
  });
  assert.equal(result.control.raster, false, "plain rect must stay vector");
  assert.equal(result.glow.raster, false, "glow now has an SVG filter");
  for (const name of ["bevel", "satin", "glass", "texture"]) {
    assert.equal(result[name].raster, true, `${name} must keep the compositor path`);
  }
  console.log(JSON.stringify({ passed: ["control vector", "glow vector", "bevel raster", "satin raster", "glass raster", "texture raster"], ...result }));
});
