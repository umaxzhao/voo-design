import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 500, height: 400, nodes: [
      { id: "glow-bounds", kind: "rect", x: 0, y: 0, width: 500, height: 400, fill: "transparent", visible: true },
      { id: "glow-target", kind: "rect", x: 140, y: 120, width: 160, height: 100, fill: "#ff8800", visible: true,
        effects: { glow: { enabled: true, color: "#00ff00", blur: 16, opacity: 80 } } },
    ] });
    editor.selectExactly(["glow-target", "glow-bounds"]);
    await settle();
    const rawSvg = editor.getNodeSvg("glow-target");
    const svg = rawSvg.replace(/<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="400" viewBox="0 0 500 400">`);
    const counts = async (url) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let green = 0, opaque = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        opaque += 1;
        if (data[i + 1] > data[i] + 20 && data[i + 1] > data[i + 2] + 20) green += 1;
      }
      return { green, opaque };
    };
    return {
      svgHasFilter: /<filter/.test(rawSvg), svgHasBlur: /feGaussianBlur/.test(rawSvg),
      png: await counts(editor.exportSelectionPng(["glow-target", "glow-bounds"])?.dataUrl),
      vector: await counts("data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)))),
    };
  });
  assert.equal(result.svgHasFilter, true, "SVG glow filter missing");
  assert.equal(result.svgHasBlur, true, "SVG glow blur missing");
  assert.ok(Math.abs(result.png.green - result.vector.green) / result.png.green <= 0.05, `green differs: ${JSON.stringify(result)}`);
  assert.ok(Math.abs(result.png.opaque - result.vector.opaque) / result.png.opaque <= 0.05, `opaque differs: ${JSON.stringify(result)}`);
  console.log(JSON.stringify({ passed: ["filter element", "blur primitive", "green within 5%", "opaque within 5%"], png: result.png, vector: result.vector }));
});
