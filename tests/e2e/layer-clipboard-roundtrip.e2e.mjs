import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createDocument, createGroupNode, createTextNode, createPathNode } = await import("/src/canvas/editor/scene_model.js");
    const { buildVooFile } = await import("/src/canvas/store/project_io.js");
    const { encodeVooBinary, decodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { openVooProject } = await import("/src/canvas/store/open-project.js");
    const store = useDesignStore.getState;
    // Untrusted events exercise the app shortcut listeners without OS default actions.
    const shortcut = (key, shiftKey = false) => {
      const event = new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`,
        metaKey: true, shiftKey, bubbles: true, cancelable: true });
      if (document.body.dispatchEvent(event)) throw new Error(`Shortcut ${key} was not handled`);
    };
    const ready = async (previous, matches) => {
      for (let i = 0; i < 300; i++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        const editor = window.__vooEditor;
        if (editor && editor !== previous && matches(editor.getDocument()) &&
          document.querySelector('[data-testid="design-editor"] [data-open-guard="off"]')) return editor;
      }
      throw new Error(`Editor not ready for ${store().editingNodeId}, ${window.__vooEditor?.getDocument()?.canvasId}`);
    };
    const initial = window.__vooEditor;
    const pages = ["first", "second"].map(id => ({ id, label: id, canvasType: "design",
      sceneDoc: { ...createDocument(600, 400), canvasId: id, isCanvasRoot: true } }));
    store().loadVooProject({ vooData: { document: { version: 2, pages, editingNodeId: "first" }, images: {} }, fileName: "paste.voo" });
    const source = await ready(initial, doc => doc.canvasId === "first");
    const canvas = document.createElement("canvas");
    canvas.width = 32; canvas.height = 24;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fa7700"; ctx.fillRect(0, 0, 32, 24);
    await source.insertImage(new File([await new Promise(resolve => canvas.toBlob(resolve))], "orange.png", { type: "image/png" }));
    const image = source.getDocument().nodes.find(n => n.kind === "image");
    const box = { x: 20, y: 40, width: 180, height: 100 };
    const layers = [
      { ...createGroupNode(box), id: "outer" },
      { ...createGroupNode(box), id: "inner", parentId: "outer" },
      { ...createPathNode({ points: [[25, 50], [70, 50], [70, 90]], closed: true, stroke: "#123456", strokeWidth: 2, fill: "#abcdef" }), id: "path", parentId: "inner" },
      { ...image, x: 30, y: 54, id: "photo", parentId: "inner", clipTo: "path" },
      { ...createTextNode({ x: 80, y: 92, text: "Hello", fill: "#223344", fontSize: 16 }), id: "label", parentId: "outer" },
    ];
    source.setDoc({ ...source.getDocument(), nodes: layers });
    source.selectExactly(["outer"]);
    const before = source.serialise();
    const asset = (await buildVooFile({ document: before, kind: "design", version: 2, store: store() })).assets[image.imageId];
    shortcut("c");
    store().focusEditorPage("second", { exclusive: true });
    const target = await ready(source, doc => doc.canvasId === "second");
    const frame = { ...createGroupNode({ x: 200, y: 80, width: 300, height: 200 }), isFrame: true, id: "outer" };
    target.setDoc({ ...target.getDocument(), nodes: [frame] });
    target.selectExactly([frame.id]);
    shortcut("v");
    const copied = target.getDocument().nodes.slice(1);
    if (copied[0]?.parentId !== frame.id) throw new Error(`Wrong destination ${copied[0]?.parentId}, expected ${frame.id}`);
    target.selectExactly([copied[0].id]);
    shortcut("x");
    const ids = editor => editor.getDocument().nodes.map(n => n.id);
    const cut = ids(target);
    await target.undo(); const restored = ids(target);
    await target.redo(); const recut = ids(target);
    store().focusEditorPage("first", { exclusive: true });
    const original = await ready(target, doc => doc.canvasId === "first");
    const unchanged = original.serialise().nodes;
    store().newVooProject({ label: "Paste destination" });
    const dest = await ready(original, doc => doc.canvasId !== "first" && !doc.nodes.length);
    dest.selectExactly([]);
    shortcut("v", true); const once = ids(dest);
    shortcut("v"); const twice = ids(dest);
    await dest.undo(); const undone = ids(dest);
    await dest.redo(); const redone = ids(dest);
    dest.updateNode(once[4], { text: "Edited" });
    const saved = encodeVooBinary(await buildVooFile({ document: dest.serialise(), kind: "design", version: 2, store: store() }));
    const decoded = decodeVooBinary(saved);
    const reopened = await openVooProject({ store: store(), fileOrPath: new File([saved], "copies.voo") });
    if (!reopened.success) throw new Error("Reopen failed");
    const after = await ready(dest, doc => doc.nodes.some(n => n.id === once[0]));
    const nodes = after.getDocument().nodes;
    return { before: before.nodes, unchanged, copied, cut, restored, recut, once, twice, undone, redone, nodes,
      imageKept: !!asset && nodes.filter(n => n.kind === "image").every(n => decoded.assets[n.imageId] === asset) };
  });
  assert.deepEqual(result.unchanged, result.before);
  assert.deepEqual(result.cut, ["outer"]);
  assert.deepEqual(result.restored, ["outer", ...result.copied.map(n => n.id)]);
  assert.deepEqual(result.recut, result.cut);
  assert.deepEqual(result.undone, result.once);
  assert.deepEqual(result.redone, result.twice);
  assert.deepEqual(result.nodes.map(n => n.id), result.twice);
  assert.equal(result.once.length, 5);
  assert.equal(result.twice.length, 10);
  assert.equal(new Set([...result.before, ...result.copied, ...result.nodes].map(n => n.id)).size, 20);
  assert.equal(result.copied[0].parentId, "outer");
  assert.equal(result.nodes[0].parentId ?? null, null);
  assert.equal(result.nodes[5].parentId ?? null, null);
  assert.ok(result.imageKept);
  for (const group of [result.copied, result.nodes.slice(0, 5), result.nodes.slice(5)]) {
    const [outer, inner, path, image, text] = group;
    assert.deepEqual(group.map(n => n.kind), result.before.map(n => n.kind));
    assert.deepEqual(group.slice(1).map(n => n.parentId), [outer.id, inner.id, inner.id, outer.id]);
    assert.equal(image.clipTo, path.id);
    assert.deepEqual(path.points, result.before[2].points);
    assert.equal(path.stroke, "#123456");
    assert.equal(text.fill, "#223344");
    assert.equal(text.text, outer.id === result.once[0] ? "Edited" : "Hello");
    group.forEach((node, i) => {
      assert.equal(node.x - outer.x, result.before[i].x - result.before[0].x);
      assert.equal(node.y - outer.y, result.before[i].y - result.before[0].y);
    });
  }
  assert.equal(result.nodes[0].x, result.copied[0].x);
  assert.equal(result.nodes[0].y, result.copied[0].y);
  console.log("Cross-page copy and cross-document cut survived history and binary reopen");
}, { preparePage: page => page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined })) });
