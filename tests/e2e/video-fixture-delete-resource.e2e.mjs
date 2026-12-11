import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const fixtureBase64 = readFileSync(new URL("../fixtures/media/tiny-1s.mp4", import.meta.url)).toString("base64");

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async (fixtureBase64) => {
    const { createVideoNode } = await import("/src/canvas/editor/scene-video.js");
    const binary = atob(fixtureBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    const load = async (src) => {
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "metadata";
      video.src = src;
      try {
        await new Promise((resolve, reject) => {
          video.onloadedmetadata = resolve;
          video.onerror = () => reject(new Error("VIDEO_LOAD_FAILED"));
          setTimeout(() => reject(new Error("VIDEO_LOAD_TIMEOUT")), 10000);
          video.load();
        });
        return { ok: true, duration: video.duration, width: video.videoWidth, height: video.videoHeight };
      } catch (error) {
        return { ok: false, error: String(error.message ?? error) };
      } finally {
        video.removeAttribute("src");
        video.load();
      }
    };
    const loaded = await load(url);
    if (!loaded.ok) { URL.revokeObjectURL(url); return { loaded }; }

    const e = window.__vooEditor;
    e.setTool("select");
    const video = createVideoNode({
      x: 20, y: 20, width: 128, height: 72, src: url, assetId: "asset-real-video",
      media: { inPoint: 0, outPoint: 1, speed: 1, volume: 0.5, muted: false, loop: true },
      name: "Real video",
    });
    e.setDoc({ ...e.getDocument(), nodes: [...e.getDocument().nodes, video] }, { name: "Insert video" });
    const id = video.id;
    e.selectExactly([id]);
    e.deleteSelected();
    const afterDelete = Boolean(e.getNode(id));
    await e.undo();
    const restored = e.getNode(id);
    const reloaded = await load(restored?.src);
    const fieldsKept = restored?.src === url && restored?.assetId === "asset-real-video" &&
      JSON.stringify(restored?.media) === JSON.stringify(video.media);
    await e.redo();
    const afterRedo = Boolean(e.getNode(id));
    await e.undo();
    const secondReload = await load(e.getNode(id)?.src);
    URL.revokeObjectURL(url);
    return { loaded, afterDelete, restored: Boolean(restored), fieldsKept, reloaded, afterRedo, secondReload };
  }, fixtureBase64);
  console.log(JSON.stringify(result));
  assert.equal(result.loaded.ok, true, `the fixture must decode: ${result.loaded.error ?? ""}`);
  assert.ok(result.loaded.duration >= 0.9 && result.loaded.duration <= 1.1);
  assert.equal(result.afterDelete, false);
  assert.equal(result.restored, true);
  assert.equal(result.fieldsKept, true);
  assert.equal(result.reloaded.ok, true, "the decoder can load the restored source");
  assert.equal(result.afterRedo, false);
  assert.equal(result.secondReload.ok, true);
});
