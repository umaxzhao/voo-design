/**
 * Shared contract for the unified VOO Local Engine (Plan A).
 *
 * Pure JS (no Node, Electron, or DOM dependencies) so the local daemon,
 * Electron main process, preload bridge, web/desktop frontend clients,
 * macOS packager, and tests all share one canonical schema.
 */

import { HY3D_MODEL_SLOTS } from "./hy3d_swift_contract.js";

export const VOO_LOCAL_ENGINE_SERVICE = "voo-local-engine";
export const VOO_LOCAL_ENGINE_VERSION = "0.1.0";
export const VOO_LOCAL_ENGINE_DEFAULT_HOST = "127.0.0.1";
export const VOO_LOCAL_ENGINE_DEFAULT_PORT = 1234;
export const VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT = `http://${VOO_LOCAL_ENGINE_DEFAULT_HOST}:${VOO_LOCAL_ENGINE_DEFAULT_PORT}`;
export const VOO_DEFAULT_DATA_DIR_DISPLAY = "~/Documents/VOO";
export const VOO_DEFAULT_PROJECTS_DIR_DISPLAY = "~/Documents/VOO/Projects";
export const VOO_DEFAULT_MODELS_DIR_DISPLAY = "~/Documents/VOO/Models";
/** Legacy external developer models directory kept only for backwards-compatible auto-detection. */
export const VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR = "/Volumes/TD/models";

/**
 * Given a VOO projects folder (`.../VOO/Projects`), returns its sibling models
 * folder (`.../VOO/Models`). Preserves Windows `\` vs POSIX `/` separators.
 */
export function deriveSiblingModelsDir(projectsDir) {
  if (typeof projectsDir !== "string" || !projectsDir.trim()) {
    return VOO_DEFAULT_MODELS_DIR_DISPLAY;
  }
  const trimmed = projectsDir.trim().replace(/[\\/]+$/, "");
  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  const base = idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
  if (base.toLowerCase() === "projects" && idx > 0) {
    return `${trimmed.slice(0, idx)}${sep}Models`;
  }
  return `${trimmed}${sep}Models`;
}

/**
 * Given a VOO models folder (`.../VOO/Models`), returns its sibling projects
 * folder (`.../VOO/Projects`). Preserves Windows `\` vs POSIX `/` separators.
 */
export function deriveSiblingProjectsDir(modelsDir) {
  if (typeof modelsDir !== "string" || !modelsDir.trim()) {
    return VOO_DEFAULT_PROJECTS_DIR_DISPLAY;
  }
  const trimmed = modelsDir.trim().replace(/[\\/]+$/, "");
  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  const base = idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
  if (base.toLowerCase() === "models" && idx > 0) {
    return `${trimmed.slice(0, idx)}${sep}Projects`;
  }
  return `${trimmed}${sep}Projects`;
}

export const VOO_HF_HUB_ORIGIN = "https://huggingface.co";
export const VOO_HF_MIRROR_ORIGIN = "https://hf-mirror.com";
export const VOO_HF_ALLOWED_ENDPOINTS = Object.freeze([
  VOO_HF_HUB_ORIGIN,
  VOO_HF_MIRROR_ORIGIN,
]);

export function normalizeHfEndpoint(endpoint) {
  if (typeof endpoint !== "string") return VOO_HF_HUB_ORIGIN;
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  return VOO_HF_ALLOWED_ENDPOINTS.includes(trimmed)
    ? trimmed
    : VOO_HF_HUB_ORIGIN;
}

export function resolveHuggingFaceUrl(urlOrRepo, hfEndpoint = VOO_HF_HUB_ORIGIN) {
  if (typeof urlOrRepo !== "string" || !urlOrRepo.trim()) return "";
  const base = normalizeHfEndpoint(hfEndpoint);
  const raw = urlOrRepo.trim();
  if (/^https?:\/\/huggingface\.co(\/|$)/i.test(raw)) {
    return raw.replace(/^https?:\/\/huggingface\.co/i, base);
  }
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${base}/${raw.replace(/^\/+/, "")}`;
}

export function resolveModelPublicDownloadUrl(
  model,
  hfEndpoint = VOO_HF_HUB_ORIGIN,
) {
  if (!model || typeof model !== "object") return "";
  if (model.sourceUrl) {
    return resolveHuggingFaceUrl(model.sourceUrl, hfEndpoint);
  }
  if (model.repo && Array.isArray(model.files) && model.files.length === 1) {
    return resolveHuggingFaceUrl(
      `${model.repo}/resolve/main/${model.files[0]}`,
      hfEndpoint,
    );
  }
  if (model.repo) {
    return resolveHuggingFaceUrl(model.repo, hfEndpoint);
  }
  if (model.repoUrl) {
    return resolveHuggingFaceUrl(model.repoUrl, hfEndpoint);
  }
  return "";
}

export const VOO_LOCAL_ENGINE_SETTING_KEY = Object.freeze({
  ENDPOINT: "voo.localEngineEndpoint",
  TOKEN: "voo.localEngineToken",
  MODELS_ROOT: "voo.localEngineModelsRoot",
  HF_ENDPOINT: "voo.localEngineHfEndpoint",
  DEFAULT_MODELS_BY_CAPABILITY: "voo.localEngineDefaultModels",
});

/** Free space kept after a model download (indexes, temp files, KV writes). */
export const LOCAL_MODEL_DISK_MARGIN_BYTES = 512 * 1024 * 1024;

/**
 * Whether `requiredBytes` (plus margin) fits in `freeBytes`.
 * Unknown free space is reported as `unknown` but not treated as a failure:
 * the download then relies on the runtime's own error handling.
 */
export function diskSpaceVerdict({
  freeBytes,
  requiredBytes,
  marginBytes = LOCAL_MODEL_DISK_MARGIN_BYTES,
} = {}) {
  const required = Number(requiredBytes) || 0;
  const margin = Number(marginBytes) || 0;
  const neededBytes = required > 0 ? required + margin : 0;
  const free = Number(freeBytes);
  if (!Number.isFinite(free) || free <= 0 || neededBytes <= 0) {
    return {
      status: "unknown",
      ok: true,
      freeBytes: Number.isFinite(free) && free > 0 ? free : null,
      neededBytes,
    };
  }
  if (neededBytes <= free) {
    return { status: "enough", ok: true, freeBytes: free, neededBytes };
  }
  return {
    status: "insufficient",
    ok: false,
    freeBytes: free,
    neededBytes,
    shortfallBytes: neededBytes - free,
  };
}

/** Context the local engine runs llama-server with (`--ctx-size`). */
export const LOCAL_LLM_CONTEXT_SIZE = 32768;

/**
 * Effective bytes per KV element for q8_0 caches. q8_0 stores 32 values in
 * 34 bytes (1.0625), but the measured Qwen3-4B idle RSS matches 1 byte per
 * element; the scale overhead is absorbed by the runtime constant below.
 */
export const LOCAL_LLM_KV_BYTES_PER_ELEMENT = 1;

/**
 * Compute buffers and allocator slack, measured around one short generation.
 * Calibration (2026-12-11, llama-server, 32k context, q8_0 K/V):
 * Qwen3-4B = 2.497 GB weights + 2.416 GB KV + 0.150 GB = 5.063 GB predicted,
 * 5.06 GB peak RSS measured. Qwen 4 35B A3B (41 layers, 2 KV heads, 256/256)
 * predicts 1.376 GB of KV at the same context.
 */
export const LOCAL_LLM_RUNTIME_OVERHEAD_BYTES = 150_000_000;

/** KV-cache bytes from GGUF shape metadata (layers, KV heads, head dims, context). */
export function estimateKvCacheBytes({
  layers,
  kvHeads,
  keyLength,
  valueLength = keyLength,
  contextLength = LOCAL_LLM_CONTEXT_SIZE,
  bytesPerElement = LOCAL_LLM_KV_BYTES_PER_ELEMENT,
} = {}) {
  const count = Number(layers) || 0;
  const heads = Number(kvHeads) || 0;
  const key = Number(keyLength) || 0;
  const value = Number(valueLength) || key;
  const context = Number(contextLength) || 0;
  const elementBytes = Number(bytesPerElement) || 0;
  if (!count || !heads || !context || (!key && !value)) return 0;
  return Math.round(count * heads * (key + value) * context * elementBytes);
}

/**
 * Estimated resident memory for a local LLM: mapped weights, the KV cache
 * derived from GGUF metadata, and a small measured runtime constant. Shared by
 * the engine (selection) and the picker (fit labels).
 */
export function estimateLocalLlmMemoryBytes(
  sizeBytes,
  { kvCacheBytes = 0, runtimeOverheadBytes = LOCAL_LLM_RUNTIME_OVERHEAD_BYTES } = {},
) {
  const bytes = Number(sizeBytes) || 0;
  if (!bytes) return 0;
  return Math.round(bytes + (Number(kvCacheBytes) || 0) + (Number(runtimeOverheadBytes) || 0));
}

export function readLocalDefaultModels(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(VOO_LOCAL_ENGINE_SETTING_KEY.DEFAULT_MODELS_BY_CAPABILITY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalDefaultModel(
  capability,
  modelId,
  storage = globalThis.localStorage,
) {
  if (!capability || !modelId) return readLocalDefaultModels(storage);
  const current = readLocalDefaultModels(storage);
  const next = { ...current, [String(capability)]: String(modelId) };
  try {
    storage?.setItem?.(
      VOO_LOCAL_ENGINE_SETTING_KEY.DEFAULT_MODELS_BY_CAPABILITY,
      JSON.stringify(next),
    );
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function resolveDefaultModelForCapability(capability, models = [], storedMap = {}) {
  const capModels = (Array.isArray(models) ? models : []).filter(
    (m) => m && m.capability === capability,
  );
  if (!capModels.length) return null;
  const preferredId = storedMap?.[capability];
  if (preferredId && capModels.some((m) => m.id === preferredId)) {
    return preferredId;
  }
  const installed = capModels.filter((m) => m.installed);
  if (capability === "llm" && installed.length) {
    // Smallest runnable LLM first: a 31 GB model on a 24 GB machine is not a
    // default, it is a startup timeout. Users can still pin a bigger model.
    const sizeOf = (m) => Number(m.sizeBytes ?? m.expectedBytes ?? Infinity);
    return [...installed].sort((a, b) => sizeOf(a) - sizeOf(b))[0].id;
  }
  return installed[0]?.id ?? capModels[0].id;
}

export const VOO_LOCAL_ENGINE_IPC_CHANNEL = Object.freeze({
  STATUS: "voo:local-engine-status",
  ENSURE_RUNNING: "voo:local-engine-ensure-running",
  START: "voo:local-engine-start",
  STOP: "voo:local-engine-stop",
  SET_STORAGE_DIR: "voo:local-engine-set-storage-dir",
  CHOOSE_STORAGE_DIR: "voo:local-engine-choose-storage-dir",
  REQUEST: "voo:local-engine-request",
});

export const VOO_LOCAL_CAPABILITY_ID = Object.freeze({
  LLM: "llm",
  MATTING: "matting",
  REPAIR: "repair",
  VECTORIZE: "vectorize",
  UPSCALE: "upscale",
  IMAGE: "image",
  VIDEO: "video",
  THREE_D: "3d",
});

export const VOO_LOCAL_ENGINE_CAPABILITY_ORDER = Object.freeze([
  VOO_LOCAL_CAPABILITY_ID.LLM,
  VOO_LOCAL_CAPABILITY_ID.IMAGE,
  VOO_LOCAL_CAPABILITY_ID.VIDEO,
  VOO_LOCAL_CAPABILITY_ID.THREE_D,
  VOO_LOCAL_CAPABILITY_ID.MATTING,
  VOO_LOCAL_CAPABILITY_ID.REPAIR,
  VOO_LOCAL_CAPABILITY_ID.VECTORIZE,
  VOO_LOCAL_CAPABILITY_ID.UPSCALE,
]);

/**
 * Lightweight model/WASM assets served from `/assets/:filename`.
 * Bundled into the single ~250-350 MB macOS VOO Local Engine installer
 * (with `ben3-fp16` kept in the managed downloadable tier so the core
 * installer stays compact while still supporting one-click upgrade).
 */
export const VOO_LIGHTWEIGHT_ASSETS = Object.freeze([
  Object.freeze({
    id: "realesr-general-x4v3",
    name: "Real-ESRGAN General x4v3",
    capability: VOO_LOCAL_CAPABILITY_ID.UPSCALE,
    capabilities: Object.freeze(["upscale"]),
    tier: "bundled",
    filename: "realesr-general-x4v3.onnx",
    expectedBytes: 4_866_428,
    sha256: "a946f7a9397021b9b6b7e71df3d2821b04cc09ff244423b7ca79cb191ce4a00e",
    sourceUrl:
      "https://huggingface.co/skillsafe-ai/realesr-general-x4v3/resolve/042a40bc4c918349ad3e2e607a68ae509a4c27b5/model.onnx",
    license: "BSD-3-Clause",
    vendorGroup: "client-models",
    recommended: true,
  }),
  Object.freeze({
    id: "realesr-animevideov3",
    name: "Real-ESRGAN AnimeVideo v3",
    capability: VOO_LOCAL_CAPABILITY_ID.UPSCALE,
    capabilities: Object.freeze(["upscale"]),
    tier: "bundled",
    filename: "realesr-animevideov3.onnx",
    expectedBytes: 2_492_908,
    sha256: "78baa685a1a92cac6e14ab2af2a8ad0ef56fa48629563b1414e3a7acc54d86e2",
    sourceUrl:
      "https://huggingface.co/skillsafe-ai/realesr-animevideov3/resolve/185e9142d439d17e3fb99395600fb7d08af09de5/model.onnx",
    license: "BSD-3-Clause",
    vendorGroup: "client-models",
    recommended: false,
  }),
  Object.freeze({
    id: "u2netp",
    name: "U2-NetP Fast Cutout",
    capability: VOO_LOCAL_CAPABILITY_ID.MATTING,
    capabilities: Object.freeze(["matting"]),
    tier: "bundled",
    filename: "u2netp.onnx",
    expectedBytes: 4_574_861,
    sha256: "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8",
    sourceUrl: "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx",
    license: "Apache-2.0",
    vendorGroup: "desktop-models",
    recommended: true,
  }),
  Object.freeze({
    id: "rmbg-1.4-fp16",
    name: "RMBG-1.4 FP16 Cutout",
    capability: VOO_LOCAL_CAPABILITY_ID.MATTING,
    capabilities: Object.freeze(["matting"]),
    tier: "bundled",
    filename: "rmbg-1.4-fp16.onnx",
    expectedBytes: 88_217_533,
    sha256: null,
    sourceUrl: "https://voo.run/editor/models/rmbg-1.4-fp16.onnx",
    license: "bria-rmbg-1.4",
    vendorGroup: "desktop-models",
    recommended: true,
  }),
  Object.freeze({
    id: "lama-512-int8",
    name: "LaMa 512 INT8 Repair",
    capability: VOO_LOCAL_CAPABILITY_ID.REPAIR,
    capabilities: Object.freeze(["repair"]),
    tier: "bundled",
    filename: "lama_512_int8.onnx",
    expectedBytes: 62_074_990,
    sha256: "cab19978adc306622fe37ef60d4a52103b99c98141d499c2a2366a7ed1255dbe",
    sourceUrl:
      "https://huggingface.co/g-ronimo/lama/resolve/386a67cedf9b8bb4fe76798c10c8d77abc0a5cc8/lama_512_int8.onnx",
    license: "Apache-2.0",
    vendorGroup: "desktop-models",
    recommended: true,
  }),
  Object.freeze({
    id: "lama-512-fp16",
    name: "LaMa 512 FP16 Repair (WebGPU)",
    capability: VOO_LOCAL_CAPABILITY_ID.REPAIR,
    capabilities: Object.freeze(["repair"]),
    tier: "bundled",
    filename: "lama_512_fp16.onnx",
    expectedBytes: 106_559_381,
    sha256: "1fa042eaf30a6660b9190f0a1512d27bdceff90fab172af295303cdf2905e516",
    sourceUrl:
      "https://huggingface.co/g-ronimo/lama/resolve/386a67cedf9b8bb4fe76798c10c8d77abc0a5cc8/lama_512_fp16.onnx",
    license: "Apache-2.0",
    vendorGroup: "desktop-models",
    recommended: false,
  }),
  Object.freeze({
    id: "rustorizer",
    name: "Rustorizer Vectorizer (WASM)",
    capability: VOO_LOCAL_CAPABILITY_ID.VECTORIZE,
    capabilities: Object.freeze(["vectorize"]),
    tier: "bundled",
    filename: "rustorizer.wasm",
    expectedBytes: 1_463_712,
    sha256: "3fb686ea6051eb460a415d0cd7c64c7dfea7fdb88053c47d5ab1e40f4066406e",
    sourceUrl:
      "https://raw.githubusercontent.com/dqev/rustorizer/7b5fccb8aa10f6f66033767ccc6227afa68ea6f7/web/studio/rustorizer.wasm",
    license: "MIT",
    vendorGroup: "desktop-models",
    recommended: true,
  }),
]);

/**
 * Heavy or optional models managed by VOO Local Engine with resumable
 * downloads, SHA-256 verification, and custom external disk storage.
 */
export const VOO_MANAGED_HEAVY_MODELS = Object.freeze([
  ...HY3D_MODEL_SLOTS.map((slot) =>
    Object.freeze({
      id: slot.id,
      name:
        slot.id === "shape-small"
          ? "Hunyuan3D Shape Small"
          : slot.id === "shape-large"
            ? "Hunyuan3D Shape Large Turbo"
            : slot.id === "paint-small"
              ? "Hunyuan3D Paint Small RGB"
              : "Hunyuan3D Paint Large PBR",
      capability: VOO_LOCAL_CAPABILITY_ID.THREE_D,
      capabilities: Object.freeze(["3d", "model3d-generation"]),
      tier: "managed",
      runtime: "hy3d",
      subdir: `hunyuan3d-mlx/${slot.subdir}`,
      hy3dSlotId: slot.id,
      hy3dKind: slot.kind,
      repo: slot.repo,
      files: slot.files ?? null,
      expectedBytes:
        slot.id === "shape-small"
          ? 3_819_958_234
          : slot.id === "shape-large"
            ? 5_400_000_000
            : slot.id === "paint-small"
              ? 12_000_000_000
              : 18_000_000_000,
      sha256: null,
      peakMemoryGb: slot.peakMemoryGb,
      highMemory: Boolean(slot.highMemory),
      recommended: Boolean(slot.recommended),
      license: "Tencent Hunyuan3D Community License",
    }),
  ),
  Object.freeze({
    id: "ben3-fp16",
    name: "BEN3 FP16 High-Precision Cutout",
    capability: VOO_LOCAL_CAPABILITY_ID.MATTING,
    capabilities: Object.freeze(["matting"]),
    tier: "managed",
    runtime: "onnx-asset",
    filename: "ben3-fp16.onnx",
    subdir: "assets",
    expectedBytes: 216_904_922,
    sha256: "11fe05150ad79bc12ff1b700e0d3e1d01994018723726c4533b4cf158b151005",
    sourceUrl:
      "https://huggingface.co/geek-at/BEN3-ONNX/resolve/497d28ec0c6a0c0c154a687a56550392c040fc79/onnx/model_fp16.onnx",
    peakMemoryGb: 2.0,
    highMemory: false,
    recommended: false,
    license: "MIT / DINOv3",
    vendorGroup: "desktop-models",
  }),
  Object.freeze({
    id: "flux2-klein-4b-q4",
    aliases: Object.freeze(["flux2-klein", "flux-2-klein"]),
    name: "FLUX.2 Klein 4B (Q4 · Fast)",
    capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
    capabilities: Object.freeze(["image-generation", "image-edit"]),
    tier: "managed",
    runtime: "sd-server",
    subdir: "sd-server/flux2-klein-4b-q4",
    filename: "flux-2-klein-4b-Q4_K_M.gguf",
    repo: "unsloth/FLUX.2-klein-4B-GGUF",
    sourceUrl:
      "https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF/resolve/main/flux-2-klein-4b-Q4_K_M.gguf",
    companionFiles: Object.freeze([
      Object.freeze({
        filename: "flux2-vae.safetensors",
        sourceUrl:
          "https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/resolve/main/vae/diffusion_pytorch_model.safetensors",
      }),
      Object.freeze({
        filename: "Qwen3-4B-Q4_K_M.gguf",
        sourceUrl:
          "https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
      }),
    ]),
    expectedBytes: 5_270_000_000,
    sha256: null,
    peakMemoryGb: 8.0,
    highMemory: false,
    recommended: true,
    license: "Apache-2.0",
  }),
  Object.freeze({
    id: "flux1-schnell-q4",
    aliases: Object.freeze(["flux-schnell"]),
    name: "FLUX.1 [schnell] (Q4 · 4-Step)",
    capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
    capabilities: Object.freeze(["image-generation"]),
    tier: "managed",
    runtime: "sd-server",
    subdir: "sd-server/flux1-schnell-q4",
    filename: "flux1-schnell-Q4_K_S.gguf",
    repo: "city96/FLUX.1-schnell-gguf",
    sourceUrl:
      "https://huggingface.co/city96/FLUX.1-schnell-gguf/resolve/main/flux1-schnell-Q4_K_S.gguf",
    expectedBytes: 6_790_000_000,
    sha256: null,
    peakMemoryGb: 10.0,
    highMemory: false,
    recommended: false,
    license: "Apache-2.0",
  }),
  Object.freeze({
    id: "flux1-dev-q4",
    aliases: Object.freeze(["flux-dev"]),
    name: "FLUX.1 [dev] (Q4 · High Quality)",
    capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
    capabilities: Object.freeze(["image-generation", "image-edit"]),
    tier: "managed",
    runtime: "sd-server",
    subdir: "sd-server/flux1-dev-q4",
    filename: "flux1-dev-Q4_K_S.gguf",
    repo: "city96/FLUX.1-dev-gguf",
    sourceUrl:
      "https://huggingface.co/city96/FLUX.1-dev-gguf/resolve/main/flux1-dev-Q4_K_S.gguf",
    expectedBytes: 6_810_000_000,
    sha256: null,
    peakMemoryGb: 12.0,
    highMemory: true,
    recommended: false,
    license: "FLUX.1-dev Non-Commercial",
  }),
  Object.freeze({
    id: "qwen4-35b-a3b-iq4xs",
    aliases: Object.freeze(["qwen4-35b-a3b", "qwen-4-35b-a3b"]),
    name: "Qwen 4 35B A3B (IQ4_XS · Text/Image/Video)",
    capability: VOO_LOCAL_CAPABILITY_ID.LLM,
    capabilities: Object.freeze(["llm", "chat", "agent", "vision", "video-understanding"]),
    tier: "managed",
    runtime: "llama-server",
    subdir: "llama-server/qwen4-35b-a3b-iq4xs",
    filename: "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",
    repo: "unsloth/Qwen4-35B-A3B-GGUF",
    repoUrl: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF",
    sourceUrl:
      "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",
    companionFiles: Object.freeze([
      Object.freeze({
        filename: "Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf",
        sourceUrl:
          "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf",
      }),
      Object.freeze({
        filename: "mmproj-F16.gguf",
        sourceUrl:
          "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/mmproj-F16.gguf",
      }),
    ]),
    expectedBytes: 32_935_794_000,
    sha256: null,
    peakMemoryGb: 24.0,
    highMemory: true,
    recommended: true,
    license: "Apache-2.0",
  }),
  Object.freeze({
    id: "qwen4-35b-a3b-q4km",
    aliases: Object.freeze(["qwen4-35b-a3b-q4"]),
    name: "Qwen 4 35B A3B (Q4_K_M · High Quality)",
    capability: VOO_LOCAL_CAPABILITY_ID.LLM,
    capabilities: Object.freeze(["llm", "chat", "agent", "vision", "video-understanding"]),
    tier: "managed",
    runtime: "llama-server",
    subdir: "llama-server/qwen4-35b-a3b-q4km",
    filename: "Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf",
    repo: "unsloth/Qwen4-35B-A3B-GGUF",
    repoUrl: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF",
    sourceUrl:
      "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q4_K_M/Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf",
    companionFiles: Object.freeze([
      Object.freeze({
        filename: "Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf",
        sourceUrl:
          "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q4_K_M/Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf",
      }),
      Object.freeze({
        filename: "mmproj-F16.gguf",
        sourceUrl:
          "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/mmproj-F16.gguf",
      }),
    ]),
    expectedBytes: 36_083_870_000,
    sha256: null,
    peakMemoryGb: 28.0,
    highMemory: true,
    recommended: false,
    license: "Apache-2.0",
  }),
  Object.freeze({
    id: "qwen-image-2.1-q4",
    aliases: Object.freeze(["sd-server-qwen-image"]),
    name: "Qwen Image 2.1 (Q4 · sd-server)",
    capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
    capabilities: Object.freeze(["image-generation", "image-edit"]),
    tier: "managed",
    runtime: "sd-server",
    subdir: "sd-server/qwen-image-2.1-q4",
    filename: "qwen_image_2.1-Q4_K.gguf",
    repo: "leejet/Qwen-Image-2.1-GGUF",
    repoUrl: "https://huggingface.co/leejet/Qwen-Image-2.1-GGUF",
    sourceUrl:
      "https://huggingface.co/leejet/Qwen-Image-2.1-GGUF/resolve/main/qwen_image_2.1-Q4_K.gguf",
    companionFiles: Object.freeze([
      Object.freeze({
        filename: "qwen_image_2.1_vae_bf16.safetensors",
        sourceUrl:
          "https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/vae/qwen_image_2.1_vae_bf16.safetensors",
      }),
      Object.freeze({
        filename: "Qwen3VL-8B-Instruct-Q4_K_M.gguf",
        sourceUrl:
          "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/Qwen3VL-8B-Instruct-Q4_K_M.gguf",
      }),
      Object.freeze({
        filename: "mmproj-Qwen3VL-8B-Instruct-F16.gguf",
        sourceUrl:
          "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/mmproj-Qwen3VL-8B-Instruct-F16.gguf",
      }),
    ]),
    expectedBytes: 17_200_000_000,
    sha256: null,
    peakMemoryGb: 18.0,
    highMemory: true,
    recommended: true,
    license: "Qwen Research License",
    configurableSource: false,
  }),
  Object.freeze({
    id: "ltx-video-2b",
    aliases: Object.freeze(["ltx-video"]),
    name: "LTX-Video 2.1 (Fast · GGUF)",
    capability: VOO_LOCAL_CAPABILITY_ID.VIDEO,
    capabilities: Object.freeze(["video-generation"]),
    tier: "managed",
    runtime: "video-server",
    subdir: "video/ltx-video-2b",
    filename: "ltx-video-2b-v0.9-Q4_0.gguf",
    repo: "city96/LTX-Video-gguf",
    repoUrl: "https://huggingface.co/city96/LTX-Video-gguf",
    sourceUrl:
      "https://huggingface.co/city96/LTX-Video-gguf/resolve/main/ltx-video-2b-v0.9-Q4_0.gguf",
    expectedBytes: 4_800_000_000,
    sha256: null,
    peakMemoryGb: 8.0,
    highMemory: false,
    recommended: true,
    license: "OpenRAIL-M",
  }),
  Object.freeze({
    id: "wan22-ti2v-5b-q2",
    aliases: Object.freeze(["wan-ti2v-5b"]),
    name: "Wan 2.2 TI2V (5B Q2 · GGUF)",
    capability: VOO_LOCAL_CAPABILITY_ID.VIDEO,
    capabilities: Object.freeze(["video-generation"]),
    tier: "managed",
    runtime: "video-server",
    subdir: "video/wan22-ti2v-5b-q2",
    filename: "Wan2.2-TI2V-5B-Q2_K.gguf",
    repo: "QuantStack/Wan2.2-TI2V-5B-GGUF",
    repoUrl: "https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF",
    sourceUrl:
      "https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF/resolve/main/Wan2.2-TI2V-5B-Q2_K.gguf",
    companionFiles: Object.freeze([
      Object.freeze({
        filename: "wan2.2_vae.safetensors",
        sourceUrl:
          "https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors",
      }),
      Object.freeze({
        filename: "umt5-xxl-encoder-Q3_K_S.gguf",
        sourceUrl:
          "https://huggingface.co/city96/umt5-xxl-encoder-gguf/resolve/main/umt5-xxl-encoder-Q3_K_S.gguf",
      }),
    ]),
    expectedBytes: 6_121_752_896,
    sha256: null,
    peakMemoryGb: 12.0,
    highMemory: false,
    recommended: true,
    license: "Apache-2.0",
  }),
  Object.freeze({
    id: "minimax-h3-pruned-q4",
    aliases: Object.freeze(["minimax-h3", "h3-ncnn", "h3-ncnn-vulkan"]),
    name: "MiniMax H3 (ncnn Vulkan · Video + Audio)",
    capability: VOO_LOCAL_CAPABILITY_ID.VIDEO,
    capabilities: Object.freeze(["video-generation", "audio-generation"]),
    tier: "managed",
    runtime: "h3-ncnn-vulkan",
    subdir: "video/minimax-h3",
    repo: "nihui-szyl/h3-ncnn",
    repoUrl: "https://huggingface.co/nihui-szyl/h3-ncnn",
    files: Object.freeze([
      "h3/LICENSE",
      "h3/NOTICE",
      "h3/processor/added_tokens.txt",
      "h3/processor/merges.txt",
      "h3/processor/vocab.txt",
      "h3/text_encoder/embedding.bin",
      "h3/text_encoder/text_encoder.ncnn.bin",
      "h3/text_encoder/text_encoder.ncnn.param",
      "h3/vae/decoder.ncnn.bin",
      "h3/vae/decoder.ncnn.param",
      "h3/vae/encoder_spatial.ncnn.bin",
      "h3/vae/encoder_spatial.ncnn.param",
      "h3/audio_vae/decoder.ncnn.bin",
      "h3/audio_vae/decoder.ncnn.param",
      "h3/vision/vision_encoder.ncnn.bin",
      "h3/vision/vision_encoder.ncnn.param",
      "h3/vision/vision_pos_embed.f32",
      "h3/transformer/fl2va/transformer-core.ncnn.bin",
      "h3/transformer/fl2va/transformer-core.ncnn.param",
      "h3/transformer/fl2va/fixed-build/modulations.ncnn.bin",
      "h3/transformer/fl2va/fixed-build/modulations.ncnn.param",
      "h3/transformer/fl2va/fixed-modulations-bf16-steps50-none.bin",
      "h3/transformer/fl2va/fixed-modulations-bf16-steps50-video.bin",
    ]),
    sourceUrl: null,
    expectedBytes: 131_330_000_000,
    sha256: null,
    peakMemoryGb: 16.0,
    highMemory: true,
    recommended: false,
    license: "MiniMax-H3 Community License",
  }),
  Object.freeze({
    id: "unlimited-svg",
    name: "Unlimited-SVG (Q8 · Local Vector LLM)",
    capability: VOO_LOCAL_CAPABILITY_ID.VECTORIZE,
    capabilities: Object.freeze(["vectorize"]),
    tier: "managed",
    runtime: "unlimited-svg",
    subdir: "unlimited-svg",
    repo: "markldn/Unlimited-SVG-GGUF",
    repoUrl: "https://huggingface.co/baidu/Unlimited-SVG",
    files: Object.freeze([
      "Unlimited-SVG-Q8_0.gguf",
      "mmproj-Unlimited-SVG-F16.gguf",
    ]),
    sourceUrl: null,
    expectedBytes: 3_950_000_000,
    sha256: null,
    peakMemoryGb: 8.0,
    highMemory: false,
    recommended: false,
    license: "MIT",
    configurableSource: false,
  }),
]);

/**
 * Qwen3-4B companion shipped beside FLUX.2 Klein. It is also the compact chat
 * LLM the engine falls back to when larger weights do not fit in memory, so
 * the picker and the daemon share its id, path and size.
 */
export const VOO_COMPANION_LLM = Object.freeze({
  id: "qwen3-4b-q4",
  label: "Qwen3 4B (Compact)",
  subdir: "sd-server/flux2-klein-4b-q4",
  filename: "Qwen3-4B-Q4_K_M.gguf",
  sizeBytes: 2_497_281_312,
});

export const VOO_ALL_CATALOG_MODELS = Object.freeze([
  ...VOO_LIGHTWEIGHT_ASSETS,
  ...VOO_MANAGED_HEAVY_MODELS,
]);

/**
 * Managed native inference runtimes automatically provisioned by VOO Local Engine
 * into isolated `<modelsRoot>/bin/<subDir>/` directories so Windows DLLs
 * (e.g. ggml-base.dll, ggml-vulkan.dll) never conflict across engines.
 */
export const VOO_LOCAL_RUNTIMES = Object.freeze([
  Object.freeze({
    id: "llama-server",
    name: "llama-server (Vulkan / Metal LLM & SVG)",
    subDir: "llama",
    binaryName: "llama-server",
    version: "b13007",
    capabilities: Object.freeze([
      VOO_LOCAL_CAPABILITY_ID.LLM,
      VOO_LOCAL_CAPABILITY_ID.VECTORIZE,
    ]),
    archives: Object.freeze({
      "win32-x64": Object.freeze({
        filename: "llama-b13007-bin-win-vulkan-x64.zip",
        format: "zip",
        url: "https://github.com/ggml-org/llama.cpp/releases/download/b13007/llama-b13007-bin-win-vulkan-x64.zip",
        expectedBytes: 38_600_000,
      }),
      "darwin-arm64": Object.freeze({
        filename: "llama-b13007-bin-macos-arm64.tar.gz",
        format: "tar.gz",
        url: "https://github.com/ggml-org/llama.cpp/releases/download/b13007/llama-b13007-bin-macos-arm64.tar.gz",
        expectedBytes: 28_000_000,
      }),
      "linux-x64": Object.freeze({
        filename: "llama-b13007-bin-ubuntu-vulkan-x64.tar.gz",
        format: "tar.gz",
        url: "https://github.com/ggml-org/llama.cpp/releases/download/b13007/llama-b13007-bin-ubuntu-vulkan-x64.tar.gz",
        expectedBytes: 38_000_000,
      }),
    }),
  }),
  Object.freeze({
    id: "sd-server",
    name: "sd-server (Vulkan / Metal Image Generation)",
    subDir: "sd",
    binaryName: "sd-server",
    version: "master-1198-c7e2aaa",
    capabilities: Object.freeze([VOO_LOCAL_CAPABILITY_ID.IMAGE]),
    archives: Object.freeze({
      "win32-x64": Object.freeze({
        filename: "sd-master-c7e2aaa-bin-win-vulkan-x64.zip",
        format: "zip",
        url: "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1198-c7e2aaa/sd-master-c7e2aaa-bin-win-vulkan-x64.zip",
        expectedBytes: 32_500_000,
      }),
      "darwin-arm64": Object.freeze({
        filename: "sd-master-c7e2aaa-bin-Darwin-macOS-26.7.2-arm64.zip",
        format: "zip",
        url: "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1198-c7e2aaa/sd-master-c7e2aaa-bin-Darwin-macOS-26.7.2-arm64.zip",
        expectedBytes: 47_900_000,
      }),
      "linux-x64": Object.freeze({
        filename: "sd-master-c7e2aaa-bin-Linux-Ubuntu-26.04-x86_64-vulkan.zip",
        format: "zip",
        url: "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1198-c7e2aaa/sd-master-c7e2aaa-bin-Linux-Ubuntu-26.04-x86_64-vulkan.zip",
        expectedBytes: 50_800_000,
      }),
    }),
  }),
  Object.freeze({
    id: "h3-ncnn-vulkan",
    name: "h3-ncnn-vulkan (Vulkan MiniMax-H3 Video + Audio)",
    subDir: "h3",
    binaryName: "h3-ncnn-vulkan",
    version: "20261205",
    capabilities: Object.freeze([VOO_LOCAL_CAPABILITY_ID.VIDEO]),
    archives: Object.freeze({
      "win32-x64": Object.freeze({
        filename: "h3-ncnn-vulkan-20261205-windows.zip",
        format: "zip",
        url: "https://github.com/nihui/h3-ncnn-vulkan/releases/download/20261205/h3-ncnn-vulkan-20261205-windows.zip",
        expectedBytes: 13_361_758,
      }),
      "darwin-arm64": Object.freeze({
        filename: "h3-ncnn-vulkan-20261205-macos.zip",
        format: "zip",
        url: "https://github.com/nihui/h3-ncnn-vulkan/releases/download/20261205/h3-ncnn-vulkan-20261205-macos.zip",
        expectedBytes: 20_066_902,
      }),
      "darwin-x64": Object.freeze({
        filename: "h3-ncnn-vulkan-20261205-macos.zip",
        format: "zip",
        url: "https://github.com/nihui/h3-ncnn-vulkan/releases/download/20261205/h3-ncnn-vulkan-20261205-macos.zip",
        expectedBytes: 20_066_902,
      }),
      "linux-x64": Object.freeze({
        filename: "h3-ncnn-vulkan-20261205-linux.zip",
        format: "zip",
        url: "https://github.com/nihui/h3-ncnn-vulkan/releases/download/20261205/h3-ncnn-vulkan-20261205-linux.zip",
        expectedBytes: 13_289_920,
      }),
    }),
  }),
]);

export function getLocalRuntimeById(runtimeId) {
  return VOO_LOCAL_RUNTIMES.find((r) => r.id === runtimeId) ?? null;
}

export function resolveRuntimeArchiveForPlatform(
  runtimeId,
  platform = "win32",
  arch = "x64",
  runtimeBaseUrl = "",
) {
  const runtime = getLocalRuntimeById(runtimeId);
  if (!runtime) return null;
  const key = `${platform}-${arch}`;
  const archive = runtime.archives[key] ?? null;
  if (!archive) return null;
  const base =
    typeof runtimeBaseUrl === "string" && /^https?:\/\//i.test(runtimeBaseUrl.trim())
      ? runtimeBaseUrl.trim().replace(/\/+$/, "")
      : "";
  return {
    ...archive,
    runtimeId: runtime.id,
    subDir: runtime.subDir,
    binaryName: runtime.binaryName,
    url: base ? `${base}/${archive.filename}` : archive.url,
  };
}

export const VOO_HARDWARE_TIER = Object.freeze({
  LOW: "low",
  STANDARD: "standard",
  PRO: "pro",
});

const BASIC_MODEL_IDS = Object.freeze([
  "u2netp",
  "lama-512-int8",
  "realesr-general-x4v3",
]);

/**
 * Classifies a host machine into `low` / `standard` / `pro` tiers for local AI
 * model recommendations. Low-spec machines are steered toward cloud APIs and
 * lightweight basic tools only; mid-tier machines get fast image/vector models;
 * high-VRAM / 32GB+ Apple Silicon machines get the full multimodal local suite.
 */
export function classifyHardwareForLocalModels({
  totalMemoryGb = 0,
  gpuVramGb = 0,
  gpuName = null,
  platform = "",
  arch = "",
} = {}) {
  const ram = Number.isFinite(Number(totalMemoryGb)) ? Math.max(0, Number(totalMemoryGb)) : 0;
  const vram = Number.isFinite(Number(gpuVramGb)) ? Math.max(0, Number(gpuVramGb)) : 0;
  const isAppleSilicon = platform === "darwin" && arch === "arm64";

  let tier = VOO_HARDWARE_TIER.LOW;
  if (vram >= 16 || (isAppleSilicon && ram >= 32)) {
    tier = VOO_HARDWARE_TIER.PRO;
  } else if (vram >= 8 || ram >= 16) {
    tier = VOO_HARDWARE_TIER.STANDARD;
  }

  let recommendedModelIds;
  if (tier === VOO_HARDWARE_TIER.PRO) {
    recommendedModelIds = [
      ...BASIC_MODEL_IDS,
      "ben3-fp16",
      "qwen-image-2.1-q4",
      "flux2-klein-4b-q4",
      "unlimited-svg",
      "qwen4-35b-a3b-iq4xs",
      ...(isAppleSilicon ? ["shape-small"] : []),
    ];
  } else if (tier === VOO_HARDWARE_TIER.STANDARD) {
    recommendedModelIds = [
      ...BASIC_MODEL_IDS,
      "flux2-klein-4b-q4",
      "unlimited-svg",
    ];
  } else {
    recommendedModelIds = [...BASIC_MODEL_IDS];
  }

  return {
    tier,
    totalMemoryGb: ram,
    gpuVramGb: vram,
    gpuName: gpuName || null,
    isAppleSilicon,
    preferCloud: tier === VOO_HARDWARE_TIER.LOW,
    basicOnly: tier === VOO_HARDWARE_TIER.LOW,
    recommendedModelIds,
  };
}

export function isModelRecommendedForHardware(model, hardwareProfile) {
  if (!model || !hardwareProfile || !Array.isArray(hardwareProfile.recommendedModelIds)) {
    return Boolean(model?.recommended);
  }
  return hardwareProfile.recommendedModelIds.includes(model.id);
}

/**
 * Browser-safe fallback hardware estimate used when VOO Local Engine is not yet
 * connected. Conservative by design (unknown / <= 8GB RAM -> `low`).
 */
export function detectBrowserHardwareEstimate() {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const deviceMemory = Number(nav?.deviceMemory || 0);
  const ua = String(nav?.userAgent || "");
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  // Chrome caps navigator.deviceMemory at 8 GB even on larger machines.
  // Without Local Engine telemetry, treat unknown/<=8GB conservatively as `low`
  // so low-spec users are never pushed into downloading multi-GB local weights.
  return classifyHardwareForLocalModels({
    totalMemoryGb: deviceMemory > 0 ? deviceMemory : 0,
    gpuVramGb: 0,
    platform: isMac ? "darwin" : "",
    arch: "",
  });
}

function cleanGpuRendererName(raw) {
  if (!raw || typeof raw !== "string") return "";
  const angleMatch = raw.match(/ANGLE\s*\([^,]+,\s*([^,)]+)/i);
  const cleaned = (angleMatch ? angleMatch[1] : raw)
    .replace(/\bDirect3D\d*\b.*$/i, "")
    .replace(/\bOpenGL\b.*$/i, "")
    .replace(/\bMetal\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned;
}

/**
 * Async browser hardware probe using WebGPU adapter info + WebGL renderer
 * fallback when VOO Local Engine is not running.
 */
export async function probeBrowserHardware() {
  // Prefer native desktop bridge (Tauri / Electron) for exact host RAM & GPU.
  try {
    const desktopInfo =
      typeof window !== "undefined" &&
      typeof window.vooDesktop?.getHardwareInfo === "function"
        ? await window.vooDesktop.getHardwareInfo()
        : null;
    if (desktopInfo && (desktopInfo.totalMemoryGb > 0 || desktopInfo.gpuName)) {
      return classifyHardwareForLocalModels({
        totalMemoryGb: Number(desktopInfo.totalMemoryGb || 0),
        gpuVramGb: Number(desktopInfo.gpuVramGb || 0),
        gpuName: desktopInfo.gpuName || null,
        platform: desktopInfo.platform || "",
        arch: desktopInfo.arch || "",
      });
    }
  } catch {
    // fall through to WebGPU / WebGL probe
  }

  const nav = typeof navigator !== "undefined" ? navigator : null;
  const deviceMemory = Number(nav?.deviceMemory || 0);
  const ua = String(nav?.userAgent || "");
  const isMac = /Macintosh|Mac OS X/i.test(ua);

  let gpuName = "";
  let gpuVramGb = 0;

  try {
    if (nav?.gpu?.requestAdapter) {
      const adapter = await nav.gpu.requestAdapter({ powerPreference: "high-performance" });
      const info = adapter?.info;
      const candidate = info?.description || info?.device || info?.architecture || "";
      if (candidate) gpuName = cleanGpuRendererName(candidate);
      const maxBuf = Number(adapter?.limits?.maxBufferSize || 0);
      if (maxBuf >= 4 * 1024 ** 3) {
        gpuVramGb = Math.max(gpuVramGb, Math.round(maxBuf / 1024 ** 3));
      }
    }
  } catch {
    // WebGPU unavailable or blocked
  }

  if (!gpuName && typeof document !== "undefined") {
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (gl) {
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const renderer = ext
          ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER);
        if (typeof renderer === "string") {
          gpuName = cleanGpuRendererName(renderer);
        }
      }
    } catch {
      // WebGL unavailable
    }
  }

  const isAppleGpu = /Apple\s+(M\d|GPU)/i.test(gpuName);
  return classifyHardwareForLocalModels({
    totalMemoryGb: deviceMemory > 0 ? deviceMemory : 0,
    gpuVramGb,
    gpuName: gpuName || null,
    platform: isMac || isAppleGpu ? "darwin" : "",
    arch: isAppleGpu ? "arm64" : "",
  });
}

export const VOO_ALLOWED_ASSET_FILENAMES = Object.freeze(
  new Set([
    ...VOO_LIGHTWEIGHT_ASSETS.map((m) => m.filename),
    "ben3-fp16.onnx",
    "realesrgan-compact-2x.onnx",
    "realesrgan-compact-4x.onnx",
    "isnet-general-fp16.onnx",
  ]),
);

export function getCatalogModelById(modelId) {
  return (
    VOO_ALL_CATALOG_MODELS.find(
      (m) =>
        m.id === modelId ||
        (Array.isArray(m.aliases) && m.aliases.includes(modelId)),
    ) ?? null
  );
}

export function isValidAssetFilename(filename) {
  if (typeof filename !== "string") return false;
  if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
    return false;
  }
  return VOO_ALLOWED_ASSET_FILENAMES.has(filename);
}

/**
 * Checks whether an HTTP `Origin` header is allowed to access VOO Local Engine.
 * Supports local dev (`localhost` / `127.0.0.1`), Electron (`file://`, `voo://app`),
 * Chrome extensions, and `https://voo.run` (and its subdomains).
 */
export function isAllowedEngineOrigin(origin, extraOrigins = []) {
  if (!origin || typeof origin !== "string") return false;
  const trimmed = origin.trim();
  if (!trimmed || trimmed === "null") return false;

  if (Array.isArray(extraOrigins) && extraOrigins.includes(trimmed)) {
    return true;
  }
  if (trimmed === "voo://app" || trimmed.startsWith("chrome-extension://")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    const { protocol, hostname } = parsed;
    if (protocol === "file:" || protocol === "tauri:") return true;
    if (
      (protocol === "http:" || protocol === "https:") &&
      (hostname === "localhost" ||
        hostname === "tauri.localhost" ||
        hostname === "127.0.0.1" ||
        hostname === "[::1]")
    ) {
      return true;
    }
    if (
      protocol === "https:" &&
      (hostname === "voo.run" || hostname.endsWith(".voo.run"))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
