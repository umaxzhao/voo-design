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
    await new Promise((resolve) => setTimeout(resolve, 400));
    const texture = editor.getDocument().nodes.find((node) => node.kind === "image");
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes,
      { id: "group", kind: "group", x: 80, y: 60, width: 420, height: 300, visible: true },
      { id: "vector-image", kind: "image", parentId: "group", x: 200, y: 150, width: 120, height: 80, rotation: 30,
        visible: true, stroke: "#00ff00", strokeWidth: 6, imageId: texture.imageId, fill: "transparent" },
    ] });
    editor.selectExactly(["group"]);
    await settle();
    const vectorSvg = editor.getNodeSvg("group");
    editor.updateNode("vector-image", { imageScaleMode: "fill" });
    await settle();
    const rasterSvg = editor.getNodeSvg("group");
    return {
      vector: { image: /<image/.test(vectorSvg), transform: /transform=/.test(vectorSvg), stroke: /stroke="#00ff00"/.test(vectorSvg), strokeWidth: /stroke-width="6"/.test(vectorSvg), raster: /data-voo-raster/.test(vectorSvg) },
      raster: { image: /<image/.test(rasterSvg), raster: /data-voo-raster/.test(rasterSvg) },
    };
  });
  assert.equal(result.vector.image, true, "vector image missing");
  assert.equal(result.vector.transform, true, "vector image missing transform");
  assert.equal(result.vector.stroke, true, "vector image missing stroke");
  assert.equal(result.vector.strokeWidth, true, "vector image missing stroke-width");
  assert.equal(result.vector.raster, false, "simple image should not rasterise");
  assert.equal(result.raster.raster, true, "sized image should fall back to raster");
  console.log(JSON.stringify({ passed: ["simple image is vector with transform/stroke", "sized image falls back to raster"], ...result }));
});
