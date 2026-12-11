import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createVideoNode } = await import("/src/canvas/editor/scene-video.js");
    const e = window.__vooEditor;
    e.setTool("select");
    const blob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: "video/webm" });
    const url = URL.createObjectURL(blob);
    const fetchOk = async (target) => {
      if (!target) return false;
      try { return (await fetch(target)).ok; } catch { return false; }
    };
    const video = createVideoNode({
      x: 20, y: 20, width: 120, height: 68, src: url, assetId: "asset-video-1",
      media: { inPoint: 0, outPoint: 2, speed: 1, volume: 0.5, muted: false, loop: true },
      name: "Video layer",
    });
    e.setDoc({ ...e.getDocument(), nodes: [...e.getDocument().nodes, video] }, { name: "Insert video" });
    const id = video.id;
    const beforeFetch = await fetchOk(url);
    e.selectExactly([id]);
    e.deleteSelected();
    const afterDelete = Boolean(e.getNode(id));
    const afterDeleteFetch = await fetchOk(url);
    await e.undo();
    const restored = e.getNode(id);
    const afterUndoFetch = await fetchOk(restored?.src);
    await e.redo();
    const afterRedoFetch = await fetchOk(url);
    await e.undo();
    const finalFetch = await fetchOk(e.getNode(id)?.src);
    URL.revokeObjectURL(url);
    return {
      beforeFetch, afterDelete, afterDeleteFetch,
      restored: Boolean(restored),
      srcKept: restored?.src === url,
      assetKept: restored?.assetId === "asset-video-1",
      mediaKept: JSON.stringify(restored?.media) === JSON.stringify(video.media),
      afterUndoFetch, afterRedoFetch, finalFetch,
    };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.beforeFetch, true);
  assert.equal(result.afterDelete, false);
  assert.equal(result.restored, true, "undo restores the video node");
  assert.equal(result.srcKept, true);
  assert.equal(result.assetKept, true);
  assert.equal(result.mediaKept, true);
  assert.equal(result.afterUndoFetch, true, "the video source still resolves after undo");
  assert.equal(result.afterRedoFetch, true);
  assert.equal(result.finalFetch, true, "a second undo keeps the source alive");
});
