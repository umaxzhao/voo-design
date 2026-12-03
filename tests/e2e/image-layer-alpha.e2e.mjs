import assert from "node:assert/strict";
import { readPsd } from "ag-psd";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { imageAudit } from "./image-audit-fixture.mjs";
await withEditorBrowser(async ({
  page,
  tool
}) => {
  const audit = imageAudit(page, "layer-alpha");
  const clipping = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const { createRectNode, createAdjustmentNode } = await import("/src/canvas/editor/scene_model.js");
    const under = createRectNode({ x: 0, y: 0, width: 8, height: 4, fill: "#0000ff" });
    const base = createRectNode({ x: 2, y: 0, width: 4, height: 4, fill: "#ff0000" });
    base.opacity = 0.5;
    const adjustment = createAdjustmentNode({ width: 8, height: 4, adjustmentKind: "hue" });
    adjustment.clipTo = base.id;
    adjustment.adjustments.hue.value = 120;
    engine.setDoc({ ...engine.getDocument(), isCanvasRoot: false, width: 8, height: 4,
      backgroundColor: "transparent", nodes: [under, base, adjustment] });
    async function sample() {
      const bitmap = await createImageBitmap(await (await fetch(await engine.exportFullResPng())).blob());
      const ctx = new OffscreenCanvas(8, 4).getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return [0, 3].map(x => Array.from(ctx.getImageData(x, 2, 1, 1).data));
    }
    const enabled = await sample();
    engine.updateNode(adjustment.id, { visible: false });
    const disabled = await sample();
    return { enabled, disabled };
  });
  assert.deepEqual(clipping.enabled[0], [0, 0, 255, 255]);
  assert.deepEqual(clipping.disabled[0], clipping.enabled[0]);
  for (const [actual, expected] of [[clipping.enabled[1], [0, 128, 127, 255]], [clipping.disabled[1], [128, 0, 127, 255]]]) {
    assert.ok(actual.every((value, i) => Math.abs(value - expected[i]) <= 1),
      `Clipped hue on a half-opacity base: expected ${expected}, got ${actual}`);
  }
  const maskCoverage = await page.evaluate(async () => {
    const { psdVectorMaskDataUrl } = await import("/src/canvas/store/psd-vector-shape.js");
    const contour = (x0, x1, operation) => ({ operation, open: false, fillRule: "even-odd",
      knots: [[x0, 7], [x1, 7], [x1, 9], [x0, 9]].map(([x, y]) => ({ points: [x, y, x, y, x, y] })) });
    const sample = async (paths, invert = false) => {
      const url = psdVectorMaskDataUrl({ left: 10, top: 7, imageData: { width: 8, height: 2 },
        vectorMask: { paths, invert } });
      if (!url) return null;
      const bitmap = await createImageBitmap(await (await fetch(url)).blob());
      const ctx = new OffscreenCanvas(8, 2).getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return Array.from(ctx.getImageData(0, 0, 8, 1).data).filter((_, i) => i % 4 === 3);
    };
    const outer = contour(11, 17, "combine");
    return { cut: await sample([outer, contour(13, 15, "subtract")]),
      overlap: await sample([outer, contour(13, 18, "intersect")]),
      xor: await sample([outer, contour(13, 18, "exclude")]),
      inverted: await sample([outer], true), merged: await sample([outer, contour(13, 15)]) };
  });
  assert.deepEqual(maskCoverage, {
    cut: [0, 255, 255, 0, 0, 255, 255, 0], overlap: [0, 0, 0, 255, 255, 255, 255, 0],
    xor: [0, 255, 255, 0, 0, 0, 0, 255], inverted: [255, 0, 0, 0, 0, 0, 0, 255],
    merged: [0, 255, 255, 0, 0, 255, 255, 0],
  });
  const nativeMask = await page.evaluate(async () => {
    const { encodePsd } = await import("/src/canvas/editor/psd_export.js");
    const { openVooProject } = await import("/src/canvas/store/project_io.js");
    const imageData = new ImageData(new Uint8ClampedArray(8 * 4 * 4).fill(255), 8, 4);
    const points = [[2, 0], [6, 0], [6, 4], [2, 4]];
    const path = { open: false, operation: "combine", fillRule: "even-odd",
      knots: points.map(([x, y]) => ({ linked: true, points: [x, y, x, y, x, y] })) };
    const bytes = encodePsd({ width: 8, height: 4, imageData, children: [
      { name: "Source mask", imageData, vectorMask: { paths: [path] } },
    ] });
    const result = await openVooProject({ fileOrPath: new File([bytes], "Native mask.psd") });
    if (!result.success) throw new Error(JSON.stringify(result));
    return points;
  });
  await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.some(n => n.name === "Source mask"));
  const savedMasks = await page.evaluate(async () => {
    const engine = window.__vooEditor;
    const source = engine.getDocument().nodes.find(n => n.name === "Source mask");
    engine.updateNode(source.id, { name: "Renamed masked image" });
    const native = Array.from(new Uint8Array(await engine.exportPsd()));
    const matte = new OffscreenCanvas(8, 4), ctx = matte.getContext("2d");
    ctx.fillRect(0, 0, 2, 4);
    await engine.applyMask(source.id, await matte.convertToBlob());
    return [native, Array.from(new Uint8Array(await engine.exportPsd()))];
  });
  const maskLayer = bytes => {
    const psd = readPsd(Uint8Array.from(bytes), { skipLayerImageData: true, skipCompositeImageData: true });
    return psd.children.flatMap(layer => layer.children ?? [layer]).find(node => node.name === "Renamed masked image");
  };
  const [original, brushed] = savedMasks.map(maskLayer);
  assert.deepEqual(original.vectorMask?.paths[0]?.knots.map(knot => knot.points.slice(2, 4)), nativeMask);
  assert.ok(!original.mask, "the source vector contour must only apply once");
  assert.ok(brushed.mask && !brushed.vectorMask, "a mask replacement must supersede the source vector contour");
  const sameId = await page.evaluate(async bytes => {
    const { psdBytesToVooFile } = await import("/src/canvas/store/psd_to_voo.js");
    const { openVooProject } = await import("/src/canvas/store/project_io.js");
    const { encodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const file = psdBytesToVooFile(Uint8Array.from(bytes));
    const { maskId } = file.document.nodes.find(n => n.name === "Renamed masked image");
    const bitmap = await createImageBitmap(await (await fetch(file.assets[maskId])).blob());
    const canvas = document.createElement("canvas"); canvas.width = 8; canvas.height = 4;
    const ctx = canvas.getContext("2d"); ctx.drawImage(bitmap, 0, 0); bitmap.close();
    const dot = ctx.getImageData(2, 1, 1, 1);
    if (dot.data[3] !== 255) throw new Error("Expected fully covered source texel");
    dot.data[3] = 254; ctx.putImageData(dot, 2, 1);
    file.assets[maskId] = file.images[maskId] = canvas.toDataURL();
    const opened = await openVooProject({ fileOrPath: new File([encodeVooBinary(file)], "Replaced matte.voo") });
    if (!opened.success) throw new Error(JSON.stringify(opened));
    return maskId;
  }, savedMasks[0]);
  await page.waitForFunction(id => window.__vooEditor?.getDocument().nodes.some(n => n.maskId === id), sameId);
  const sameIdResult = await page.evaluate(async () => {
    const { psdBytesToVooFile } = await import("/src/canvas/store/psd_to_voo.js");
    const file = psdBytesToVooFile(await window.__vooEditor.exportPsd());
    const layer = file.document.nodes.find(n => n.name === "Renamed masked image");
    const bitmap = await createImageBitmap(await (await fetch(file.assets[layer.maskId])).blob());
    const ctx = new OffscreenCanvas(8, 4).getContext("2d"); ctx.drawImage(bitmap, 0, 0); bitmap.close();
    return { native: Boolean(layer.psdVectorMask), alpha: ctx.getImageData(2, 1, 1, 1).data[3] };
  });
  assert.deepEqual(sameIdResult, { native: false, alpha: 254 }, "One edited texel under the same mask ID must reach the saved PSD");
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
