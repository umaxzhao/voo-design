// Feature-detection probe for the optional browser APIs the editor touches.
//
// Runs inside the real editor page in Chromium, WebKit and Firefox, records
// availability (plus the OffscreenCanvas fallback), and prints a matrix for
// docs/qa/feature-detection.md. Use the browser compatibility smoke for the
// behavioural fallbacks (file import/export without File System Access).
//
//   node tests/e2e/feature-detection.e2e.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUTPUT_DIR = process.env.VOO_FEATURE_OUTPUT_DIR || join(ROOT, "visual-report");
const VIEWPORT = { width: 1440, height: 900 };
const BROWSERS = ["chromium", "webkit", "firefox"];

const mark = (value) => (value ? "yes" : "no");

async function collect(browserName) {
  let features;
  await withEditorBrowser(async ({ page }) => {
    features = await page.evaluate(async () => {
      const result = {};
      result.fileSystemAccess = {
        open: typeof window.showOpenFilePicker === "function",
        save: typeof window.showSaveFilePicker === "function",
        directory: typeof window.showDirectoryPicker === "function",
      };
      result.opfs = typeof navigator.storage?.getDirectory === "function";
      result.sharedArrayBuffer = typeof SharedArrayBuffer !== "undefined";
      result.crossOriginIsolated = window.crossOriginIsolated === true;
      result.offscreenCanvas = typeof OffscreenCanvas !== "undefined";
      result.webgl2 = (() => {
        try { return Boolean(document.createElement("canvas").getContext("webgl2")); } catch { return false; }
      })();
      result.webgl1 = (() => {
        try { return Boolean(document.createElement("canvas").getContext("webgl")); } catch { return false; }
      })();
      result.webCodecs = {
        videoEncoder: typeof VideoEncoder !== "undefined",
        videoDecoder: typeof VideoDecoder !== "undefined",
        audioEncoder: typeof AudioEncoder !== "undefined",
        videoFrame: typeof VideoFrame !== "undefined",
        encodedVideoChunk: typeof EncodedVideoChunk !== "undefined",
      };
      result.createImageBitmap = typeof createImageBitmap === "function";
      result.createImageBitmapOptions = { supported: false, reason: "createImageBitmap unavailable" };
      if (result.createImageBitmap) {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        canvas.getContext("2d").fillRect(0, 0, 16, 16);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        try {
          const bitmap = await createImageBitmap(blob, { resizeWidth: 8, resizeHeight: 8, resizeQuality: "high" });
          result.createImageBitmapOptions = { supported: true, width: bitmap.width, height: bitmap.height };
          bitmap.close?.();
        } catch (error) {
          result.createImageBitmapOptions = { supported: false, reason: String(error) };
        }
      }

      // The shared canvas factory must survive a platform without
      // OffscreenCanvas by falling back to a DOM canvas.
      const original = window.OffscreenCanvas;
      let simulated = false;
      try {
        window.OffscreenCanvas = undefined;
        simulated = typeof OffscreenCanvas === "undefined";
        const { createCanvas } = await import("/src/canvas/editor/upscale-canvas.js");
        const canvas = createCanvas(4, 4);
        result.offscreenFallback = { simulated, ok: true, kind: canvas.constructor.name };
      } catch (error) {
        result.offscreenFallback = { simulated, ok: false, error: String(error) };
      } finally {
        window.OffscreenCanvas = original;
      }
      return result;
    });
  }, { browserName, viewport: VIEWPORT });
  return features;
}

await mkdir(OUTPUT_DIR, { recursive: true });
const results = [];
for (const browserName of BROWSERS) {
  const features = await collect(browserName);
  results.push({ browser: browserName, features });
  if (!features.webgl2 && !features.webgl1) throw new Error(`${browserName}: no WebGL context for the editor`);
  if (!features.createImageBitmap) throw new Error(`${browserName}: createImageBitmap is required by the image pipeline`);
  if (!features.offscreenFallback.ok) throw new Error(`${browserName}: no canvas fallback without OffscreenCanvas: ${features.offscreenFallback.error}`);
}

const rows = [
  ["File System Access (open/save/dir)", (f) => `${mark(f.fileSystemAccess.open)}/${mark(f.fileSystemAccess.save)}/${mark(f.fileSystemAccess.directory)}`],
  ["OPFS", (f) => mark(f.opfs)],
  ["SharedArrayBuffer", (f) => `${mark(f.sharedArrayBuffer)} (crossOriginIsolated: ${mark(f.crossOriginIsolated)})`],
  ["OffscreenCanvas", (f) => mark(f.offscreenCanvas)],
  ["OffscreenCanvas fallback", (f) => `${mark(f.offscreenFallback.ok)} (${f.offscreenFallback.kind ?? f.offscreenFallback.error})`],
  ["WebGL2 / WebGL1", (f) => `${mark(f.webgl2)}/${mark(f.webgl1)}`],
  ["WebCodecs VideoEncoder", (f) => mark(f.webCodecs.videoEncoder)],
  ["WebCodecs VideoDecoder", (f) => mark(f.webCodecs.videoDecoder)],
  ["WebCodecs AudioEncoder", (f) => mark(f.webCodecs.audioEncoder)],
  ["createImageBitmap", (f) => mark(f.createImageBitmap)],
  ["createImageBitmap resize options", (f) => mark(f.createImageBitmapOptions.supported)],
];
process.stdout.write(`\n| API | ${BROWSERS.join(" | ")} |\n| --- | ${BROWSERS.map(() => "---").join(" | ")} |\n`);
for (const [label, value] of rows) {
  process.stdout.write(`| ${label} | ${results.map((result) => value(result.features)).join(" | ")} |\n`);
}
await writeFile(join(OUTPUT_DIR, "feature-detection.json"), JSON.stringify(results, null, 2));
process.stdout.write(`\nFeature report: ${join(OUTPUT_DIR, "feature-detection.json")}\n`);
