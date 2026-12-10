import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 500, height: 400, nodes: [{
      id: "styled-text", kind: "text", text: "I", x: 100, y: 100, width: 220, height: 110, boxWidth: 220,
      fontSize: 80, fontFamily: "sans-serif", fill: "#ffffff", visible: true,
    }] });
    editor.selectExactly(["styled-text"]);
    await settle();
    const measure = async () => {
      const out = editor.exportSelectionPng(["styled-text"]);
      const image = new Image(); image.src = out.dataUrl; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (let y = 0; y < canvas.height; y += 1) for (let x = 0; x < canvas.width; x += 1) {
        if (data[(y * canvas.width + x) * 4 + 3] > 20) {
          left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
        }
      }
      return { left, top, right, bottom, width: right - left + 1, height: bottom - top + 1,
        pixel: (x, y) => [...ctx.getImageData(x, y, 1, 1).data] };
    };
    const set = async (patch) => { editor.updateNode("styled-text", patch); await settle(); };

    await set({ stroke: null, strokeWidth: 0, shadow: null });
    const plain = await measure();
    await set({ stroke: "#00ff00", strokeWidth: 8, shadow: null });
    const stroked = await measure();
    await set({ stroke: null, strokeWidth: 0, shadow: { enabled: true, color: "#000000", blur: 0, offsetX: 12, offsetY: 10 } });
    const shadowed = await measure();
    const shadowPixel = shadowed.pixel(Math.round(plain.right + 6), Math.round(plain.top + 10));

    await set({ stroke: "#00ff00", strokeWidth: 8, shadow: { enabled: true, color: "#000000", blur: 0, offsetX: 12, offsetY: 10 } });
    const svg = editor.getNodeSvg("styled-text");
    return {
      plain: { width: plain.width, height: plain.height, right: plain.right, bottom: plain.bottom },
      strokeDelta: { width: stroked.width - plain.width, height: stroked.height - plain.height },
      shadowDelta: { right: shadowed.right - plain.right, bottom: shadowed.bottom - plain.bottom },
      shadowPixel,
      svgHasStroke: /stroke="#00ff00"/.test(svg) && /stroke-width="8"/.test(svg) && /paint-order="stroke fill"/.test(svg),
      svgHasShadow: /filter:drop-shadow\(12px 10px 0px/.test(svg),
    };
  });
  assert.ok(result.strokeDelta.width >= 6 && result.strokeDelta.width <= 10, `stroke width: ${JSON.stringify(result)}`);
  assert.ok(result.strokeDelta.height >= 6 && result.strokeDelta.height <= 10, `stroke height: ${JSON.stringify(result)}`);
  assert.ok(Math.abs(result.shadowDelta.right - 12) <= 2, `shadow x offset: ${JSON.stringify(result)}`);
  assert.ok(Math.abs(result.shadowDelta.bottom - 10) <= 2, `shadow y offset: ${JSON.stringify(result)}`);
  assert.ok(result.shadowPixel[3] > 50 && result.shadowPixel[0] < 40 && result.shadowPixel[1] < 40 && result.shadowPixel[2] < 40, `shadow pixel: ${JSON.stringify(result.shadowPixel)}`);
  assert.equal(result.svgHasStroke, true, "SVG text is missing its stroke attributes");
  assert.equal(result.svgHasShadow, true, "SVG text is missing its drop-shadow filter");
  console.log(JSON.stringify({ passed: ["stroke width pixels", "shadow offset pixels", "shadow colour", "SVG stroke", "SVG shadow"], ...result }));
});
