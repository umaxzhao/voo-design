import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    const png = (colour, w, h) => {
      const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = colour; ctx.fillRect(0, 0, w, h);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    };
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [] });
    await editor.insertImage(new File([png("#ff8800", 40, 24)], "one.png", { type: "image/png" }));
    await editor.insertImage(new File([png("#0088ff", 60, 30)], "two.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const images = editor.getDocument().nodes.filter((node) => node.kind === "image");
    editor.updateNode(images[0].id, { visible: false });
    editor.updateNode(images[1].id, { visible: false });
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes, {
      id: "fill-modes", kind: "rect", x: 120, y: 100, width: 240, height: 120, visible: true, fill: "transparent",
      fills: [
        { id: "one", imageId: images[0].imageId, fill: "transparent", imageScaleMode: "fill", opacity: 1, visible: true, blendMode: "source-over" },
        { id: "two", imageId: images[1].imageId, fill: "transparent", imageScaleMode: "fill", opacity: 1, visible: true, blendMode: "source-over" },
      ],
    }] });
    editor.selectExactly(["fill-modes"]);
    await settle();
    const opaqueOf = async (url) => {
      if (!url) return null;
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque += 1;
      return opaque;
    };
    const pngOpaque = await opaqueOf(editor.exportSelectionPng(["fill-modes"])?.dataUrl);
    const svgOpaque = await (async () => {
      const svg = editor.getNodeSvg("fill-modes");
      const image = new Image(); image.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
      await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque += 1;
      return { opaque, svg };
    })();
    const multi = { patterns: (svgOpaque.svg.match(/<pattern/g) ?? []).length, images: (svgOpaque.svg.match(/<image/g) ?? []).length, urlFills: (svgOpaque.svg.match(/fill="url\(#/g) ?? []).length, pngOpaque, svgOpaque: svgOpaque.opaque };
    const setMode = async (mode) => {
      const node = editor.getNode("fill-modes");
      editor.updateNode("fill-modes", { fills: node.fills.map((paint) => ({ ...paint, imageScaleMode: mode })) });
      await settle();
      return editor.getNodeSvg("fill-modes");
    };
    const fitSvg = await setMode("fit");
    const tileSvg = await setMode("tile");
    return {
      multi,
      fitPreserve: /preserveAspectRatio="xMidYMid meet"/.test(fitSvg),
      tilePattern: /<pattern[^>]*width="(?!1")[^"]+"/.test(tileSvg) || /<pattern[^>]*height="(?!1")[^"]+"/.test(tileSvg),
    };
  });
  assert.ok(result.multi.patterns >= 2, `expected two patterns: ${JSON.stringify(result.multi)}`);
  assert.ok(result.multi.images >= 2, `expected two images: ${JSON.stringify(result.multi)}`);
  assert.ok(result.multi.urlFills >= 2, `expected two url fills: ${JSON.stringify(result.multi)}`);
  assert.equal(result.multi.svgOpaque, result.multi.pngOpaque, `SVG and PNG differ: ${JSON.stringify(result.multi)}`);
  assert.equal(result.fitPreserve, true, "fit mode must use meet preserveAspectRatio");
  assert.equal(result.tilePattern, true, "tile mode must use a non-unit pattern size");
  console.log(JSON.stringify({ passed: ["two image patterns", "pixel parity", "fit preserve", "tile pattern"], ...result }));
});
