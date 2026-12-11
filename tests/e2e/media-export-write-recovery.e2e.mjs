import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { saveMediaExport } = await import("/src/canvas/media_export.js");
    const canvas = document.createElement("canvas");
    canvas.width = 2; canvas.height = 2;
    canvas.getContext("2d").fillRect(0, 0, 2, 2);
    const dataUrl = canvas.toDataURL("image/png");
    const original = window.vooElectron;
    const calls = { writes: 0, cleanup: [] };
    let mode = "busy-once";
    window.vooElectron = {
      chooseExportPath: async () => "/virtual/out.png",
      writeImageFile: async () => {
        calls.writes += 1;
        if (mode === "busy-once" && calls.writes === 1) {
          throw Object.assign(new Error("busy"), { code: "EBUSY" });
        }
        if (mode === "full") {
          throw Object.assign(new Error("no space"), { code: "ENOSPC" });
        }
      },
      deleteFile: async (path) => { calls.cleanup.push(path); },
    };
    try {
      const receipt = await saveMediaExport({ dataUrl, name: "out", format: "png" });
      const retried = { writes: calls.writes, cleanup: [...calls.cleanup], path: receipt?.path };
      calls.writes = 0; calls.cleanup.length = 0; mode = "full";
      let failure = null;
      try {
        await saveMediaExport({ dataUrl, name: "out", format: "png" });
      } catch (error) {
        failure = { code: error.code, cause: error.cause?.code };
      }
      const full = { writes: calls.writes, cleanup: [...calls.cleanup], failure };
      return { retried, full };
    } finally {
      window.vooElectron = original;
    }
  });
  console.log(JSON.stringify(result));
  assert.equal(result.retried.writes, 2, "a transient write is retried once");
  assert.deepEqual(result.retried.cleanup, ["/virtual/out.png"], "the partial file is removed before retry");
  assert.equal(result.retried.path, "/virtual/out.png");
  assert.equal(result.full.writes, 1, "a full disk is not retried");
  assert.deepEqual(result.full.cleanup, ["/virtual/out.png"], "the partial file is removed on failure");
  assert.deepEqual(result.full.failure, { code: "EXPORT_WRITE_FAILED", cause: "ENOSPC" });
});
