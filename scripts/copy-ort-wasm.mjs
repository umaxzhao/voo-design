// Copies the ONNX Runtime wasm binaries and their loaders into public/ort.
// ort_runtime.js and module_loader.js expect these unhashed file names under /ort/,
// and the runtime builds the wasm URL itself, so Vite cannot discover them.
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, "node_modules/onnxruntime-web/dist");
const targetDir = path.join(root, "public/ort");

// Both matting (ort_runtime.js) and AI repair (ai-repair-worker.js) use the
// unified JSEP runtime (`onnxruntime-web`), which supports both WebGPU and
// WASM SIMD in a single binary pair — saving ~40 MB over shipping duplicate
// non-JSEP and Asyncify variants.
const ORT_FILES = [
  "ort-wasm-simd-threaded.jsep.wasm",
  "ort-wasm-simd-threaded.jsep.mjs",
];

const STALE_ORT_FILES = [
  "ort-wasm-simd-threaded.wasm",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.jspi.wasm",
  "ort-wasm-simd-threaded.jspi.mjs",
];

mkdirSync(targetDir, { recursive: true });
for (const stale of STALE_ORT_FILES) {
  rmSync(path.join(targetDir, stale), { force: true });
}
for (const file of ORT_FILES) {
  const from = path.join(sourceDir, file);
  // Fail fast: a missing binary would otherwise surface later as a model start error.
  if (!existsSync(from)) {
    throw new Error(`onnxruntime-web file missing: ${from}. Run npm install first.`);
  }
  copyFileSync(from, path.join(targetDir, file));
}
console.log(`Copied ${ORT_FILES.length} ONNX Runtime files to public/ort`);
