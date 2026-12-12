import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const solid = (colour, width, height, paint = null) => {
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (paint) paint(ctx); else { ctx.fillStyle = colour; ctx.fillRect(0, 0, width, height); }
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    };
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [] });
    await editor.insertImage(new File([solid("#ff0000", 200, 120)], "base.png", { type: "image/png" }));
    await editor.insertImage(new File([solid(null, 200, 120, (ctx) => { ctx.fillStyle = "#ffffff"; ctx.fillRect(100, 0, 100, 120); })], "mask.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const [base, mask] = editor.getDocument().nodes.filter((node) => node.kind === "image");
    editor.updateNode(mask.id, { visible: false });
    editor.updateNode(base.id, { x: 100, y: 100, width: 200, height: 120, maskId: mask.imageId });
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes, {
      id: "overlay-text", kind: "text", text: "MASK", x: 110, y: 150, width: 180, height: 40,
      fontSize: 32, fontFamily: "sans-serif", fill: "#0000ff", visible: true,
    }] });
    await new Promise((resolve) => setTimeout(resolve, 300));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const out = editor.exportSelectionPng([base.id, "overlay-text"]);
    const image = new Image(); image.src = out.dataUrl; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const origin = out.bounds;
    const counts = { redLeft: 0, redRight: 0, blueLeft: 0, blueRight: 0 };
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const i = (y * canvas.width + x) * 4;
        if (data[i + 3] < 40) continue;
        const docX = origin.x + x / (canvas.width / origin.width);
        const side = docX < 200 ? "Left" : "Right";
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (r > 140 && g < 100 && b < 100) counts[`red${side}`] += 1;
        if (b > 140 && r < 100) counts[`blue${side}`] += 1;
      }
    }
    return { bounds: origin, size: [canvas.width, canvas.height], counts };
  });
  assert.ok(result.counts.blueLeft > 20, `text outside the mask must stay visible: ${JSON.stringify(result)}`);
  assert.equal(result.counts.redLeft, 0, `masked image must not paint its hidden half: ${JSON.stringify(result)}`);
  assert.ok(result.counts.redRight > 100, `masked image must paint its visible half: ${JSON.stringify(result)}`);
  console.log(JSON.stringify({ passed: ["text not clipped by image mask", "masked half hidden", "visible half painted"], ...result.counts }));
});
