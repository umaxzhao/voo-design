import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [] });
    const solid = (() => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#00ff00"; ctx.fillRect(0, 0, 40, 24);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    })();
    await editor.insertImage(new File([solid], "texture.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const texture = editor.getDocument().nodes.find((node) => node.kind === "image");
    editor.updateNode(texture.id, { visible: false });
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes, {
      id: "blended-shape", kind: "rect", x: 100, y: 100, width: 220, height: 140,
      visible: true, blendMode: "multiply",
      fills: [
        { id: "grad", fill: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)", opacity: 1, visible: true, blendMode: "source-over" },
        { id: "tex", imageId: texture.imageId, fill: "transparent", imageScaleMode: "fill", opacity: 1, visible: true, blendMode: "multiply" },
      ],
      fill: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)",
    }] });
    editor.selectExactly(["blended-shape"]);
    await settle();
    const read = async () => {
      const out = editor.exportSelectionPng(["blended-shape"]);
      const image = new Image(); image.src = out.dataUrl; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const at = (fx, fy) => { const x = Math.round(canvas.width * fx), y = Math.round(canvas.height * fy), i = (y * canvas.width + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
      return { width: canvas.width, height: canvas.height, left: at(0.15, 0.5), right: at(0.85, 0.5), centre: at(0.5, 0.5), opaque: [...data].filter((value, index) => index % 4 === 3 && value > 0).length };
    };
    const multiply = await read();
    const setPaintBlend = async (blend) => {
      const node = editor.getNode("blended-shape");
      editor.updateNode("blended-shape", { fills: node.fills.map((paint) => paint.id === "tex" ? { ...paint, blendMode: blend } : paint) });
      await settle();
    };
    await setPaintBlend("source-over");
    const normal = await read();
    await setPaintBlend("multiply");
    const svg = editor.getNodeSvg("blended-shape");
    return { multiply, normal, svgHasGradient: /<linearGradient/.test(svg), svgHasBlend: /mix-blend-mode:multiply/.test(svg), svg: svg.slice(0, 400) };
  });
  assert.ok(result.multiply.opaque > 100, `shape painted nothing: ${JSON.stringify(result)}`);
  assert.notDeepEqual(result.multiply.centre, result.normal.centre, `multiply must change the composite: ${JSON.stringify({ multiply: result.multiply.centre, normal: result.normal.centre })}`);
  assert.ok(result.multiply.centre[1] <= result.normal.centre[1] && result.multiply.centre[2] <= result.normal.centre[2], "multiply cannot brighten");
  assert.equal(result.svgHasGradient, true, `SVG missing linearGradient: ${result.svg}`);
  assert.equal(result.svgHasBlend, true, `SVG missing mix-blend-mode:multiply: ${result.svg}`);
  console.log(JSON.stringify({ passed: ["image paint multiply", "source-over contrast", "SVG gradient", "SVG blend"], multiply: result.multiply.centre, normal: result.normal.centre }));
});
