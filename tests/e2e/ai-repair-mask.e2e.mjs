import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

// A white prediction makes painting the original white brush mask directly
// over the source an independent pixel oracle for PNG writeback.
await withEditorBrowser(async ({ page }) => {
  for (const layout of [
    { width: 193, height: 97, x: 127, y: 47, brushWidth: 43 },
    { width: 2100, height: 560, x: 1580, y: 481, brushWidth: 371 },
  ]) {
    const report = await page.evaluate(async ({ width, height, x, y, brushWidth }) => {
      const makeCanvas = () => Object.assign(document.createElement("canvas"), { width, height });
      const source = makeCanvas();
      const ctx = source.getContext("2d");
      ctx.fillStyle = "rgba(255,0,0,0.5)";
      ctx.fillRect(0, 0, width, height);
      ctx.clearRect(x, y, 4, 20);
      ctx.fillStyle = "#0000ff";
      ctx.fillRect(x + 8, 0, width, height);
      const mask = makeCanvas();
      const brush = mask.getContext("2d");
      brush.fillStyle = "white";
      brush.fillRect(x, y, brushWidth, 22);
      brush.clearRect(x + 6, y + 4, 6, 6);
      brush.fillStyle = "rgba(255,255,255,0.5)";
      brush.fillRect(x - 1, y, 1, 22);
      brush.fillRect(x + 6, y + 4, 1, 2);

      const expected = makeCanvas().getContext("2d");
      expected.drawImage(source, 0, 0);
      expected.drawImage(mask, 0, 0);
      const { inpaintWithLocalAi } = await import("/src/canvas/editor/local_ai_repair.js");
      const image = new Image();
      image.src = await inpaintWithLocalAi(source, mask);
      await image.decode();
      const actual = makeCanvas().getContext("2d");
      actual.drawImage(image, 0, 0);

      const reference = expected.getImageData(0, 0, width, height).data;
      const result = actual.getImageData(0, 0, width, height).data;
      const coverage = brush.getImageData(0, 0, width, height).data;
      const stats = { outsideDifferences: 0, fullyCoveredDifferences: 0, softPixels: 0, maxSoftError: 0 };
      for (let i = 0; i < result.length; i += 4) {
        const alpha = coverage[i + 3];
        if (alpha > 0 && alpha < 255) stats.softPixels++;
        for (let channel = 0; channel < 4; channel++) {
          const delta = Math.abs(result[i + channel] - reference[i + channel]);
          if (alpha === 0 && delta) stats.outsideDifferences++;
          else if (alpha === 255 && delta) stats.fullyCoveredDifferences++;
          else if (alpha > 0 && alpha < 255) stats.maxSoftError = Math.max(stats.maxSoftError, delta);
        }
      }
      return stats;
    }, layout);
    assert.equal(report.outsideDifferences, 0, "All four channels outside the mask must be identical");
    assert.equal(report.fullyCoveredDifferences, 0, "Solid coverage must replace the source");
    assert.ok(report.softPixels > 0 && report.maxSoftError <= 1, JSON.stringify(report));
    console.log(JSON.stringify({ ...layout, ...report }));
  }
}, {
  openDocument: false, mcpLink: false,
  preparePage: page => page.route("**/ai-repair-worker-client.js*", route => route.fulfill({
    contentType: "application/javascript",
    body: `export const createAiRepairWorkerClient = () => ({
      hasModel: () => true,
      run: async () => new Float32Array(3 * 512 * 512).fill(1),
    });`,
  })),
});
