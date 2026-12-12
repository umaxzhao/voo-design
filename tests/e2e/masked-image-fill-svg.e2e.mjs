import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    const png = (() => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#ff8800"; ctx.fillRect(0, 0, 40, 24);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    })();
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [] });
    await editor.insertImage(new File([png], "texture.png", { type: "image/png" }));
    await editor.insertImage(new File([png], "mask.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const [texture, maskImage] = editor.getDocument().nodes.filter((node) => node.kind === "image");
    editor.updateNode(texture.id, { visible: false });
    editor.updateNode(maskImage.id, { visible: false });
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes, {
      id: "image-fill-rect", kind: "rect", x: 120, y: 100, width: 200, height: 120, visible: true,
      fill: "transparent", maskId: maskImage.imageId,
      fills: [{ id: "texture", imageId: texture.imageId, fill: "transparent", imageScaleMode: "fill", opacity: 1, visible: true, blendMode: "source-over" }],
    }] });
    editor.selectExactly(["image-fill-rect"]);
    await settle();
    const svg = editor.getNodeSvg("image-fill-rect");
    const countOrange = (data) => { let count = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 180 && data[i + 1] > 80 && data[i + 1] < 190 && data[i + 2] < 80) count += 1; return count; };
    const pngOut = editor.exportSelectionPng(["image-fill-rect"]);
    const pngImage = new Image(); pngImage.src = pngOut.dataUrl; await pngImage.decode();
    const pngCanvas = document.createElement("canvas"); pngCanvas.width = pngImage.width; pngCanvas.height = pngImage.height;
    const pngCtx = pngCanvas.getContext("2d"); pngCtx.drawImage(pngImage, 0, 0);
    const pngOrange = countOrange(pngCtx.getImageData(0, 0, pngCanvas.width, pngCanvas.height).data);
    const svgImage = new Image();
    svgImage.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
    await svgImage.decode();
    const svgCanvas = document.createElement("canvas"); svgCanvas.width = svgImage.width; svgCanvas.height = svgImage.height;
    const svgCtx = svgCanvas.getContext("2d"); svgCtx.drawImage(svgImage, 0, 0);
    const svgOrange = countOrange(svgCtx.getImageData(0, 0, svgCanvas.width, svgCanvas.height).data);
    return {
      hasPattern: /<pattern/.test(svg), hasImage: /<image/.test(svg), hasUrlFill: /fill="url\(#/.test(svg), hasMask: /<mask/.test(svg), hasMaskRef: /mask="url\(#/.test(svg),
      pngOrange, svgOrange, pngSize: [pngCanvas.width, pngCanvas.height], svgSize: [svgCanvas.width, svgCanvas.height],
      patternSnippet: svg.slice(svg.indexOf("<pattern"), svg.indexOf("<pattern") + 300),
      rectSnippet: svg.slice(svg.lastIndexOf("<rect")),
    };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.hasPattern, true, `SVG missing pattern`);
  assert.equal(result.hasImage, true, `SVG missing image: ${result.svg}`);
  assert.equal(result.hasUrlFill, true, `SVG missing url fill: ${result.svg}`);
  assert.equal(result.hasMask, true, `SVG missing mask: ${result.svg}`);
  assert.equal(result.hasMaskRef, true, `SVG missing mask reference: ${result.svg}`);
  assert.ok(result.pngOrange > 1000, `PNG image fill missing: ${JSON.stringify(result)}`);
  assert.ok(result.svgOrange > 1000, `SVG image fill missing: ${JSON.stringify(result)}`);
  assert.ok(Math.abs(result.pngOrange - result.svgOrange) / result.pngOrange < 0.05, `SVG and PNG differ: ${JSON.stringify({ png: result.pngOrange, svg: result.svgOrange })}`);
  console.log(JSON.stringify({ passed: ["pattern", "image", "url fill", "pixels match raster"], pngOrange: result.pngOrange, svgOrange: result.svgOrange, svgSize: result.svgSize }));
});
