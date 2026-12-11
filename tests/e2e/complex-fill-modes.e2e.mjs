import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    const png = (colour) => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = colour; ctx.fillRect(0, 0, 40, 24);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    };
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [] });
    await editor.insertImage(new File([png("#ff8800")], "one.png", { type: "image/png" }));
    await editor.insertImage(new File([png("#0088ff")], "two.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const [first, second] = editor.getDocument().nodes.filter((node) => node.kind === "image");
    editor.updateNode(first.id, { visible: false });
    editor.updateNode(second.id, { visible: false });
    const make = (id, patch) => {
      editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes.filter((node) => !node.id.startsWith("complex-")), {
        id, kind: "rect", x: 120, y: 100, width: 200, height: 120, visible: true, fill: "transparent",
        fills: [{ id: "tex", imageId: first.imageId, fill: "transparent", imageScaleMode: "fill", opacity: 1, visible: true, blendMode: "source-over" }],
        ...patch,
      }] });
    };
    make("complex-mask", { maskId: second.imageId }); await settle();
    const masked = editor.getNodeSvg("complex-mask");
    make("complex-blend", { blendMode: "multiply" }); await settle();
    const blended = editor.getNodeSvg("complex-blend");
    make("complex-effect", { effects: { shadow: { enabled: true, color: "#000000", blur: 4, offsetX: 4, offsetY: 4, opacity: 50 } } }); await settle();
    const effected = editor.getNodeSvg("complex-effect");
    return {
      masked: { raster: /data-voo-raster/.test(masked), pattern: /<pattern/.test(masked), mask: /<mask/.test(masked) },
      blended: { raster: /data-voo-raster/.test(blended), pattern: /<pattern/.test(blended), blend: /mix-blend-mode:multiply/.test(blended) },
      effected: { raster: /data-voo-raster/.test(effected), pattern: /<pattern/.test(effected) },
    };
  });
  assert.deepEqual(result.masked, { raster: false, pattern: true, mask: true }, `mask should stay vector: ${JSON.stringify(result.masked)}`);
  assert.deepEqual(result.blended, { raster: false, pattern: true, blend: true }, `blend should stay vector: ${JSON.stringify(result.blended)}`);
  assert.equal(result.effected.raster, true, `effect should raster fallback: ${JSON.stringify(result.effected)}`);
  console.log(JSON.stringify({ passed: ["mask stays vector", "blend stays vector", "effect falls back"], ...result }));
});
