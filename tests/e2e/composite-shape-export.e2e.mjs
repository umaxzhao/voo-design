// Composite shape (group + rotation + image fill + stroke): PNG pixels land in
// the expected place, and the SVG keeps the painted result as a baked raster
// whose box matches the rotated painted bounds and whose pixels contain both
// the image fill and the stroke.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    const textureBytes = (() => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#ff8800"; ctx.fillRect(0, 0, 40, 24);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    })();
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [] });
    await editor.insertImage(new File([textureBytes], "texture.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const texture = editor.getDocument().nodes.find((node) => node.kind === "image");
    editor.updateNode(texture.id, { visible: false });
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes,
      { id: "composite-group", kind: "group", x: 80, y: 60, width: 420, height: 300, visible: true },
      { id: "composite-shape", kind: "image", parentId: "composite-group", x: 200, y: 150, width: 120, height: 80,
        rotation: 30, visible: true, stroke: "#00ff00", strokeWidth: 6,
        imageId: texture.imageId, imageScaleMode: "fill", fill: "transparent" },
    ] });
    editor.selectExactly(["composite-group"]);
    await settle();
    const svg = editor.getNodeSvg("composite-group");
    const out = editor.exportSelectionPng(["composite-group"]);
    const image = new Image(); image.src = out.dataUrl; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colourCounts = (pixels, width, height) => {
      const counts = { orange: 0, green: 0 };
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 180 && pixels[i + 1] > 80 && pixels[i + 1] < 190 && pixels[i + 2] < 80) counts.orange += 1;
        if (pixels[i + 1] > 140 && pixels[i] < 100 && pixels[i + 2] < 100) counts.green += 1;
      }
      return counts;
    };
    const pngCounts = colourCounts(data, canvas.width, canvas.height);
    let orangeX = 0, orangeY = 0, orangeN = 0;
    for (let y = 0; y < canvas.height; y += 1) for (let x = 0; x < canvas.width; x += 1) {
      const i = (y * canvas.width + x) * 4;
      if (data[i] > 180 && data[i + 1] > 80 && data[i + 1] < 190 && data[i + 2] < 80) { orangeX += x; orangeY += y; orangeN += 1; }
    }
    const match = svg.match(/<image[^>]*href="(data:image\/png;base64,[^"]+)"[^>]*x="([^"]+)"[^>]*y="([^"]+)"[^>]*width="([^"]+)"[^>]*height="([^"]+)"/);
    let raster = null;
    if (match) {
      const embedded = new Image(); embedded.src = match[1]; await embedded.decode();
      const rasterCanvas = document.createElement("canvas"); rasterCanvas.width = embedded.width; rasterCanvas.height = embedded.height;
      const rasterCtx = rasterCanvas.getContext("2d"); rasterCtx.drawImage(embedded, 0, 0);
      const rasterData = rasterCtx.getImageData(0, 0, rasterCanvas.width, rasterCanvas.height).data;
      raster = { x: Number(match[2]), y: Number(match[3]), width: Number(match[4]), height: Number(match[5]),
        size: [embedded.width, embedded.height], counts: colourCounts(rasterData, rasterCanvas.width, rasterCanvas.height) };
    }
    return { pngCounts, orangeCentre: [orangeX / orangeN, orangeY / orangeN], size: [canvas.width, canvas.height], bounds: out.bounds, raster };
  });
  assert.ok(result.pngCounts.orange > 1000, `image fill missing from PNG: ${JSON.stringify(result)}`);
  assert.ok(result.pngCounts.green > 200, `stroke missing from PNG: ${JSON.stringify(result)}`);
  assert.ok(Math.abs(result.orangeCentre[0] - result.size[0] / 2) < 6 && Math.abs(result.orangeCentre[1] - result.size[1] / 2) < 6, `image pixels not centred: ${JSON.stringify(result)}`);
  assert.ok(result.raster, "SVG has no baked raster image");
  const rasterRight = result.raster.x + result.raster.width;
  const rasterBottom = result.raster.y + result.raster.height;
  assert.ok(result.raster.x <= result.bounds.x + 1 && result.raster.y <= result.bounds.y + 1, `raster must enclose the painted bounds: ${JSON.stringify(result)}`);
  assert.ok(rasterRight >= result.bounds.x + result.bounds.width - 1 && rasterBottom >= result.bounds.y + result.bounds.height - 1, `raster must enclose the painted bounds: ${JSON.stringify(result)}`);
  assert.ok(result.raster.counts.orange > 1000 && result.raster.counts.green > 200, `raster lost fill/stroke: ${JSON.stringify(result.raster)}`);
  console.log(JSON.stringify({ passed: ["PNG image fill", "PNG stroke", "PNG placement", "SVG raster bounds", "SVG raster fill/stroke"], png: result.pngCounts, raster: result.raster.counts, bounds: result.bounds }));
});
