import { MODEL_BASE_URL } from "../../shared/app_endpoints.js";
import { VECTORIZE_MODEL_CACHE } from "./model_cache_names.js";
import { loadModelAssetBytes, deleteModelAsset } from "./model_asset_loader.js";
import { executeRustorizerModule } from "./rustorizer_wasi.js";

export const RUSTORIZER_MODEL = Object.freeze({
  id: "rustorizer",
  filename: "rustorizer.wasm",
  url: `${MODEL_BASE_URL}/rustorizer.wasm`,
  bytes: 1_463_712,
  labelKey: "settings.weights.vectorize",
});

const asset = {
  filename: RUSTORIZER_MODEL.filename,
  fallbackUrl: RUSTORIZER_MODEL.url,
  cacheName: VECTORIZE_MODEL_CACHE,
};
let compiledModule;

export async function downloadRustorizerModel(options) {
  await loadModelAssetBytes({ ...asset, ...options });
}

export async function deleteRustorizerModel() {
  compiledModule = undefined;
  return deleteModelAsset(asset);
}

function runInWorker(module, image, config, signal) {
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./rustorizer_worker.js", import.meta.url), { type: "module" });
  let onAbort;
  return new Promise((resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = ({ message }) => reject(new Error(message || "Rustorizer worker failed"));
    worker.onmessageerror = () => reject(new Error("Rustorizer worker returned an unreadable result"));
    const input = image.slice();
    worker.postMessage({ module, image: input, config }, [input.buffer]);
  }).finally(() => {
    signal?.removeEventListener("abort", onAbort);
    worker.terminate();
  });
}

export async function runLocalVectorize(imageBytes, config = {}, { onProgress, signal, wasmBytes } = {}) {
  signal?.throwIfAborted();
  const input = imageBytes instanceof Uint8Array ? imageBytes : new Uint8Array(imageBytes);
  if (!input.byteLength) throw new Error("vectorizeEmptyImage");

  let module = wasmBytes ? undefined : compiledModule;
  if (!module) {
    const bytes = wasmBytes ?? await loadModelAssetBytes({ ...asset, onProgress, signal });
    signal?.throwIfAborted();
    module = await WebAssembly.compile(bytes);
    if (!wasmBytes && !signal?.aborted) compiledModule = module;
  }
  signal?.throwIfAborted();
  onProgress?.({ phase: "running" });
  return typeof Worker === "function"
    ? runInWorker(module, input, config, signal)
    : executeRustorizerModule(module, input, config);
}
