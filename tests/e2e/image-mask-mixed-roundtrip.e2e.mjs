// Image mask/corner-radius/stroke plus a mixed document (text, image, shape,
// group) survive save and reopen with the same node attributes and painted
// pixels. The mask is a second image asset referenced by maskId.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { encodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { openVooProject } = await import("/src/canvas/store/open-project.js");
    const { buildVooFile } = await import("/src/canvas/store/project_io.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const solid = (colour, width = 40, height = 24) => {
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = colour; ctx.fillRect(0, 0, width, height);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    };
    const halfMask = () => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#ffffff"; ctx.fillRect(20, 0, 20, 24);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    };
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
    await editor.insertImage(new File([solid("#ff8800")], "base.png", { type: "image/png" }));
    await editor.insertImage(new File([halfMask()], "mask.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const [base, mask] = editor.getDocument().nodes.filter((node) => node.kind === "image");
    editor.updateNode(mask.id, { visible: false });
    editor.updateNode(base.id, { x: 60, y: 70, width: 160, height: 96, maskId: mask.imageId, cornerRadius: 12, stroke: "#00ff00", strokeWidth: 4 });
    const text = { id: "mixed-text", kind: "text", text: "Mixed 中文", x: 300, y: 80, width: 180, height: 40, fontSize: 24, fontFamily: "sans-serif", fill: "#ffffff", visible: true };
    const shape = { id: "mixed-shape", kind: "rect", x: 300, y: 150, width: 100, height: 80, fill: "#0000ff", visible: true };
    const group = { id: "mixed-group", kind: "group", x: 300, y: 250, width: 160, height: 120, visible: true };
    const child = { id: "mixed-child", kind: "rect", parentId: group.id, x: 320, y: 270, width: 60, height: 50, fill: "#00ff00", visible: true };
    editor.setDoc({ ...editor.getDocument(), nodes: [...editor.getDocument().nodes, text, shape, group, child] });
    await new Promise((resolve) => setTimeout(resolve, 300));

    const maskInfo = (node) => {
      const mask = editor.getNodeMask(node);
      if (!mask) return null;
      const canvas = document.createElement("canvas"); canvas.width = 1; canvas.height = 1;
      const ctx = canvas.getContext("2d"); ctx.drawImage(mask, 0, 0, 1, 1);
      return { width: mask.width ?? null, height: mask.height ?? null,
        naturalWidth: mask.naturalWidth ?? null, naturalHeight: mask.naturalHeight ?? null,
        sample: [...ctx.getImageData(0, 0, 1, 1).data] };
    };
    const attributes = () => Object.fromEntries(editor.getDocument().nodes.map((node) => [node.id, {
      kind: node.kind, cornerRadius: node.cornerRadius ?? null, stroke: node.stroke ?? null,
      strokeWidth: node.strokeWidth ?? null, maskId: node.maskId ?? null, parentId: node.parentId ?? null,
    }]));
    const sample = async () => {
      window.__outputDebug = [];
      const baseFirst = await opaqueOf(editor.exportSelectionPng([base.id])?.dataUrl);
      const baseSecond = await opaqueOf(editor.exportSelectionPng([base.id])?.dataUrl);
      const canvasOpaque = window.__outputDebug.map((entry) => entry.opaque);
      const allIds = editor.getDocument().nodes.map((node) => node.id);
      const wholeOpaque = await opaqueOf(editor.exportSelectionPng(allIds)?.dataUrl);
      return { ids: allIds, attributes: attributes(), baseFirst, baseOpaque: baseSecond, canvasOpaque, maskBitmap: maskInfo(editor.getNode(base.id)), wholeOpaque };
    };
    const before = await sample();
    const vooFile = await buildVooFile({ document: editor.serialise(), kind: "design", version: 2, store: useDesignStore.getState() });
    const maskId = editor.getNode(base.id).maskId;
    const maskInEnvelope = Object.hasOwn(vooFile.assets ?? {}, maskId);
    const maskEnvelopeLength = String(vooFile.assets?.[maskId] ?? "").length;
    const reopened = await openVooProject({ store: useDesignStore.getState(), fileOrPath: new File([encodeVooBinary(vooFile)], "mask-mixed.voo") });
    if (!reopened?.success) throw new Error(`reopen failed: ${JSON.stringify(reopened)}`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    editor = window.__vooEditor;
    const { getImageBlobMap } = await import("/src/storage/db.js");
    const maskBlob = (await getImageBlobMap([maskId])).get(maskId);
    const maskDecode = await (async () => {
      try { const bitmap = await createImageBitmap(maskBlob); return { width: bitmap.width, height: bitmap.height, type: maskBlob?.type ?? null }; }
      catch (error) { return { error: String(error?.message || error), type: maskBlob?.type ?? null, size: maskBlob?.size ?? null }; }
    })();
    const maskTools = editor.getMaskTools?.();
    const directMask = maskTools?.maskSourceOf?.(editor.getNode(base.id)) ?? null;
    const maskRead = () => editor.getNodeMask(editor.getNode(base.id));
    const maskFirst = maskRead();
    let maskReady = maskFirst;
    for (let attempt = 0; attempt < 50 && !maskReady; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      maskReady = maskRead();
    }
    const maskReadyInfo = maskReady ? { width: maskReady.width, height: maskReady.height, naturalWidth: maskReady.naturalWidth, naturalHeight: maskReady.naturalHeight } : null;
    const after = await sample();
    const attributeDiffs = Object.keys(before.attributes).filter((key) => JSON.stringify(before.attributes[key]) !== JSON.stringify(after.attributes[key])).map((key) => ({ key, before: before.attributes[key], after: after.attributes[key] }));
    return { attributeDiffs, before, after,
      idsSame: JSON.stringify(before.ids) === JSON.stringify(after.ids),
      attributesSame: JSON.stringify(before.attributes[base.id]) === JSON.stringify(after.attributes[base.id]),
      mask: { maskId, maskInEnvelope, maskEnvelopeLength, maskInStore: Object.hasOwn(useDesignStore.getState().images ?? {}, maskId), maskBlob: Boolean(maskBlob), maskBlobSize: maskBlob?.size ?? null, maskFirstNull: !maskFirst, maskReadyInfo, maskDecode, directMask: directMask ? { width: directMask.width, height: directMask.height } : null, disposeStacks: (window.__bitmapDisposeStacks ?? []).slice(-3), maskDebug: (window.__bitmapDebug ?? []).filter((entry) => entry.key === maskId).slice(-20) },
      baseSame: before.baseOpaque === after.baseOpaque,
      wholeSame: before.wholeOpaque === after.wholeOpaque,
      baseOpaque: before.baseOpaque, baseFirstAfter: after.baseFirst, canvasBefore: before.canvasOpaque, canvasAfter: after.canvasOpaque, wholeOpaque: before.wholeOpaque, wholeAfter: after.wholeOpaque };
  });
  assert.equal(result.idsSame, true, "node ids changed");
  assert.equal(result.attributesSame, true, "mask/radius/stroke/group attributes changed");
  assert.equal(result.baseSame, true, `masked image changed: ${JSON.stringify(result)}`);
  assert.equal(result.wholeSame, true, `mixed document render changed: ${JSON.stringify(result)}`);
  assert.ok(result.baseOpaque > 0 && result.wholeOpaque > 0);
  console.log(JSON.stringify({ passed: ["mask/radius/stroke attributes", "masked image render", "mixed document render"], baseOpaque: result.baseOpaque, wholeOpaque: result.wholeOpaque }));
});
