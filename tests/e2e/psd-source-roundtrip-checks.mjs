import assert from "node:assert/strict";
import { readPsd } from "ag-psd";

// A native RGB composite with distinct low bits that cannot survive an 8-bit conversion.
function makePsd(depth) {
  const bytes = Buffer.alloc(40 + 12 * 3 * depth / 8);
  bytes.write("8BPS");
  bytes.writeUInt16BE(1, 4);
  bytes.writeUInt16BE(3, 12);
  bytes.writeUInt32BE(3, 14);
  bytes.writeUInt32BE(4, 18);
  bytes.writeUInt16BE(depth, 22);
  bytes.writeUInt16BE(3, 24);
  for (let i = 0; i < 36; i++) {
    if (depth === 16) bytes.writeUInt16BE(401 + i * 427, 40 + i * 2);
    else bytes.writeFloatBE((i + 0.125) / 30, 40 + i * 4);
  }
  return bytes;
}

export async function checkPsdSourceRoundtrip(browser, origin) {
  for (const depth of [16, 32]) {
    const original = makePsd(depth);
    const page = await browser.newPage();
    try {
      await page.goto(origin + "/?voo-test=1");
      await page.getByTestId("editor-top-bar").waitFor();
      async function open(bytes, name) {
        await page.evaluate(async ({ data, name }) => {
          const { openVooProject } = await import("/src/canvas/store/project_io.js");
          const result = await openVooProject({ fileOrPath: new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name) });
          if (!result.success) throw new Error(JSON.stringify(result));
        }, { data: bytes.toString("base64"), name });
        await page.waitForFunction(name => window.__vooEditor?.getDocument()?.nodes.some(n => n.name === name), name.startsWith("Edited") ? "Renamed" : "Background");
      }
      const save = async () => Buffer.from(await page.evaluate(async () =>
        Array.from(new Uint8Array(await window.__vooEditor.exportPsd()))));
      await open(original, "Original.psd");
      assert.deepEqual(await save(), original, `Original ${depth}-bit channels, including low bits and extended values, survive a fresh save`);
      async function saveProject(accept) {
        return page.evaluate(async accept => {
          const { saveVooProject } = await import("/src/canvas/store/project_io.js");
          const { useDesignStore } = await import("/src/store/design_store.js");
          const store = useDesignStore.getState(), engine = window.__vooEditor;
          const enginesRef = { current: new Map([[store.editingNodeId, { engine, ready: true }]]) };
          let warning = "", written = null;
          window.confirm = message => { warning = message; return accept; };
          window.showSaveFilePicker = async () => ({
            name: "Copy.psd", createWritable: async () => ({ write: async bytes => { written = [...bytes]; }, close: async () => {} }),
          });
          const result = await saveVooProject({ store, enginesRef, formatOverride: "psd" });
          return { canceled: Boolean(result.canceled), warning, written };
        }, accept);
      }
      const fresh = await saveProject(false);
      assert.equal(fresh.warning, "");
      assert.deepEqual(Buffer.from(fresh.written), original);
      // Brush and mask operations can update the bytes without changing the asset ID.
      await page.evaluate(async () => {
        const { getImageBlob, putImage } = await import("/src/canvas/store/db.js");
        const engine = window.__vooEditor;
        const id = engine.getDocument().nodes.find(n => n.imageId).imageId;
        const initial = await getImageBlob(id);
        const replacement = new OffscreenCanvas(4, 3);
        const ctx = replacement.getContext("2d");
        ctx.fillStyle = "#ec30b0";
        ctx.fillRect(0, 0, 4, 3);
        try {
          await putImage(id, await replacement.convertToBlob());
          const bytes = new Uint8Array(await engine.exportPsd());
          if (new DataView(bytes.buffer).getUint16(22) !== 8) throw Error("Changed asset reused the source PSD");
        } finally {
          await putImage(id, initial);
        }
      });
      assert.deepEqual(await save(), original);
      await page.evaluate(() => {
        const e = window.__vooEditor;
        e.updateNode(e.getDocument().nodes.find(n => n.name === "Background").id, { name: "Renamed" });
      });
      const edited = await save();
      const declined = await saveProject(false);
      assert.equal(declined.canceled, true);
      assert.equal(declined.written, null);
      assert.match(declined.warning, new RegExp(String(depth)));
      assert.match(declined.warning, /8/);
      const native = readPsd(edited, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
      assert.deepEqual(native.children.map(n => n.name), ["Renamed"], "The editor page Frame must not become a Photoshop folder");
      await page.reload();
      await page.getByTestId("editor-top-bar").waitFor();
      await open(edited, "Edited.psd");
      const twice = readPsd(await save(), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
      assert.deepEqual(twice.children.map(n => n.name), ["Renamed"]);
      await page.evaluate(() => {
        const e = window.__vooEditor, frame = e.getDocument().nodes.find(n => n.isFrame);
        e.updateNode(frame.id, { name: "Designed frame" });
      });
      const authored = readPsd(await save(), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
      assert.equal(authored.children[0].name, "Designed frame");
      assert.deepEqual(authored.children[0].children.map(n => n.name), ["Renamed"]);
    } finally {
      await page.close();
    }
  }
}
