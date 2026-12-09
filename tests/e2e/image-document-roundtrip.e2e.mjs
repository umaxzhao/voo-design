// Synthetic image document: created through the editor, saved to the .voo
// binary envelope and reopened. This is not a shipped real-world fixture.
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { encodeVooBinary, decodeVooBinary } = await import("/src/canvas/store/voo_binary.js");
    const { openVooProject } = await import("/src/canvas/store/open-project.js");
    const { buildVooFile } = await import("/src/canvas/store/project_io.js");
    const { useDesignStore } = await import("/src/store/design_store.js");
    const canvas = document.createElement("canvas");
    canvas.width = 40; canvas.height = 24;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ff8800"; ctx.fillRect(0, 0, 20, 24);
    ctx.fillStyle = "#0088ff"; ctx.fillRect(20, 0, 20, 24);
    const bytes = Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    const e = window.__vooEditor;
    e.setDoc({ ...e.getDocument(), isCanvasRoot: true, width: 600, height: 400, nodes: [] });
    await e.insertImage(new File([bytes], "synthetic.png", { type: "image/png" }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const beforeDoc = e.getDocument();
    const imageNode = beforeDoc.nodes.find((node) => node.kind === "image");
    if (!imageNode?.imageId) throw new Error("image node did not get an asset id");
    const vooFile = await buildVooFile({ document: e.serialise(), kind: "design", version: 2, store: useDesignStore.getState() });
    const beforeAssets = vooFile.assets;
    const beforeBytes = beforeAssets[imageNode.imageId];
    if (!beforeBytes) return { error: "missing", imageId: imageNode.imageId, imageKeys: Object.keys(beforeAssets).slice(0, 5) };

    const saved = encodeVooBinary(vooFile);
    const decoded = decodeVooBinary(saved);
    const reopened = await openVooProject({ store: useDesignStore.getState(), fileOrPath: new File([saved], "synthetic-image.voo") });
    if (!reopened?.success) throw new Error(`reopen failed: ${JSON.stringify(reopened)}`);
    await new Promise((resolve) => setTimeout(resolve, 800));
    const afterDoc = window.__vooEditor.getDocument();
    const afterNode = afterDoc.nodes.find((node) => node.kind === "image");
    const afterBytes = decoded.assets?.[afterNode?.imageId] ?? decoded.images?.[afterNode?.imageId];
    return {
      beforeNodes: beforeDoc.nodes.length,
      afterNodes: afterDoc.nodes.length,
      beforeImageId: imageNode.imageId,
      afterImageId: afterNode?.imageId,
      imageBytesSame: beforeBytes === afterBytes,
      beforeLength: beforeBytes.length,
      afterLength: String(afterBytes ?? "").length,
    };
  });
  assert.equal(result.afterNodes, result.beforeNodes, "node count changed");
  assert.equal(result.imageBytesSame, true, "image bytes changed");
  console.log(JSON.stringify({ passed: ["node count", "image bytes"], synthetic: true, ...result }));
});
