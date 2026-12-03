import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { imageAudit } from "./image-audit-fixture.mjs";
await withEditorBrowser(async ({
  page,
  tool
}) => {
  const audit = imageAudit(page, "layer-alpha");
  const masked = await audit.seed();
  const roundtrip = await page.evaluate(async id => {
    const engine = window.__vooEditor;
    const mask = new OffscreenCanvas(96, 96);
    const context = mask.getContext("2d");
    context.fillStyle = "rgba(255,255,255,.5)";
    context.fillRect(0, 0, 48, 96);
    await engine.applyMask(id, await mask.convertToBlob());
    engine.updateNode(id, { name: "Soft edge" });
    const { psdBytesToVooFile } = await import("/src/canvas/store/psd_to_voo.js");
    const file = psdBytesToVooFile(await engine.exportPsd());
    const photo = file.document.nodes.find(n => n.name === "Soft edge");
    async function alphaAt(assetId, x) {
      const bitmap = await createImageBitmap(await (await fetch(file.assets[assetId])).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return ctx.getImageData(x, 2, 1, 1).data[3];
    }
    return {
      imageAlpha: await alphaAt(photo.imageId, 2),
      maskAlpha: await alphaAt(photo.maskId, 2),
      hiddenAlpha: await alphaAt(photo.maskId, 60),
    };
  }, masked.id);
  assert.deepEqual(roundtrip, { imageAlpha: 255, maskAlpha: 128, hiddenAlpha: 0 },
    "PSD roundtrip must keep both original pixels and their offset editable mask");
  const blurredMask = await page.evaluate(async id => {
    const engine = window.__vooEditor;
    engine.updateNode(id, { layerBlur: 4 });
    const { psdBytesToVooFile } = await import("/src/canvas/store/psd_to_voo.js");
    const { document } = psdBytesToVooFile(await engine.exportPsd());
    return document.nodes.find(node => node.name === "Soft edge").maskId;
  }, masked.id);
  assert.equal(blurredMask, null, "a mask applied before blur must be baked into the PSD layer");
  const fractional = await page.evaluate(async () => {
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const { psdBytesToVooFile } = await import("/src/canvas/store/psd_to_voo.js");
    const e = window.__vooEditor;
    const rect = createRectNode({ x: 10.25, y: 20.25, width: 2.5, height: 2.5, fill: "#ffffff" });
    e.setDoc({ ...e.getDocument(), nodes: [{ ...rect, name: "Fractional rectangle" }] });
    const reopened = psdBytesToVooFile(await e.exportPsd());
    const node = reopened.document.nodes.find(n => n.name === "Fractional rectangle");
    const image = await createImageBitmap(await (await fetch(reopened.assets[node.imageId])).blob());
    const ctx = new OffscreenCanvas(3, 3).getContext("2d");
    ctx.drawImage(image, node.x - 10, node.y - 20);
    image.close();
    return Array.from(ctx.getImageData(0, 0, 3, 3).data).filter((_, index) => index % 4 === 3);
  });
  assert.equal(fractional[4], 255);
  assert.ok(fractional[0] > 100 && fractional[0] < 180 && Math.abs(fractional[0] - fractional[8]) <= 1,
    `PSD raster layers retain subpixel coverage on opposite corners: ${fractional}`);
  for (const kind of ["innerShadow", "innerGlow", "satin", "gradientOverlay", "fill", "stroke", "bevel"]) {
    await audit.record(kind, async () => {
      const node = await audit.seed();
      await page.evaluate(async ({
        id,
        kind
      }) => {
        const {
          starterEffect
        } = await import("/src/canvas/editor/adjustment_starters.js");
        window.__vooEditor.updateNode(id, {
          opacity: 0.5,
          effects: {
            [kind]: starterEffect(kind)
          }
        });
      }, {
        id: node.id,
        kind
      });
      const result = await page.evaluate(async id => {
        const exported = window.__vooEditor.exportSelectionPng([id], {
          transparent: true
        });
        const bitmap = await createImageBitmap(await (await fetch(exported.dataUrl)).blob());
        try {
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext("2d");
          context.drawImage(bitmap, 0, 0);
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
          let maximumAlpha = 0;
          for (let i = 3; i < pixels.length; i += 4) maximumAlpha = Math.max(maximumAlpha, pixels[i]);
          return {
            maximumAlpha,
            holeAlpha: pixels[(8 * canvas.width + 88) * 4 + 3]
          };
        } finally {
          bitmap.close();
        }
      }, node.id);
      assert.ok(result.maximumAlpha >= 127 && result.maximumAlpha <= 128, "Apply the layer's 50% opacity once to the completed style");
      assert.equal(result.holeAlpha, 0, "A layer style must not paint transparent holes or the page behind them");
      return result;
    });
  }
  await audit.record("text-bevel-size-and-history", async () => {
    await audit.seed();
    await page.evaluate(async () => {
      const {
        createTextNode
      } = await import("/src/canvas/editor/scene_model.js");
      const engine = window.__vooEditor;
      engine.setDoc({
        ...engine.getDocument(),
        nodes: [{
          ...createTextNode({
            x: 200,
            y: 160,
            text: "OO",
            fontSize: 70,
            fill: "#808080"
          }),
          id: "bevel-text"
        }]
      });
    });
    const before = await audit.pixels("bevel-text");
    for (const size of [2, 12]) {
      await page.evaluate(size => window.__vooEditor.updateNode("bevel-text", {
        effects: {
          bevel: {
            enabled: true,
            size,
            depth: 80,
            angle: 135
          }
        }
      }), size);
      const pixels = await audit.pixels("bevel-text");
      assert.notDeepEqual(pixels, before);
      if (size === 2) await page.evaluate(value => {
        window.__auditSmallBevel = value;
      }, pixels);else assert.notDeepEqual(pixels, await page.evaluate(() => window.__auditSmallBevel));
    }
    await tool("undo");
    await tool("undo");
    assert.deepEqual(await audit.pixels("bevel-text"), before);
    return {
      glyphPixels: true,
      sizeEffective: true,
      history: true
    };
  });
  audit.finish();
});
