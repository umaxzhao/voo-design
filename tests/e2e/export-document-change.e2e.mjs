import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { exportSceneVideo } = await import("/src/canvas/editor/scene-video-export.js");
    const e = window.__vooEditor;
    e.setTool("select");
    const attempt = async (mutate) => {
      const node = e.addRectAt({ x: 40, y: 40 });
      e.updateNode(node.id, { width: 80, height: 80, fill: "#ff0000" });
      e.setDoc({ ...e.getDocument(), timeline: { duration: 10, fps: 30 } }, { name: "Timeline" });
      const promise = exportSceneVideo(e, { format: "mp4", scale: 1 });
      await new Promise((resolve) => setTimeout(resolve, 50));
      mutate(node.id);
      try {
        const blob = await promise;
        return { outcome: "resolved", size: blob?.size ?? 0 };
      } catch (error) {
        return { outcome: "rejected", message: String(error?.message ?? error) };
      }
    };
    const edited = await attempt((id) => e.updateNode(id, { x: 90 }));
    const deleted = await attempt((id) => { e.selectExactly([id]); e.deleteSelected(); });
    return { edited, deleted };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.edited, { outcome: "rejected", message: "EXPORT_VIDEO_CHANGED" });
  assert.deepEqual(result.deleted, { outcome: "rejected", message: "EXPORT_VIDEO_CHANGED" });
});
