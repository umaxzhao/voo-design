import assert from "node:assert/strict";

function fixtureGlb() {
  const scene = JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [] }] });
  const json = Buffer.from(scene.padEnd(Math.ceil(scene.length / 4) * 4));
  const header = Buffer.alloc(20);
  header.write("glTF");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + json.length, 8);
  header.writeUInt32LE(json.length, 12);
  header.write("JSON", 16);
  return Buffer.concat([header, json]).toString("base64");
}

/** Newly integrated tools must mutate a real document and keep one-step history. */
export function integrationAgentCases({ call, doc, node, page, image }) {
  const previewState = () => page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    return useDesignStore.getState().streamingPreview;
  });
  return {
    upscale_image: async () => {
      const modulePath = "**/src/canvas/editor/local_upscale.js*";
      const fixture = route => route.fulfill({
        contentType: "text/javascript",
        body: `export async function runLocalUpscale(bitmap, { scale }) {
          const canvas = document.createElement("canvas");
          canvas.width = (bitmap.naturalWidth || bitmap.width) * scale;
          canvas.height = (bitmap.naturalHeight || bitmap.height) * scale;
          canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
        }`,
      });
      await page.route(modulePath, fixture);
      try {
        const result = await call("upscale_image", { layerId: image.id, scale: 2 });
        assert.equal(result.ok, true);
        assert.equal(result.sourceLayerId, image.id);
        const created = await node(result.layerId);
        assert.equal(created.kind, "image");
        assert.equal(created.x, image.x + image.width + 40);
        assert.equal(created.width, image.width);
        assert.notEqual(created.imageId, image.imageId);
        const dimensions = await page.evaluate(async imageId => {
          const { getImageBlobMap } = await import("/src/canvas/store/db.js");
          const bitmap = await createImageBitmap((await getImageBlobMap([imageId])).get(imageId));
          const dimensions = [bitmap.width, bitmap.height];
          bitmap.close();
          return dimensions;
        }, created.imageId);
        assert.deepEqual(dimensions, [192, 192]);
        await call("undo");
        assert.equal(await node(result.layerId), null);
        await call("redo");
        assert.deepEqual(await node(result.layerId), created);
      } finally {
        await page.unroute(modulePath, fixture);
      }
    },
    place_model3d: async () => {
      const box = { x: 250, y: 250, width: 80, height: 70 };
      const placed = await call("place_model3d", {
        ...box,
        name: "Audit GLB",
        parentId: "frame",
        glbBase64: fixtureGlb(),
      });
      assert.equal(placed.ok, true);
      const model = await node(placed.layerId);
      assert.deepEqual(
        { x: model.x, y: model.y, width: model.width, height: model.height },
        box,
      );
      assert.equal(model.kind, "model3d");
      assert.equal(model.parentId, "frame");
      await call("undo");
      assert.equal(await node(placed.layerId), null);
      await call("redo");
      assert.deepEqual(await node(placed.layerId), model);
    },
    stream_layout: async () => {
      assert.equal((await call("stream_layout", { clear: true })).status, "cleared");
      const before = await doc();
      const html = '<div style="width:80px;height:50px;background:#ff00ff">Stream audit</div>';
      try {
        const preview = await call("stream_layout", { html });
        assert.equal(preview.status, "streaming");
        assert.equal(preview.preview, false);
        assert.equal(await previewState(), null);
        const partial = await doc();
        assert.ok(partial.nodes.length > before.nodes.length, "Native layers arrive before final");
        assert.deepEqual(partial.nodes.filter(layer => before.nodes.some(old => old.id === layer.id)), before.nodes);
        const placedIds = partial.nodes.filter(layer => !before.nodes.some(old => old.id === layer.id)).map(layer => layer.id);
        const result = await call("stream_layout", { final: true });
        assert.equal(result.status, "committed");
        assert.ok(result.nodeCount > 0);
        const after = await doc();
        assert.ok(after.nodes.some(layer => layer.text?.includes("Stream audit")));
        assert.deepEqual(after.nodes.filter(layer => placedIds.includes(layer.id)).map(layer => layer.id), placedIds);
        await call("undo");
        assert.deepEqual((await doc()).nodes, before.nodes);
        await call("redo");
        assert.deepEqual((await doc()).nodes, after.nodes);
      } finally { await call("stream_layout", { clear: true }); }
    },
    resize_document: async () => {
      const before = await doc();
      const dimensions = { width: before.width + 120, height: before.height + 80 };
      const result = await call("resize_document", dimensions);
      assert.equal(result.ok, true);
      const after = await doc();
      assert.equal(after.width, dimensions.width);
      assert.equal(after.height, dimensions.height);
      await call("undo");
      assert.deepEqual(await doc(), before);
      await call("redo");
      assert.deepEqual(await doc(), after);
    },
    resize_document: async () => {
      const before = await doc();
      const resized = await call("resize_document", { width: 800, height: 600 });
      assert.equal(resized.ok, true);
      assert.deepEqual([resized.width, resized.height], [800, 600]);
      const after = await doc();
      assert.deepEqual([after.width, after.height], [800, 600]);
      assert.equal(after.nodes.length, before.nodes.length, "Resizing the canvas cannot drop artwork");
      await call("undo");
      assert.deepEqual([(await doc()).width, (await doc()).height], [before.width, before.height]);
      await call("redo");
      assert.deepEqual([(await doc()).width, (await doc()).height], [800, 600]);
    },
    set_code_connect: async () => {
      const before = await node("a");
      const mapping = { componentName: "AuditButton", importPath: "@audit/components" };
      const result = await call("set_code_connect", { layerId: "a", ...mapping });
      assert.equal(result.ok, true);
      assert.deepEqual((await node("a")).codeConnect, mapping);
      await call("undo");
      assert.deepEqual(await node("a"), before);
      await call("redo");
      assert.deepEqual((await node("a")).codeConnect, mapping);
    },
  };
}
