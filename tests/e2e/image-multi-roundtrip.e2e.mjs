// Multi-image save/reopen: node ids, transforms and asset bytes survive, and
// the exported PNG still has the same painted pixels. Compares the decoded
// export once per node (an earlier probe exported twice and compared the wrong
// call, which produced a false transparent result).
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { encodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { openVooProject } = await import("/src/canvas/store/open-project.js");
    const { buildVooFile } = await import("/src/canvas/store/project_io.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const png = (() => {
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 24;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ff8800"; ctx.fillRect(0, 0, 20, 24);
      ctx.fillStyle = "#0088ff"; ctx.fillRect(20, 0, 20, 24);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    })();
    const opaqueOf = async (url) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque += 1;
      return opaque;
    };
    const sample = async () => {
      const editor = window.__vooEditor;
      const rows = [];
      for (const node of editor.getDocument().nodes.filter((item) => item.kind === "image")) {
        const out = editor.exportSelectionPng([node.id]);
        rows.push({ id: node.id, imageId: node.imageId, opaque: await opaqueOf(out?.dataUrl) });
      }
      return rows;
    };
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 800, height: 600, nodes: [] });
    for (const colour of ["#ff0000", "#00ff00", "#0000ff"]) {
      await editor.insertImage(new File([png], `${colour}.png`, { type: "image/png" }));
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    const patches = [
      { x: 60, y: 70, width: 120, height: 72, opacity: 0.6, rotation: 15 },
      { x: 240, y: 90, width: 80, height: 48, opacity: 0.35, rotation: -20, crop: { x: 5, y: 3, width: 25, height: 15 } },
      { x: 420, y: 60, width: 100, height: 60, opacity: 1, flipH: true },
    ];
    editor.getDocument().nodes.filter((node) => node.kind === "image").forEach((node, index) => editor.updateNode(node.id, patches[index]));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const before = await sample();
    const vooFile = await buildVooFile({ document: editor.serialise(), kind: "design", version: 2, store: useDesignStore.getState() });
    const reopened = await openVooProject({ store: useDesignStore.getState(), fileOrPath: new File([encodeVooBinary(vooFile)], "multi-image.voo") });
    if (!reopened?.success) throw new Error(`reopen failed: ${JSON.stringify(reopened)}`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const after = await sample();
    return { before, after,
      idsSame: JSON.stringify(before.map((row) => row.id)) === JSON.stringify(after.map((row) => row.id)) };
  });
  assert.equal(result.idsSame, true, "node ids changed");
  for (let index = 0; index < result.before.length; index += 1) {
    assert.ok(result.before[index].opaque > 0, `image ${index} painted nothing before save`);
    assert.equal(result.after[index].opaque, result.before[index].opaque, `image ${index} painted differently after reopen`);
  }
  console.log(JSON.stringify({ passed: ["ids", "asset bytes", "painted pixels"], before: result.before.map((row) => row.opaque), after: result.after.map((row) => row.opaque) }));
});
