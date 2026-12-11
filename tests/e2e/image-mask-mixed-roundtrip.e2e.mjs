// Two masked images (mask, corner radius, stroke) plus a mixed document
// (text, shape, group) survive save and reopen with the same attributes and
// painted pixels. Always re-read window.__vooEditor after reopening: the
// previous engine is disposed and its bitmap cache silently drops loads.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { encodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { openVooProject } = await import("/src/canvas/store/open-project.js");
    const { buildVooFile } = await import("/src/canvas/store/project_io.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const picture = (paint) => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      paint(canvas.getContext("2d"));
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    };
    const solid = (colour) => picture((ctx) => { ctx.fillStyle = colour; ctx.fillRect(0, 0, 40, 24); });
    const half = () => picture((ctx) => { ctx.fillStyle = "#ffffff"; ctx.fillRect(20, 0, 20, 24); });
    const quarter = () => picture((ctx) => { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 20, 12); });
    const opaqueOf = async (url) => {
      if (!url) return null;
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque += 1;
      return opaque;
    };
    let editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 800, height: 600, nodes: [] });
    for (const [bytes, name] of [[solid("#ff8800"), "base-1.png"], [half(), "mask-1.png"], [solid("#3388ff"), "base-2.png"], [quarter(), "mask-2.png"]]) {
      await editor.insertImage(new File([bytes], name, { type: "image/png" }));
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    const images = editor.getDocument().nodes.filter((node) => node.kind === "image");
    const [base1, mask1, base2, mask2] = images;
    editor.updateNode(mask1.id, { visible: false });
    editor.updateNode(mask2.id, { visible: false });
    editor.updateNode(base1.id, { x: 60, y: 70, width: 160, height: 96, maskId: mask1.imageId, cornerRadius: 12, stroke: "#00ff00", strokeWidth: 4 });
    editor.updateNode(base2.id, { x: 420, y: 80, width: 120, height: 72, maskId: mask2.imageId, cornerRadius: 4, stroke: "#0000ff", strokeWidth: 2 });
    const extras = [
      { id: "mixed-text", kind: "text", text: "Mixed 中文", x: 300, y: 260, width: 180, height: 40, fontSize: 24, fontFamily: "sans-serif", fill: "#ffffff", visible: true },
      { id: "mixed-shape", kind: "rect", x: 300, y: 330, width: 100, height: 80, fill: "#0000ff", visible: true },
      { id: "mixed-group", kind: "group", x: 300, y: 430, width: 160, height: 120, visible: true },
      { id: "mixed-child", kind: "rect", parentId: "mixed-group", x: 320, y: 450, width: 60, height: 50, fill: "#00ff00", visible: true },
    ];
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes, ...extras] });
    await new Promise((resolve) => setTimeout(resolve, 300));

    const baseIds = [base1.id, base2.id];
    const attributes = () => Object.fromEntries(baseIds.map((id) => {
      const node = editor.getNode(id);
      return [id, { maskId: node.maskId ?? null, cornerRadius: node.cornerRadius ?? null, stroke: node.stroke ?? null, strokeWidth: node.strokeWidth ?? null }];
    }));
    const sample = async () => {
      const opaque = {};
      for (const id of baseIds) {
        await opaqueOf(editor.exportSelectionPng([id])?.dataUrl);
        opaque[id] = await opaqueOf(editor.exportSelectionPng([id])?.dataUrl);
      }
      return { ids: editor.getDocument().nodes.map((node) => node.id), attributes: attributes(), opaque,
        whole: await opaqueOf(editor.exportSelectionPng(editor.getDocument().nodes.map((node) => node.id))?.dataUrl) };
    };
    const before = await sample();
    const vooFile = await buildVooFile({ document: editor.serialise(), kind: "design", version: 2, store: useDesignStore.getState() });
    const envelopeHasMasks = baseIds.every((id) => Object.hasOwn(vooFile.assets ?? {}, editor.getNode(id).maskId));
    const reopened = await openVooProject({ store: useDesignStore.getState(), fileOrPath: new File([encodeVooBinary(vooFile)], "mask-mixed.voo") });
    if (!reopened?.success) throw new Error(`reopen failed: ${JSON.stringify(reopened)}`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    editor = window.__vooEditor;
    const after = await sample();
    return {
      envelopeHasMasks,
      idsSame: JSON.stringify(before.ids) === JSON.stringify(after.ids),
      attributesSame: baseIds.every((id) => JSON.stringify(before.attributes[id]) === JSON.stringify(after.attributes[id])),
      opaqueSame: baseIds.every((id) => before.opaque[id] === after.opaque[id] && before.opaque[id] > 0),
      wholeSame: before.whole === after.whole && before.whole > 0,
      beforeOpaque: Object.values(before.opaque), afterOpaque: Object.values(after.opaque),
      whole: [before.whole, after.whole],
    };
  });
  assert.equal(result.envelopeHasMasks, true, "mask assets missing from the .voo envelope");
  assert.equal(result.idsSame, true, "node ids changed");
  assert.equal(result.attributesSame, true, "mask/radius/stroke attributes changed");
  assert.equal(result.opaqueSame, true, `masked image render changed: ${JSON.stringify(result)}`);
  assert.equal(result.wholeSame, true, `mixed document render changed: ${JSON.stringify(result)}`);
  console.log(JSON.stringify({ passed: ["two masks in envelope", "attributes", "masked renders", "mixed document"], beforeOpaque: result.beforeOpaque, afterOpaque: result.afterOpaque, whole: result.whole }));
});
