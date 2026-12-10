import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { encodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { openVooProject } = await import("/src/canvas/store/open-project.js");
    const { buildVooFile } = await import("/src/canvas/store/project_io.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const png = (paint) => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      paint(canvas.getContext("2d"));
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
    const roundtrip = async (name, patch, extraNodes = []) => {
      let editor = window.__vooEditor;
      editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 800, height: 600, nodes: extraNodes.map((node) => ({ ...node })) });
      await editor.insertImage(new File([png((ctx) => { ctx.fillStyle = "#ff8800"; ctx.fillRect(0, 0, 40, 24); })], `${name}-base.png`, { type: "image/png" }));
      await editor.insertImage(new File([png((ctx) => { ctx.fillStyle = "#ffffff"; ctx.fillRect(20, 0, 20, 24); })], `${name}-mask.png`, { type: "image/png" }));
      await new Promise((resolve) => setTimeout(resolve, 400));
      const images = editor.getDocument().nodes.filter((node) => node.kind === "image");
      const [base, mask] = images;
      editor.updateNode(mask.id, { visible: false });
      editor.updateNode(base.id, { x: 80, y: 80, width: 160, height: 96, maskId: mask.imageId, ...patch });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const attributes = () => { const node = editor.getNode(base.id); return { maskId: node.maskId ?? null, blendMode: node.blendMode ?? null, fill: node.fill ?? null, parentId: node.parentId ?? null, cornerRadius: node.cornerRadius ?? null }; };
      const sample = async () => {
        await opaqueOf(editor.exportSelectionPng([base.id])?.dataUrl);
        return { attributes: attributes(), opaque: await opaqueOf(editor.exportSelectionPng([base.id])?.dataUrl), ids: editor.getDocument().nodes.map((node) => node.id) };
      };
      const before = await sample();
      const vooFile = await buildVooFile({ document: editor.serialise(), kind: "design", version: 2, store: useDesignStore.getState() });
      const reopened = await openVooProject({ store: useDesignStore.getState(), fileOrPath: new File([encodeVooBinary(vooFile)], `${name}.voo`) });
      if (!reopened?.success) throw new Error(`reopen failed ${name}`);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      editor = window.__vooEditor;
      const after = await sample();
      return { name, before, after,
        attributesSame: JSON.stringify(before.attributes) === JSON.stringify(after.attributes),
        opaqueSame: before.opaque === after.opaque && before.opaque > 0,
        idsSame: JSON.stringify(before.ids) === JSON.stringify(after.ids) };
    };
    return [
      await roundtrip("gradient", { fill: "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)" }),
      await roundtrip("blend", { blendMode: "multiply" }),
      await roundtrip("nested", { parentId: "group" }, [
        { id: "board", kind: "group", isFrame: true, frame: true, x: 0, y: 0, width: 700, height: 500, fill: "#222222", visible: true },
        { id: "group", kind: "group", parentId: "board", x: 40, y: 40, width: 500, height: 400, visible: true },
      ]),
    ];
  });
  for (const item of results) {
    assert.equal(item.idsSame, true, `${item.name}: ids changed`);
    assert.equal(item.attributesSame, true, `${item.name}: attributes changed`);
    assert.equal(item.opaqueSame, true, `${item.name}: render changed ${item.before.opaque} -> ${item.after.opaque}`);
  }
  console.log(JSON.stringify({ passed: results.map((item) => item.name), opaque: results.map((item) => [item.before.opaque, item.after.opaque]) }));
});
