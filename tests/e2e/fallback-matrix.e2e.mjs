// Fallback matrix: force optional browser APIs to be missing and prove the
// editor still opens a document, draws and exports a PNG. The WebCodecs
// scenario also proves the audio/video export path fails with a readable
// Error instead of crashing.
//
//   node tests/e2e/fallback-matrix.e2e.mjs
//
// Runs Chromium, WebKit and Firefox; prints a matrix and exits 1 on any failure.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUTPUT_DIR = process.env.VOO_FALLBACK_OUTPUT_DIR || join(ROOT, "visual-report/fallback-matrix");
const VIEWPORT = { width: 1440, height: 900 };
const BROWSERS = ["chromium", "webkit", "firefox"];

const SCENARIOS = [
  { id: "no-offscreen-canvas", init: () => { window.OffscreenCanvas = undefined; } },
  {
    id: "no-webgl2",
    init: () => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(type, ...args) {
        if (type === "webgl2") return null;
        return original.call(this, type, ...args);
      };
      if (typeof OffscreenCanvas !== "undefined") {
        const originalOffscreen = OffscreenCanvas.prototype.getContext;
        OffscreenCanvas.prototype.getContext = function getContext(type, ...args) {
          if (type === "webgl2") return null;
          return originalOffscreen.call(this, type, ...args);
        };
      }
    },
  },
  {
    id: "no-webcodecs",
    init: () => {
      for (const name of ["VideoEncoder", "VideoDecoder", "AudioEncoder", "AudioDecoder",
        "VideoFrame", "AudioData", "EncodedVideoChunk", "EncodedAudioChunk"]) {
        try {
          Object.defineProperty(window, name, { value: undefined, configurable: true });
        } catch {
          window[name] = undefined;
        }
      }
    },
  },
  {
    id: "no-create-image-bitmap",
    init: () => { window.createImageBitmap = undefined; },
  },
  {
    id: "no-file-system-access",
    init: () => {
      window.showOpenFilePicker = undefined;
      window.showSaveFilePicker = undefined;
      window.showDirectoryPicker = undefined;
    },
  },
];

const artboardPoint = (page, x, y) => page.evaluate(({ x, y }) => {
  const board = document.querySelector("[data-editor-artboard]");
  if (!board) throw new Error("Editor artboard is not mounted");
  const bounds = board.getBoundingClientRect();
  const doc = window.__vooEditor.getDocument();
  return { x: bounds.left + x * bounds.width / doc.width, y: bounds.top + y * bounds.height / doc.height };
}, { x, y });

/** A tiny valid mono WAV, only used to make the document genuinely audible. */
function wavDataUrl() {
  const sampleRate = 8000;
  const samples = 800;
  const buffer = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buffer);
  const text = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, samples * 2, true);
  return `data:audio/wav;base64,${Buffer.from(buffer).toString("base64")}`;
}

async function exerciseEditor(page, scenario) {
  const steps = { open: false, draw: false, exportPng: false };
  const forced = await page.evaluate(() => ({
    offscreenCanvas: typeof OffscreenCanvas === "undefined",
    webgl2: !document.createElement("canvas").getContext("webgl2"),
    webCodecs: typeof VideoEncoder === "undefined" && typeof AudioEncoder === "undefined",
    createImageBitmap: typeof createImageBitmap === "undefined",
    fileSystemAccess: typeof window.showOpenFilePicker === "undefined"
      && typeof window.showSaveFilePicker === "undefined"
      && typeof window.showDirectoryPicker === "undefined",
  }));
  const expected = {
    "no-offscreen-canvas": "offscreenCanvas",
    "no-webgl2": "webgl2",
    "no-webcodecs": "webCodecs",
    "no-create-image-bitmap": "createImageBitmap",
    "no-file-system-access": "fileSystemAccess",
  }[scenario];
  if (!forced[expected]) throw new Error(`Scenario ${scenario} did not force ${expected}: ${JSON.stringify(forced)}`);
  const state = await page.evaluate(() => ({
    documentId: window.__vooStore?.activeDocumentId,
    hasEditor: Boolean(window.__vooEditor),
  }));
  if (!state.documentId || !state.hasEditor) throw new Error(`Document did not open: ${JSON.stringify(state)}`);
  steps.open = true;

  const start = await artboardPoint(page, 100, 100);
  const end = await artboardPoint(page, 300, 240);
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__vooEditor.getDocument().nodes.length > 0);
  steps.draw = true;

  await page.getByTestId("titlebar-export").click();
  const dialog = page.getByTestId("design-export-dialog");
  await dialog.waitFor();
  await dialog.getByTestId("file-mode-export").click();
  await dialog.getByRole("button", { name: /^PNG/ }).click();
  const downloadReady = page.waitForEvent("download", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const download = await downloadReady;
  const file = join(OUTPUT_DIR, `${scenario}-export.png`);
  await download.saveAs(file);
  const bytes = await readFile(file);
  if (bytes.subarray(1, 4).toString() !== "PNG") throw new Error("PNG export did not produce a PNG");
  steps.exportPng = true;

  if (scenario === "no-file-system-access") {
    // The native picker is gone, so import must use the file-input fallback.
    const chooserReady = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /^Open file/ }).click();
    const chooser = await chooserReady;
    await chooser.setFiles(join(ROOT, "tests/fixtures/roundtrip/layout-1.fig"));
    await page.waitForFunction(() => window.__vooEditor?.getDocument().nodes.some((node) => node.name === "Card"), null, { timeout: 60_000 });
    steps.importFallback = true;
  }

  if (scenario === "no-webcodecs") {
    steps.audioError = await page.evaluate(async (wav) => {
      const editor = window.__vooEditor;
      const doc = editor.getDocument();
      editor.setDoc({
        ...doc,
        nodes: [...doc.nodes, {
          id: "audio-probe", kind: "audio", name: "Audio probe",
          x: 0, y: 0, width: 80, height: 30, visible: true,
          src: wav, media: { volume: 1 },
        }],
      });
      const { collectAudibleLayers, exportSceneVideo } = await import("/src/canvas/editor/scene-video-export.js");
      const audible = collectAudibleLayers(window.__vooEditor.getDocument()).length;
      const recorder = window.MediaRecorder;
      window.MediaRecorder = undefined;
      try {
        await exportSceneVideo(window.__vooEditor, { format: "mp4", resolveCanvas: (width, height) => {
          const canvas = document.createElement("canvas");
          canvas.width = width; canvas.height = height;
          return canvas;
        } });
        return { audible, resolved: true };
      } catch (error) {
        return {
          audible,
          resolved: false,
          isError: error instanceof Error,
          message: error?.message ?? String(error),
        };
      } finally {
        window.MediaRecorder = recorder;
      }
    }, wavDataUrl());
    if (steps.audioError.audible !== 1) throw new Error(`Audio fixture was not audible: ${JSON.stringify(steps.audioError)}`);
    if (steps.audioError.resolved || !steps.audioError.isError || !steps.audioError.message) {
      throw new Error(`Audio export did not report a readable error: ${JSON.stringify(steps.audioError)}`);
    }
  }
  return steps;
}

const results = [];
for (const scenario of SCENARIOS) {
  for (const browserName of BROWSERS) {
    const startedAt = Date.now();
    let steps = {};
    let failure = null;
    try {
      await withEditorBrowser(async ({ page }) => {
        page.setDefaultTimeout(20_000);
        steps = await exerciseEditor(page, scenario.id);
      }, {
        browserName,
        viewport: VIEWPORT,
        preparePage: async (page) => page.addInitScript(scenario.init),
      });
    } catch (error) {
      failure = String(error).split("\n").slice(0, 5).join("\n");
    }
    results.push({
      scenario: scenario.id,
      browser: browserName,
      result: failure ? "fail" : "pass",
      steps,
      durationSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      failure,
    });
    process.stdout.write(`${scenario.id}:${browserName} ${failure ? "FAIL" : "PASS"} ${JSON.stringify(steps)} ${results.at(-1).durationSeconds}s\n`);
    if (failure) process.stdout.write(`  ${failure.replaceAll("\n", "\n  ")}\n`);
  }
}

process.stdout.write("\n| Scenario | Browser | open | draw | export PNG | import fallback | audio error | Result |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n");
for (const result of results) {
  const mark = (value) => (value === undefined ? "n/a" : value ? "pass" : "fail");
  const audio = result.steps.audioError
    ? `${result.steps.audioError.message}`
    : "n/a";
  process.stdout.write(`| ${result.scenario} | ${result.browser} | ${mark(result.steps.open)} | ${mark(result.steps.draw)} | ${mark(result.steps.exportPng)} | ${mark(result.steps.importFallback)} | ${audio} | ${result.result} |\n`);
}
process.stdout.write(`\nScreenshots: ${OUTPUT_DIR}\n`);
if (results.some((result) => result.result === "fail")) process.exitCode = 1;
