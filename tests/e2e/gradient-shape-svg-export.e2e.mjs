import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [{
      id: "gradient-shape", kind: "rect", x: 100, y: 100, width: 240, height: 140,
      visible: true, fill: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)",
    }] });
    editor.selectExactly(["gradient-shape"]);
    await settle();
    const out = editor.exportSelectionPng(["gradient-shape"]);
    const image = new Image(); image.src = out.dataUrl; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const at = (fx) => { const x = Math.round(canvas.width * fx), y = Math.round(canvas.height / 2), i = (y * canvas.width + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
    const svg = editor.getNodeSvg("gradient-shape");
    return { left: at(0.1), right: at(0.9), svgHasGradient: /<linearGradient/.test(svg), svgHasRect: /<rect/.test(svg), svgHasUrlFill: /fill="url\(#/.test(svg), svg: svg.slice(0, 300) };
  });
  assert.ok(result.left[0] > result.right[0], `left should be redder: ${JSON.stringify(result.left)} vs ${JSON.stringify(result.right)}`);
  assert.ok(result.right[2] > result.left[2], `right should be bluer: ${JSON.stringify(result.left)} vs ${JSON.stringify(result.right)}`);
  assert.equal(result.svgHasGradient, true, "SVG missing linearGradient");
  assert.equal(result.svgHasRect, true, "SVG missing rect");
  assert.equal(result.svgHasUrlFill, true, "SVG rect missing gradient url fill");
  console.log(JSON.stringify({ passed: ["gradient pixels", "linearGradient", "rect", "url fill"], left: result.left, right: result.right }));
});
