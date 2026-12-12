import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readPsd } from "ag-psd";
import { inflateSync } from "node:zlib";
import { parseFigFile } from "../../src/canvas/figma/fig-file.js";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { imageAudit } from "./image-audit-fixture.mjs";
import { checkPsdSourceRoundtrip } from "./psd-source-roundtrip-checks.mjs";
await withEditorBrowser(async ({
  page, origin
}) => {
  const audit = imageAudit(page, "export-formats");
  for (const [format, label] of [["png", "PNG"], ["jpeg", "JPEG"], ["webp", "WebP"], ["svg", "SVG"], ["fig", "Figma"], ["psd", "PSD"], ["pdf", "PDF"]]) {
    await audit.record(format, async () => {
      const node = await audit.seed();
      if (format === "fig" || format === "psd") {
        await page.getByTestId("titlebar-export").click();
      } else {
        await page.keyboard.press("Control+k");
        const palette = page.getByRole("dialog").filter({
          has: page.getByRole("combobox")
        });
        await palette.getByRole("combobox").waitFor();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const ids = await palette.getByRole("option").evaluateAll(elements => elements.map(element => element.id));
        assert.equal(new Set(ids).size, ids.length, "Recent commands must not duplicate rows or keyboard IDs");
        await palette.getByRole("combobox").fill("Export");
        await palette.getByRole("option").filter({
          hasText: /^Export$/
        }).click();
      }
      const dialog = page.getByTestId("design-export-dialog");
      const beforeExport = format === "fig" ? await page.evaluate(async () => {
        const { useDesignStore } = await import("/src/store/design_store.js");
        return { fileName: useDesignStore.getState().fileName, isDirty: useDesignStore.getState().isDirty };
      }) : null;
      if (format === "fig" || format === "psd") {
        await page.evaluate(() => Object.defineProperty(window, "showSaveFilePicker", {
          configurable: true, value: undefined,
        }));
      }
      await dialog.getByRole("button", {
        name: new RegExp(`^${label}(?: |$)`)
      }).click();
      const one = dialog.getByRole("button", {
        name: /^1[x×]$/
      });
      if (await one.count()) await one.click();
      const ready = page.waitForEvent("download");
      await dialog.getByRole("button", {
        name: ["fig", "psd"].includes(format) ? "Save" : "Export",
        exact: true
      }).click();
      const download = await ready;
      const bytes = await readFile(await download.path());
      assert.ok(bytes.length > 100);
      if (format === "fig") {
        assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
        const parsed = await parseFigFile(new Uint8Array(bytes));
        assert.ok(parsed.message.nodeChanges.some(entry => entry.type === "CANVAS"));
        assert.deepEqual(await page.evaluate(async () => {
          const { useDesignStore } = await import("/src/store/design_store.js");
          return { fileName: useDesignStore.getState().fileName, isDirty: useDesignStore.getState().isDirty };
        }), beforeExport, "Figma export must not change the working VOO document state");
      } else if (format === "psd") {
        assert.equal(bytes.subarray(0, 4).toString(), "8BPS");
        const psd = readPsd(bytes, {
          skipLayerImageData: true,
          skipCompositeImageData: true
        });
        assert.equal(psd.width, 600);
        assert.equal(psd.height, 400);
        assert.ok(psd.children?.length > 0, "PSD must retain actual layer records");
      } else if (format === "pdf") {
        assert.match(bytes.subarray(0, 10).toString(), /^%PDF-/);
        const text = bytes.toString("latin1");
        const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
        assert.deepEqual(box?.slice(1).map(Number), [450, 300], "PDF uses 72pt/in for the editor's 96px/in page");
        const embedded = /\/Subtype \/Image \/Width 600 \/Height 400 \/ColorSpace \/DeviceRGB[^]*?\/Length (\d+) >>\nstream\n/.exec(text);
        assert.ok(embedded, "PDF must contain the rendered RGB image");
        const start = embedded.index + embedded[0].length;
        const rgb = inflateSync(bytes.subarray(start, start + Number(embedded[1])));
        const offset = ((node.y + 45) * 600 + node.x + 10) * 3;
        assert.deepEqual([...rgb.subarray(offset, offset + 3)], [255, 0, 0]);
      } else {
        const pixel = await page.evaluate(async ({
          data,
          format,
          node
        }) => {
          const image = new Image();
          image.src = `data:image/${format === "svg" ? "svg+xml" : format};base64,${data}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          return {
            width: image.width,
            height: image.height,
            rgba: [...context.getImageData(node.x + 10, node.y + 45, 1, 1).data]
          };
        }, {
          data: bytes.toString("base64"),
          format,
          node
        });
        assert.equal(pixel.width, 600);
        assert.equal(pixel.height, 400);
        assert.ok(pixel.rgba[0] > 220 && pixel.rgba[1] < 40 && pixel.rgba[2] < 40 && pixel.rgba[3] > 240, "The downloaded file must contain the source image's actual red pixels");
      }
      if (await dialog.count()) await dialog.getByRole("button", {
        name: "Cancel",
        exact: true
      }).click();
      return {
        actualExportDialog: true,
        downloadedBytes: bytes.length,
        decoded: true,
        filename: download.suggestedFilename()
      };
    });
  }
  const cachedShape = await page.evaluate(async () => {
    const { encodePsd } = await import("/src/canvas/editor/psd_export.js");
    const { psdBytesToVooFile } = await import("/src/canvas/store/psd_to_voo.js");
    const knots = [[2, 1], [6, 1], [6, 5], [2, 5]].map(([x, y]) => ({
      linked: false, points: [x, y, x, y, x, y],
    }));
    const imageData = new ImageData(4, 4);
    for (let i = 0; i < imageData.data.length; i += 4) imageData.data.set([64, 128, 192, 255], i);
    const layer = { left: 2, top: 1, right: 6, bottom: 5, name: "Cached shape", imageData,
      vectorFill: { type: "color", color: { r: 64, g: 128, b: 192 } },
      vectorMask: { paths: [{ open: false, operation: "combine", fillRule: "non-zero", knots }] },
    };
    function openShape() {
      return psdBytesToVooFile(encodePsd({ width: 8, height: 8, children: [layer] }));
    }
    const [matched] = openShape().document.nodes;
    imageData.data[0] += 1;
    const changed = openShape();
    const [fallback] = changed.document.nodes;
    const bitmap = await createImageBitmap(await (await fetch(changed.assets[fallback.imageId])).blob());
    const ctx = new OffscreenCanvas(4, 4).getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return [matched.kind, matched.points.length, fallback.kind, ...ctx.getImageData(0, 0, 1, 1).data];
  });
  assert.deepEqual(cachedShape, ["path", 4, "image", 65, 128, 192, 255],
    "An exact PSD shape cache restores anchors, while one different colour sample retains the source bitmap");
  const cachedType = await page.evaluate(async () => {
    const { encodePsd } = await import("/src/canvas/editor/psd_export.js");
    const { paintTextBody } = await import("/src/canvas/editor/render_text_node.js");
    const { psdBytesToVooFile } = await import("/src/canvas/store/psd_to_voo.js");
    const imageData = new ImageData(4, 2);
    imageData.data[3] = 57;
    imageData.data[7] = 255;
    const file = psdBytesToVooFile(encodePsd({ width: 80, height: 50, children: [{ left: 15, top: 23, imageData,
      text: { text: "Original", shapeType: "point", transform: [1, 0, 0, 1, 15, 32],
        style: { font: { name: "ArialMT" }, fontSize: 13, fillColor: { r: 0, g: 0, b: 0 } } } }] }));
    const [layer] = file.document.nodes;
    const ctx = new OffscreenCanvas(80, 50).getContext("2d");
    paintTextBody(ctx, { ...layer, fill: "#ff0000" });
    const original = [...ctx.getImageData(15, 23, 2, 1).data];
    ctx.clearRect(0, 0, 80, 50);
    paintTextBody(ctx, { ...layer, text: "   " });
    return [layer.kind, original, ctx.getImageData(15, 23, 2, 1).data.some(v => v !== 0)];
  });
  assert.deepEqual(cachedType, ["text", [255, 0, 0, 57, 255, 0, 0, 255], false],
    "Original Photoshop glyph coverage supports recoloring and is invalidated when the user changes the text");
  audit.finish();
  await checkPsdSourceRoundtrip(page.context().browser(), origin);
});
