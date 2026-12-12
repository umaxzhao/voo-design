/**
 * Unified VOO Local Engine HTTP daemon (Plan A).
 *
 * Single loopback (`127.0.0.1`) local service shared by both Web (`voo.run` /
 * localhost) and the lightweight Electron desktop app. Provides:
 *  - Whitelisted Origin CORS + Chrome Private Network Access (PNA) preflight
 *  - Local handshake + Bearer token auth
 *  - Unified `/health`, `/capabilities`, `/models`, `/models/storage`,
 *    `/models/:id/install` (HTTP Range resume + SHA-256 + SSE progress),
 *    `/assets/:filename` (lightweight ONNX/WASM assets), and `/jobs` (single
 *    FIFO queue + idle LRU memory unload)
 *  - Native Swift `Hunyuan3D-Swift` (`hy3d`) integration for 3D generation
 *  - Backwards-compatible `/sdcpp/v1/*` adapter routes
 */

import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createHy3dSwiftManager } from "./hy3d_swift_manager.js";
import {
  llmShapeFromGgufMetadata,
  readGgufMetadata,
  validateGgufFile,
} from "./gguf_metadata.js";
import { createGpuLeaseScheduler } from "./gpu_lease.js";
import {
  DEFAULT_GPU_RESERVE_MIB,
  createGpuMemoryMonitor,
  gpuOutOfMemoryError,
  shouldWaitForGpuMemory,
} from "./gpu_memory.js";
import { createRemoteServerManager } from "./remote_server_manager.js";
import {
  HY3D_DEFAULT_SHAPE_SLOT,
  HY3D_MODE,
} from "../src/shared/hy3d_swift_contract.js";
import {
  VOO_ALL_CATALOG_MODELS,
  VOO_COMPANION_LLM,
  VOO_HF_ALLOWED_ENDPOINTS,
  VOO_HF_HUB_ORIGIN,
  VOO_LIGHTWEIGHT_ASSETS,
  VOO_LOCAL_CAPABILITY_ID,
  VOO_LOCAL_ENGINE_CAPABILITY_ORDER,
  VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR,
  VOO_LOCAL_ENGINE_DEFAULT_HOST,
  VOO_LOCAL_ENGINE_DEFAULT_PORT,
  VOO_LOCAL_ENGINE_SERVICE,
  VOO_LOCAL_ENGINE_VERSION,
  VOO_LOCAL_RUNTIMES,
  LOCAL_LLM_CONTEXT_SIZE,
  classifyHardwareForLocalModels,
  diskSpaceVerdict,
  estimateKvCacheBytes,
  estimateLocalLlmMemoryBytes,
  getCatalogModelById,
  getLocalRuntimeById,
  isAllowedEngineOrigin,
  isValidAssetFilename,
  resolveHuggingFaceUrl,
  resolveRuntimeArchiveForPlatform,
} from "../src/shared/local_engine_contract.js";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");
const MAX_JSON_BODY_BYTES = 32 * 1024 * 1024; // allows base64 input images
const SESSION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_IDLE_UNLOAD_MS = 5 * 60 * 1000;
const DEFAULT_IDLE_CHECK_MS = 30 * 1000;

function isFileSafe(target) {
  try {
    return Boolean(target) && fs.existsSync(target) && fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function isDirSafe(target) {
  try {
    return Boolean(target) && fs.existsSync(target) && fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function sanitizePath(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("\0") || trimmed.includes("\n") || trimmed.includes("\r")) {
    return "";
  }
  return trimmed;
}

function isWithinDir(parentDir, targetPath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function timingSafeStringEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function contentTypeForAsset(filename) {
  if (filename.endsWith(".wasm")) return "application/wasm";
  if (filename.endsWith(".json")) return "application/json; charset=utf-8";
  if (filename.endsWith(".glb")) return "model/gltf-binary";
  return "application/octet-stream";
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error("payload_too_large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("error", reject);
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("invalid_json"), { statusCode: 400 }));
      }
    });
  });
}

function findRuntimeBinary(baseName, env = process.env, explicitPath = "", modelsRoot = "", extraPaths = [], subDir = "") {
  const candidates = [];
  const custom = sanitizePath(explicitPath);
  if (custom) candidates.push(custom);
  const exeNames =
    process.platform === "win32"
      ? [`${baseName}.exe`, baseName]
      : [baseName, `${baseName}.exe`];
  if (modelsRoot) {
    if (subDir) {
      for (const name of exeNames) {
        candidates.push(path.join(modelsRoot, "bin", subDir, name));
      }
    }
    for (const name of exeNames) {
      candidates.push(path.join(modelsRoot, "bin", name));
    }
  }
  for (const p of extraPaths) candidates.push(p);
  const pathEnv = env.PATH || env.Path || "";
  for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
    for (const name of exeNames) {
      candidates.push(path.join(dir, name));
    }
  }
  for (const candidate of candidates) {
    if (isFileSafe(candidate)) return candidate;
  }
  return null;
}

function findSdServerBinary(env = process.env, explicitPath = "", modelsRoot = "") {
  return findRuntimeBinary(
    "sd-server",
    env,
    explicitPath || sanitizePath(env.VOO_SD_SERVER_BIN),
    modelsRoot,
    [
      "/Volumes/TD/env/bin/sd-server",
      "/Volumes/TD/env/sd-server/sd-server",
      "/opt/homebrew/bin/sd-server",
      "/usr/local/bin/sd-server",
      "C:\\Data\\voo_models\\bin\\sd\\sd-server.exe",
      "C:\\Data\\voo_models\\bin\\sd-server.exe",
    ],
    "sd",
  );
}

function findLlamaServerBinary(env = process.env, explicitPath = "", modelsRoot = "") {
  return findRuntimeBinary(
    "llama-server",
    env,
    explicitPath || sanitizePath(env.VOO_LLAMA_SERVER_BIN),
    modelsRoot,
    [
      "/Volumes/TD/env/bin/llama-server",
      "/opt/homebrew/bin/llama-server",
      "/usr/local/bin/llama-server",
      "C:\\Data\\voo_models\\bin\\llama\\llama-server.exe",
      "C:\\Data\\voo_models\\bin\\llama-server.exe",
    ],
    "llama",
  );
}

function findH3NcnnBinary(env = process.env, explicitPath = "", modelsRoot = "") {
  return findRuntimeBinary(
    "h3-ncnn-vulkan",
    env,
    explicitPath || sanitizePath(env.VOO_H3_NCNN_BIN),
    modelsRoot,
    [
      "/Volumes/TD/env/bin/h3-ncnn-vulkan",
      "/opt/homebrew/bin/h3-ncnn-vulkan",
      "/usr/local/bin/h3-ncnn-vulkan",
      "C:\\Data\\voo_models\\bin\\h3\\h3-ncnn-vulkan.exe",
      "C:\\Data\\voo_models\\bin\\h3-ncnn-vulkan.exe",
    ],
    "h3",
  );
}

const H3_REQUIRED_MODEL_FILES = Object.freeze([
  "transformer/fl2va/transformer-core.ncnn.param",
  "transformer/fl2va/transformer-core.ncnn.bin",
  "text_encoder/text_encoder.ncnn.param",
  "vae/decoder.ncnn.param",
  "audio_vae/decoder.ncnn.param",
]);

function findInstalledH3ModelDir(modelsRoot) {
  if (!modelsRoot) return null;
  const baseDir = path.join(modelsRoot, "video", "minimax-h3");
  const candidates = [path.join(baseDir, "h3"), baseDir];
  for (const dir of candidates) {
    if (!isDirSafe(dir)) continue;
    const ok = H3_REQUIRED_MODEL_FILES.every((rel) => isFileSafe(path.join(dir, rel)));
    if (ok) return dir;
  }
  return null;
}

/** Installed Wan video weights (GGUF + VAE), when the model catalog has them. */
function findInstalledWanVideoModelDir(modelsRoot) {
  if (!modelsRoot) return null;
  const videoRoot = path.join(modelsRoot, "video");
  if (!isDirSafe(videoRoot)) return null;
  for (const name of fs.readdirSync(videoRoot)) {
    if (!/wan/i.test(name)) continue;
    const dir = path.join(videoRoot, name);
    if (!isDirSafe(dir)) continue;
    const files = fs.readdirSync(dir);
    const hasModel = files.some((f) => /\.gguf$/i.test(f) && /wan/i.test(f));
    const hasVae = files.some((f) => /\.(safetensors|gguf)$/i.test(f) && /vae/i.test(f));
    if (hasModel && hasVae) return dir;
  }
  return null;
}

/**
 * Whether the installed video backend can actually run a job.
 * An unsupported backend must fail before a job is queued.
 */
export function resolveVideoBackend(env = process.env, storageConfig = {}) {
  const modelsRoot = storageConfig.modelsRoot || "";
  const h3Binary = findH3NcnnBinary(env, storageConfig.h3NcnnBinaryPath, modelsRoot);
  const h3ModelDir = findInstalledH3ModelDir(modelsRoot);
  if (h3Binary && h3ModelDir) {
    return { supported: true, runtime: "h3-ncnn-vulkan", binary: h3Binary, modelDir: h3ModelDir };
  }
  const wanModelDir = findInstalledWanVideoModelDir(modelsRoot);
  if (wanModelDir) {
    return {
      supported: false,
      runtime: "wan",
      modelDir: wanModelDir,
      code: "localEngine.videoRuntimeUnsupported",
      message: `Wan video weights are installed (${path.basename(wanModelDir)}), but this video adapter only runs MiniMax H3 (h3-ncnn-vulkan). Install the H3 runtime and weights, or serve Wan from sd-server and set VOO_VIDEO_SERVER_ENDPOINT.`,
    };
  }
  if (!h3Binary) {
    return {
      supported: false,
      runtime: null,
      code: "localEngine.runtimeNotInstalled",
      message: "h3-ncnn-vulkan runtime is not installed. Call POST /runtimes/h3-ncnn-vulkan/install to provision it automatically.",
    };
  }
  return {
    supported: false,
    runtime: null,
    code: "localEngine.modelNotInstalled",
    message: "MiniMax H3 ncnn weights are not installed in VOO Local Engine. Install minimax-h3-pruned-q4 in Local Models.",
  };
}

function roundToMultipleOf32(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(64, Math.round(n / 32) * 32);
}

function writeImageInputToFile(imageInput, destDir, stem) {
  if (typeof imageInput !== "string" || !imageInput.trim()) return null;
  const trimmed = imageInput.trim();
  const dataUrlMatch = /^data:image\/([a-z0-9.+-]+);base64,(.+)$/is.exec(trimmed);
  if (dataUrlMatch) {
    const ext = dataUrlMatch[1].toLowerCase().includes("png")
      ? "png"
      : dataUrlMatch[1].toLowerCase().includes("webp")
        ? "webp"
        : "jpg";
    const outPath = path.join(destDir, `${stem}.${ext}`);
    fs.writeFileSync(outPath, Buffer.from(dataUrlMatch[2], "base64"));
    return outPath;
  }
  if (isFileSafe(trimmed)) {
    return trimmed;
  }
  // Raw base64 image fallback
  if (/^[A-Za-z0-9+/=\s]+$/.test(trimmed) && trimmed.length > 64) {
    const outPath = path.join(destDir, `${stem}.png`);
    fs.writeFileSync(outPath, Buffer.from(trimmed, "base64"));
    return outPath;
  }
  return null;
}

function findUnlimitedSvgFiles(modelsRoot) {
  const dir = path.join(modelsRoot, "unlimited-svg");
  if (!isDirSafe(dir)) return null;
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const ggufs = entries.filter((name) => name.toLowerCase().endsWith(".gguf"));
  const mmprojName =
    ggufs.find((name) => name === "mmproj-Unlimited-SVG-F16.gguf") ||
    ggufs.find((name) => name.toLowerCase().includes("mmproj"));
  const modelName =
    ggufs.find((name) => name === "Unlimited-SVG-Q8_0.gguf") ||
    ggufs.find((name) => !name.toLowerCase().includes("mmproj"));
  if (!modelName) return null;
  return {
    dir,
    modelPath: path.join(dir, modelName),
    mmprojPath: mmprojName ? path.join(dir, mmprojName) : null,
  };
}

async function extractArchiveToDir(archivePath, destDir, format = "zip", binaryName = "") {
  fs.mkdirSync(destDir, { recursive: true });
  const stageDir = `${destDir}.stage-${Date.now()}`;
  fs.mkdirSync(stageDir, { recursive: true });
  try {
    if (format === "tar.gz" || archivePath.toLowerCase().endsWith(".tar.gz")) {
      await execFileAsync("tar", ["-xzf", archivePath, "-C", stageDir], {
        windowsHide: true,
        timeout: 180_000,
      });
    } else if (process.platform === "win32") {
      await execFileAsync(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          `Expand-Archive -Path '${archivePath.replace(/'/g, "''")}' -DestinationPath '${stageDir.replace(/'/g, "''")}' -Force`,
        ],
        { windowsHide: true, timeout: 180_000 },
      );
    } else {
      await execFileAsync("unzip", ["-oq", archivePath, "-d", stageDir], {
        windowsHide: true,
        timeout: 180_000,
      });
    }

    // Flatten if the archive contains a single top-level directory (e.g. llama-b13007/)
    let sourceRoot = stageDir;
    const topEntries = fs.readdirSync(stageDir, { withFileTypes: true }).filter((e) => !e.name.startsWith("."));
    if (topEntries.length === 1 && topEntries[0].isDirectory()) {
      const nested = path.join(stageDir, topEntries[0].name);
      const nestedBin = path.join(nested, "bin");
      sourceRoot = isDirSafe(nestedBin) ? nestedBin : nested;
    } else if (isDirSafe(path.join(stageDir, "bin"))) {
      sourceRoot = path.join(stageDir, "bin");
    }

    for (const entry of fs.readdirSync(sourceRoot, { withFileTypes: true })) {
      const src = path.join(sourceRoot, entry.name);
      const dst = path.join(destDir, entry.name);
      fs.rmSync(dst, { recursive: true, force: true });
      fs.cpSync(src, dst, { recursive: true });
    }

    if (process.platform !== "win32" && binaryName) {
      const binPath = path.join(destDir, binaryName);
      if (isFileSafe(binPath)) {
        try {
          fs.chmodSync(binPath, 0o755);
        } catch {
          // ignore
        }
      }
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

/**
 * Returns optimal default sd-server sampling flags for the installed image model.
 * Distilled FLUX.2 Klein 4B requires cfg_scale=1.0 & steps=4 (running it at
 * sd-server's default cfg_scale=7.0 & steps=20 severely crushes shadows/exposure
 * into dark images and runs ~10x slower).
 */
export function sdServerSamplingArgsForModel(files) {
  const id = String(files?.modelId || "").toLowerCase();
  const mainFile = path.basename(String(files?.mainPath || "")).toLowerCase();
  if ((id.includes("flux2-klein") || mainFile.includes("flux-2-klein") || mainFile.includes("flux2-klein")) && !id.includes("base") && !mainFile.includes("base")) {
    return ["--cfg-scale", "1.0", "--steps", "4", "--sampling-method", "euler"];
  }
  if (id.includes("flux1-schnell") || id.includes("flux-schnell") || mainFile.includes("schnell")) {
    return ["--cfg-scale", "1.0", "--steps", "4", "--sampling-method", "euler"];
  }
  if (id.includes("flux1-dev") || id.includes("flux-dev") || mainFile.includes("flux1-dev")) {
    return ["--cfg-scale", "1.0", "--guidance", "3.5", "--steps", "20", "--sampling-method", "euler"];
  }
  if ((id.includes("qwen-image-2.1") || mainFile.includes("qwen_image_2.1")) && (id.includes("turbo") || mainFile.includes("turbo"))) {
    return ["--cfg-scale", "1.0", "--steps", "8", "--sigmas", "qwen-image-2.1-turbo", "--sampling-method", "euler"];
  }
  if (id.includes("qwen-image") || mainFile.includes("qwen_image")) {
    return ["--cfg-scale", "2.5", "--steps", "20", "--sampling-method", "euler"];
  }
  return [];
}

/**
 * Shared LoRA folder for every sd-server image model. Users drop their
 * `.safetensors` / `.gguf` LoRA files here and sd-server loads the directory.
 */
export function sdServerLoraDir(modelsRoot) {
  return modelsRoot ? path.join(modelsRoot, "sd-server", "loras") : "";
}

export function listSdServerLoras(modelsRoot) {
  const dir = sdServerLoraDir(modelsRoot);
  if (!dir) return [];
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(safetensors|gguf|ckpt|pt)$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function findInstalledSdModelFiles(modelsRoot, requestedModelId = "") {
  const imageModels = VOO_ALL_CATALOG_MODELS.filter((m) => m.runtime === "sd-server");
  const ordered = [];
  if (requestedModelId) {
    const clean = String(requestedModelId).replace(/^local::/i, "");
    const exact = imageModels.find(
      (m) => m.id === clean || (Array.isArray(m.aliases) && m.aliases.includes(clean)),
    );
    if (exact) ordered.push(exact);
  } else {
    // Primary preference: fast 4-step FLUX.2 Klein 4B first (matches client auto-route), then Qwen Image 2.1.
    for (const preferredId of ["flux2-klein-4b-q4", "qwen-image-2.1-q4"]) {
      const match = imageModels.find((m) => m.id === preferredId);
      if (match && !ordered.includes(match)) ordered.push(match);
    }
  }
  for (const m of imageModels) {
    if (!ordered.includes(m)) ordered.push(m);
  }
  for (const entry of ordered) {
    const dir = path.join(modelsRoot, entry.subdir || entry.id);
    if (!isDirSafe(dir)) continue;
    let files;
    try {
      files = fs.readdirSync(dir);
    } catch {
      continue;
    }
    const vaeName = files.find((f) => /vae/i.test(f) && /\.(safetensors|gguf|ckpt)$/i.test(f));
    const llmVisionName = files.find((f) => /^mmproj/i.test(f) && /\.gguf$/i.test(f));
    const mainName =
      (entry.filename && files.includes(entry.filename) ? entry.filename : null) ||
      files.find(
        (f) =>
          f !== vaeName &&
          f !== llmVisionName &&
          !/^(qwen3|t5|mistral|gemma|umt5)/i.test(f) &&
          /\.(gguf|safetensors)$/i.test(f),
      );
    const llmName = files.find(
      (f) =>
        f !== mainName &&
        f !== vaeName &&
        f !== llmVisionName &&
        /^(qwen|t5|mistral|gemma)/i.test(f) &&
        /\.gguf$/i.test(f),
    );
    if (!mainName) continue;
    // If companionFiles are declared (e.g. Qwen Image 2.1 / FLUX.2 Klein), ensure required VAE + LLM exist.
    if (Array.isArray(entry.companionFiles) && entry.companionFiles.length > 0 && (!vaeName || !llmName)) {
      continue;
    }
    return {
      modelId: entry.id,
      dir,
      mainPath: path.join(dir, mainName),
      vaePath: vaeName ? path.join(dir, vaeName) : null,
      llmPath: llmName ? path.join(dir, llmName) : null,
      llmVisionPath: llmVisionName ? path.join(dir, llmVisionName) : null,
      isDiffusionSplit: Boolean(vaeName && llmName),
    };
  }
  return null;
}

const LLAMA_SERVER_START_TIMEOUT_MS = 600_000;
const LLAMA_SERVER_MIN_START_TIMEOUT_MS = 60_000;
const LLAMA_SERVER_MAX_START_TIMEOUT_MS = 30 * 60_000;

/**
 * Extra VRAM llama-server must leave free on top of the production reserve.
 *
 * `--fit` budgets the weights (and whatever it is allowed to shrink), but the
 * KV cache, the multimodal projector and the compute buffers are allocated on
 * top of that budget. Measured on the RTX 3090 with Qwen4 35B at 32k context:
 * a fit target of 1024 MiB left 862 MiB free and a target of 8192 MiB left
 * 5288 MiB, i.e. about 2.9 GiB lands outside the fit accounting. The target
 * therefore has to cover that overhead, the reserve, and room for inference.
 */
const LLAMA_GPU_INFERENCE_HEADROOM_MIB = 4096;

/** Startup deadline for llama-server; override with VOO_LLAMA_START_TIMEOUT_MS. */
export function llamaServerStartTimeoutMs(env = process.env) {
  const raw = Number(env?.VOO_LLAMA_START_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return LLAMA_SERVER_START_TIMEOUT_MS;
  return Math.min(
    LLAMA_SERVER_MAX_START_TIMEOUT_MS,
    Math.max(LLAMA_SERVER_MIN_START_TIMEOUT_MS, Math.round(raw)),
  );
}

/** GGUF shape per model file, keyed by path + mtime/size. */
const llmGgufShapeCache = new Map();

function llmShapeForFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const cached = llmGgufShapeCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.shape;
    }
    const metadata = readGgufMetadata(filePath);
    const shape = llmShapeFromGgufMetadata(metadata);
    llmGgufShapeCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, shape });
    return shape;
  } catch {
    return null;
  }
}

/** Test hook: drop cached GGUF shapes. */
export function clearLlmGgufShapeCache() {
  llmGgufShapeCache.clear();
}

/**
 * Picks the installed LLM to run. An explicit request wins only when it fits in
 * memory; otherwise the smallest installed model that fits is used, so a 31 GB
 * model on a 24 GB machine degrades to the 2.5 GB Qwen3-4B instead of timing out.
 */
export function selectInstalledLlmCandidate(
  candidates = [],
  { totalMemoryBytes = 0, requestedModelId = "" } = {},
) {
  const installed = (Array.isArray(candidates) ? candidates : []).filter(
    (candidate) => candidate?.modelPath,
  );
  if (!installed.length) return null;
  const sizeOf = (candidate) => Number(candidate.sizeBytes) || 0;
  const bySize = [...installed].sort(
    (left, right) =>
      sizeOf(left) - sizeOf(right) ||
      String(left.modelId).localeCompare(String(right.modelId)),
  );
  const budget = Number(totalMemoryBytes) || 0;
  const requiredMemoryOf = (candidate) =>
    estimateLocalLlmMemoryBytes(sizeOf(candidate), {
      kvCacheBytes: candidate.kvCacheBytes,
    });
  const fits = (candidate) => !budget || requiredMemoryOf(candidate) <= budget;
  const requested = requestedModelId
    ? bySize.find((candidate) => candidate.modelId === requestedModelId)
    : null;
  if (requested && fits(requested)) return requested;
  return bySize.find(fits) || bySize[0];
}

/** Readable replacement for the opaque 504 localEngine.runtimeTimeout payload. */
export function llamaStartTimeoutMessage({
  modelId = "local model",
  modelBytes = 0,
  totalMemoryBytes = 0,
  timeoutMs = LLAMA_SERVER_START_TIMEOUT_MS,
} = {}) {
  const weightsGb = modelBytes ? (Number(modelBytes) / 1e9).toFixed(1) : "unknown";
  // RAM is shown in GiB (the "24 GB" the product and hardware profile use);
  // weights stay decimal GB, matching the download sizes.
  const ramGb = totalMemoryBytes ? (Number(totalMemoryBytes) / 1024 ** 3).toFixed(0) : "unknown";
  const seconds = Math.round((Number(timeoutMs) || 0) / 1000);
  return `Local model ${modelId} did not start within ${seconds}s. It needs about ${weightsGb} GB of weights plus context, and this machine has ${ramGb} GB of memory; try a smaller model or close other apps.`;
}

/**
 * Model-directory scans keyed by the directory's mtime. `/models/planned` is
 * polled by the composer, and re-reading the same GGUF listing on every poll is
 * pure syscall noise: an unchanged directory reuses its cached entries, a
 * changed one is re-scanned once.
 *
 * The mtime alone is not a change signal: on a coarse-timestamp filesystem two
 * changes can share one tick, so a hit also re-checks the listing it cached.
 */
const llmModelDirCache = new Map();

/** True when `dir` still lists exactly the names the cached scan recorded. */
function cachedListingIsCurrent(dir, record) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return false;
  }
  const ggufNames = names.filter((name) => name.toLowerCase().endsWith(".gguf"));
  if (ggufNames.length !== record.entries.length) return false;
  const cachedNames = new Set(record.entries.map((entry) => entry.name));
  return ggufNames.every((name) => cachedNames.has(name));
}

/** Cached `{ mtimeMs, entries: [{ name, size }] }` for one model directory. */
export function scanLlmModelDir(dir) {
  let stat;
  try {
    stat = fs.statSync(dir);
  } catch {
    llmModelDirCache.delete(dir);
    return null;
  }
  if (!stat.isDirectory()) {
    llmModelDirCache.delete(dir);
    return null;
  }
  const cached = llmModelDirCache.get(dir);
  if (cached && cached.mtimeMs === stat.mtimeMs && cachedListingIsCurrent(dir, cached)) {
    return cached;
  }
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    llmModelDirCache.delete(dir);
    return null;
  }
  const entries = [];
  for (const name of names) {
    if (!name.toLowerCase().endsWith(".gguf")) continue;
    try {
      entries.push({ name, size: fs.statSync(path.join(dir, name)).size });
    } catch {
      // A file removed mid-scan is simply absent from this snapshot.
    }
  }
  const record = { mtimeMs: stat.mtimeMs, entries };
  llmModelDirCache.set(dir, record);
  return record;
}

/** Test hook: drop every cached directory scan. */
export function clearLlmModelDirCache() {
  llmModelDirCache.clear();
}

export function listInstalledLlmCandidates(modelsRoot) {
  const llmModels = VOO_ALL_CATALOG_MODELS.filter((m) => m.runtime === "llama-server");
  const candidates = [];
  for (const entry of llmModels) {
    const dir = path.join(modelsRoot, entry.subdir || entry.id);
    const scan = scanLlmModelDir(dir);
    if (!scan) continue;
    const ggufs = scan.entries.map((item) => item.name);
    const mmproj = ggufs.find((f) => f.toLowerCase().includes("mmproj")) ?? null;
    const modelCandidates = ggufs.filter((f) => !f.toLowerCase().includes("mmproj"));
    const gguf =
      (entry.filename && modelCandidates.includes(entry.filename) ? entry.filename : null) ||
      modelCandidates.find((f) => /-00001-of-\d+\.gguf$/i.test(f)) ||
      modelCandidates[0] ||
      null;
    if (!gguf) continue;
    const modelPath = path.join(dir, gguf);
    // Sum every shard (and the mmproj) so a multi-file model is not mistaken
    // for its first shard when deciding whether it fits in memory.
    const sizeBytes = scan.entries.reduce((sum, item) => sum + item.size, 0);
    const shape = llmShapeForFile(modelPath);
    candidates.push({
      modelId: entry.id,
      modelPath,
      mmprojPath: mmproj ? path.join(dir, mmproj) : null,
      sizeBytes,
      kvCacheBytes: shape
        ? estimateKvCacheBytes({ ...shape, contextLength: LOCAL_LLM_CONTEXT_SIZE })
        : 0,
    });
  }
  // Companion Qwen3-4B shipped with FLUX.2 Klein: a real compact chat LLM.
  const qwenCompanion = path.join(
    modelsRoot,
    VOO_COMPANION_LLM.subdir,
    VOO_COMPANION_LLM.filename,
  );
  const companionScan = scanLlmModelDir(path.dirname(qwenCompanion));
  const companionFile = companionScan?.entries.find(
    (item) => item.name === path.basename(qwenCompanion),
  );
  if (companionFile) {
    const companionShape = llmShapeForFile(qwenCompanion);
    candidates.push({
      modelId: VOO_COMPANION_LLM.id,
      modelPath: qwenCompanion,
      mmprojPath: null,
      sizeBytes: companionFile.size,
      kvCacheBytes: companionShape
        ? estimateKvCacheBytes({ ...companionShape, contextLength: LOCAL_LLM_CONTEXT_SIZE })
        : 0,
    });
  }
  return candidates;
}

export function findInstalledLlmModelFile(
  modelsRoot,
  requestedModelId = "",
  { totalMemoryBytes = os.totalmem(), candidates = null } = {},
) {
  const installed = candidates || listInstalledLlmCandidates(modelsRoot);
  const cleanRequested = String(requestedModelId).replace(/^local::/i, "");
  const selected = selectInstalledLlmCandidate(installed, {
    totalMemoryBytes,
    requestedModelId: cleanRequested,
  });
  if (!selected) return null;
  return {
    ...selected,
    substitutedFrom:
      cleanRequested && cleanRequested !== selected.modelId ? cleanRequested : null,
  };
}

function pickEphemeralPort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const addr = probe.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

function directorySizeBytes(dirPath, maxDepth = 2) {
  if (!isDirSafe(dirPath)) return 0;
  let total = 0;
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      try {
        if (entry.isFile()) total += fs.statSync(full).size;
        else if (entry.isDirectory() && depth < maxDepth) walk(full, depth + 1);
      } catch {
        // ignore unreadable entries
      }
    }
  };
  walk(dirPath, 0);
  return total;
}

/**
 * Free and total bytes on the filesystem holding `dirPath`, or null when the
 * platform cannot report it. Uses statfs so a network/external models disk is
 * measured where the download will actually land.
 */
export function diskSpaceSnapshot(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const stat = fs.statfsSync(dirPath);
    const blockSize = Number(stat.bsize) || 0;
    return {
      freeBytes: Number(stat.bavail) * blockSize,
      totalBytes: Number(stat.blocks) * blockSize,
    };
  } catch {
    return null;
  }
}

function hasAnyModelFile(dirPath, extensions = [".gguf", ".safetensors", ".onnx", ".bin"]) {
  if (!isDirSafe(dirPath)) return false;
  try {
    return fs.readdirSync(dirPath).some((name) =>
      extensions.some((ext) => name.toLowerCase().endsWith(ext)),
    );
  } catch {
    return false;
  }
}

/**
 * Error body for the loopback API. Keeps the machine-readable `error` code
 * (clients branch on it) and adds the human-readable `message` so a startup
 * timeout is no longer just `504 localEngine.runtimeTimeout`.
 */
export function localEngineErrorPayload(error) {
  const code = error?.code || null;
  const message = error?.message || null;
  return {
    ok: false,
    error: code || message || "internal_error",
    ...(code && message ? { message } : {}),
  };
}

/**
 * Creates a unified VOO Local Engine server instance.
 */
export function createLocalEngineServer({
  env = process.env,
  host,
  port,
  stateDir,
  modelsRoot,
  repoRoot = DEFAULT_REPO_ROOT,
  resourcesPath = process.resourcesPath || null,
  bundledAssetsDirs = null,
  extraAllowedOrigins = null,
  authToken,
  requirePairCode = false,
  pairCode,
  platform = process.platform,
  arch = process.arch,
  fetchImpl = globalThis.fetch,
  spawnImpl = spawn,
  hy3dManager: injectedHy3dManager = null,
  jobHandlers = {},
  jobTimeoutMs = 0,
  idleUnloadMs,
  idleCheckIntervalMs = DEFAULT_IDLE_CHECK_MS,
  allowCustomSourceUrls = false,
  availableDiskBytes: availableDiskBytesImpl = null,
  gpuMemoryMonitor: injectedGpuMemoryMonitor = null,
} = {}) {
  const effectiveHost =
    host ?? env.VOO_LOCAL_ENGINE_HOST ?? VOO_LOCAL_ENGINE_DEFAULT_HOST;
  const effectivePort =
    port !== undefined
      ? port
      : Number(env.VOO_LOCAL_ENGINE_PORT ?? VOO_LOCAL_ENGINE_DEFAULT_PORT);
  const effectiveStateDir =
    stateDir ??
    env.VOO_LOCAL_ENGINE_STATE_DIR ??
    path.join(os.homedir(), ".voo-local-engine");
  const effectiveModelsRootOption =
    modelsRoot !== undefined
      ? modelsRoot
      : (env.VOO_LOCAL_ENGINE_MODELS_DIR || "");
  const effectiveAuthToken =
    authToken !== undefined ? authToken : (env.VOO_LOCAL_ENGINE_TOKEN || "");
  const effectivePairCode =
    pairCode !== undefined ? pairCode : (env.VOO_LOCAL_ENGINE_PAIR_CODE || "");
  const effectiveIdleUnloadMs =
    idleUnloadMs !== undefined
      ? idleUnloadMs
      : Number(env.VOO_LOCAL_ENGINE_IDLE_UNLOAD_MS ?? DEFAULT_IDLE_UNLOAD_MS);

  const safeHost =
    effectiveHost === "127.0.0.1" ||
    effectiveHost === "localhost" ||
    effectiveHost === "::1"
      ? effectiveHost
      : VOO_LOCAL_ENGINE_DEFAULT_HOST;

  // Cached host hardware profile (RAM + GPU VRAM) for hardware-aware model recommendations
  const hostTotalMemoryGb = Math.round(os.totalmem() / 1024 ** 3);
  let detectedGpu = {
    gpuName: platform === "darwin" && arch === "arm64" ? "Apple Silicon Unified GPU" : null,
    gpuVramGb:
      platform === "darwin" && arch === "arm64"
        ? Math.round(hostTotalMemoryGb * 0.75)
        : 0,
  };
  if (platform === "win32" || platform === "linux") {
    execFile(
      "nvidia-smi",
      ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
      { windowsHide: true, timeout: 2500 },
      (err, stdout) => {
        if (err || !stdout) return;
        const firstLine = String(stdout).trim().split(/\r?\n/)[0] || "";
        const parts = firstLine.split(",").map((s) => s.trim());
        const name = parts[0] || null;
        const vramMiB = Number(parts[1] || 0);
        if (name && Number.isFinite(vramMiB) && vramMiB > 0) {
          detectedGpu = {
            gpuName: name,
            gpuVramGb: Math.round(vramMiB / 1024),
          };
        }
      },
    );
  }

  function getHardwareSnapshot() {
    return classifyHardwareForLocalModels({
      totalMemoryGb: hostTotalMemoryGb,
      gpuVramGb: detectedGpu.gpuVramGb,
      gpuName: detectedGpu.gpuName,
      platform,
      arch,
    });
  }

  fs.mkdirSync(effectiveStateDir, { recursive: true });
  const configPath = path.join(effectiveStateDir, "config.json");
  const tokenPath = path.join(effectiveStateDir, "auth-token");

  const parsedExtraOrigins = Array.isArray(extraAllowedOrigins)
    ? extraAllowedOrigins
    : String(env.VOO_LOCAL_ENGINE_ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

  function loadOrCreateMasterToken() {
    if (effectiveAuthToken && typeof effectiveAuthToken === "string" && effectiveAuthToken.trim()) {
      return effectiveAuthToken.trim();
    }
    try {
      if (isFileSafe(tokenPath)) {
        const existing = fs.readFileSync(tokenPath, "utf8").trim();
        if (existing.length >= 16) return existing;
      }
    } catch {
      // fall through
    }
    const generated = crypto.randomBytes(32).toString("hex");
    try {
      fs.writeFileSync(tokenPath, `${generated}\n`, { mode: 0o600, encoding: "utf8" });
    } catch {
      // non-fatal
    }
    return generated;
  }

  const masterToken = loadOrCreateMasterToken();
  const activePairCode = effectivePairCode || crypto.randomInt(100000, 999999).toString();
  const sessionTokens = new Map(); // token -> { origin, client, createdAt, expiresAt }

  const KNOWN_MODEL_SUBDIRS = [
    "sd-server",
    "llama-server",
    "video",
    "hunyuan3d-2.1",
    "hunyuan3d-mlx",
    "unlimited-svg",
    "assets",
    "bin",
  ];

  function hasPopulatedModels(dir) {
    if (!isDirSafe(dir)) return false;
    try {
      for (const sub of KNOWN_MODEL_SUBDIRS) {
        const subDir = path.join(dir, sub);
        if (isDirSafe(subDir) && fs.readdirSync(subDir).some((n) => !n.startsWith("."))) {
          return true;
        }
      }
      return fs.readdirSync(dir).some((n) => /\.(gguf|safetensors|onnx|bin|ckpt)$/i.test(n));
    } catch {
      return false;
    }
  }

  function defaultUnifiedModelsDir() {
    const docsRoot = sanitizePath(env.VOO_DOCUMENTS_ROOT) || path.join(os.homedir(), "Documents");
    return path.join(docsRoot, "VOO", "Models");
  }

  function defaultModelsRoot() {
    if (sanitizePath(effectiveModelsRootOption)) {
      return path.resolve(sanitizePath(effectiveModelsRootOption));
    }
    const unified = defaultUnifiedModelsDir();
    if (hasPopulatedModels(unified)) {
      return unified;
    }
    // Preserve backwards compatibility for machines that already hold downloaded models in legacy paths.
    const legacyExternal =
      env.VOO_LOCAL_ENGINE_LEGACY_EXTERNAL_DIR !== undefined
        ? sanitizePath(env.VOO_LOCAL_ENGINE_LEGACY_EXTERNAL_DIR)
        : VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR;
    if (legacyExternal && hasPopulatedModels(legacyExternal)) {
      return legacyExternal;
    }
    const legacyStateModels = path.join(effectiveStateDir, "models");
    if (hasPopulatedModels(legacyStateModels)) {
      return legacyStateModels;
    }
    // Unified default sibling of ~/Documents/VOO/Projects so projects and models live together.
    return unified;
  }

  function loadStorageConfig() {
    const fallbackRoot = defaultModelsRoot();
    try {
      if (isFileSafe(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
        const savedRoot = sanitizePath(parsed?.modelsRoot);
        return {
          modelsRoot: sanitizePath(effectiveModelsRootOption)
            ? path.resolve(sanitizePath(effectiveModelsRootOption))
            : savedRoot || fallbackRoot,
          hy3dBinaryPath: sanitizePath(parsed?.hy3dBinaryPath),
          hy3dWeightsDir: sanitizePath(parsed?.hy3dWeightsDir),
          sdServerBinaryPath: sanitizePath(parsed?.sdServerBinaryPath),
          sdServerEndpoint: sanitizePath(parsed?.sdServerEndpoint),
          h3NcnnBinaryPath: sanitizePath(parsed?.h3NcnnBinaryPath),
          unlimitedSvgEndpoint: sanitizePath(parsed?.unlimitedSvgEndpoint),
        };
      }
    } catch {
      // ignore corrupted config
    }
    return {
      modelsRoot: fallbackRoot,
      hy3dBinaryPath: "",
      hy3dWeightsDir: "",
      sdServerBinaryPath: "",
      sdServerEndpoint: "",
      h3NcnnBinaryPath: "",
      unlimitedSvgEndpoint: "",
    };
  }

  let storageConfig = loadStorageConfig();

  function persistStorageConfig() {
    try {
      fs.mkdirSync(effectiveStateDir, { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify(storageConfig, null, 2), "utf8");
    } catch {
      // non-fatal
    }
  }

  function effectiveHy3dWeightsDir() {
    return (
      storageConfig.hy3dWeightsDir ||
      path.join(storageConfig.modelsRoot, "hunyuan3d-mlx")
    );
  }

  const hy3dManager =
    injectedHy3dManager ||
    createHy3dSwiftManager({
      userDataDir: effectiveStateDir,
      resourcesPath,
      env: {
        ...env,
        VOO_HY3D_WEIGHTS_DIR: effectiveHy3dWeightsDir(),
      },
      platform,
      arch,
    });

  if (!injectedHy3dManager) {
    hy3dManager.setConfig({
      binaryPath: storageConfig.hy3dBinaryPath,
      weightsDir: effectiveHy3dWeightsDir(),
    });
  }

  function getBundledAssetSearchDirs() {
    if (Array.isArray(bundledAssetsDirs)) return bundledAssetsDirs;
    const dirs = [];
    const envBundled = sanitizePath(env.VOO_LOCAL_ENGINE_BUNDLED_ASSETS);
    if (envBundled) dirs.push(envBundled);
    dirs.push(
      path.join(repoRoot, "vendor", "client-models"),
      path.join(repoRoot, "vendor", "desktop-models"),
      path.join(repoRoot, "public", "models"),
      path.join(repoRoot, "dist", "models"),
    );
    if (resourcesPath) {
      dirs.push(path.join(resourcesPath, "models"));
      dirs.push(path.join(resourcesPath, "assets"));
    }
    return dirs;
  }

  /**
   * Resolves a lightweight asset filename from managed modelsRoot first,
   * then from bundled installer/repo directories.
   */
  function resolveAssetFile(filename) {
    if (!isValidAssetFilename(filename)) return null;
    const candidates = [
      { dir: path.join(storageConfig.modelsRoot, "assets"), source: "managed" },
      { dir: storageConfig.modelsRoot, source: "managed" },
      ...getBundledAssetSearchDirs().map((dir) => ({ dir, source: "bundled" })),
    ];
    for (const candidate of candidates) {
      if (!candidate.dir) continue;
      const fullPath = path.resolve(candidate.dir, filename);
      if (path.dirname(fullPath) !== path.resolve(candidate.dir)) continue;
      if (isFileSafe(fullPath)) {
        const stat = fs.statSync(fullPath);
        if (stat.size > 0) {
          return {
            path: fullPath,
            sizeBytes: stat.size,
            mtimeMs: stat.mtimeMs,
            source: candidate.source,
          };
        }
      }
    }
    return null;
  }

  // ---- Download Manager (HTTP Range resume + SHA-256 + SSE progress) ----
  const downloads = new Map(); // modelId -> state
  const downloadListeners = new Map(); // modelId -> Set<(state) => void>

  function notifyDownloadListeners(modelId, state) {
    const listeners = downloadListeners.get(modelId);
    if (!listeners) return;
    const snapshot = publicDownloadState(state);
    for (const fn of listeners) {
      try {
        fn(snapshot);
      } catch {
        // ignore listener errors
      }
    }
  }

  function publicDownloadState(state) {
    if (!state) return null;
    return {
      modelId: state.modelId,
      status: state.status,
      percent: state.percent,
      downloadedBytes: state.downloadedBytes,
      totalBytes: state.totalBytes,
      resumedFromBytes: state.resumedFromBytes,
      currentFile: state.currentFile ?? null,
      error: state.error ?? null,
      retryable: state.retryable === true,
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
      completedAt: state.completedAt ?? null,
    };
  }

  async function downloadSingleFileWithResume({
    url,
    destPath,
    expectedSha256,
    signal,
    onProgress,
    baseDownloaded = 0,
    overallTotal = 0,
    restartOnInvalidPart = true,
  }) {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const partPath = `${destPath}.part`;
    const retryFromScratch = () =>
      downloadSingleFileWithResume({
        url,
        destPath,
        expectedSha256,
        signal,
        onProgress,
        baseDownloaded,
        overallTotal,
        restartOnInvalidPart: false,
      });

    let existingBytes = 0;
    if (isFileSafe(partPath)) {
      existingBytes = fs.statSync(partPath).size;
    }

    const headers = {};
    if (existingBytes > 0) {
      headers.Range = `bytes=${existingBytes}-`;
    }

    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal,
    });

    if (response.status === 416 && existingBytes > 0) {
      // The server says the .part is already at/over the end of the file.
      if (expectedSha256) {
        const digest = await computeFileSha256(partPath);
        if (digest === expectedSha256.toLowerCase()) {
          fs.renameSync(partPath, destPath);
          return { bytes: existingBytes, resumedFromBytes: existingBytes };
        }
      }
      // No hash to trust, or it does not match: never promote a corrupt .part.
      fs.rmSync(partPath, { force: true });
      if (restartOnInvalidPart) return retryFromScratch();
      throw Object.assign(new Error("checksum_mismatch"), {
        code: "checksum_mismatch",
        expected: expectedSha256 ?? null,
        actual: null,
      });
    }

    if (!response.ok && response.status !== 206) {
      throw Object.assign(new Error(`http_${response.status}`), {
        code: "download_http_error",
        status: response.status,
      });
    }

    const isPartial = response.status === 206 && existingBytes > 0;
    if (isPartial) {
      // A .part longer than the real file cannot be a valid prefix.
      const rangeTotal =
        Number(/\/(\d+)\s*$/.exec(response.headers.get("content-range") || "")?.[1]) || 0;
      if (rangeTotal && existingBytes > rangeTotal) {
        fs.rmSync(partPath, { force: true });
        if (restartOnInvalidPart) return retryFromScratch();
        throw Object.assign(new Error("download_part_invalid"), {
          code: "download_part_invalid",
        });
      }
    }
    const resumedFrom = isPartial ? existingBytes : 0;
    const contentLength = Number(response.headers.get("content-length")) || 0;
    const fileTotal = isPartial ? existingBytes + contentLength : contentLength;
    const totalBytes = Math.max(overallTotal, baseDownloaded + fileTotal);

    const writeStream = fs.createWriteStream(partPath, {
      flags: isPartial ? "a" : "w",
    });

    let fileDownloaded = resumedFrom;
    try {
      if (response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        for (;;) {
          if (signal?.aborted) throw signal.reason || new Error("cancelled");
          const { done, value } = await reader.read();
          if (done) break;
          const buf = Buffer.from(value);
          if (!writeStream.write(buf)) {
            await new Promise((resolve) => writeStream.once("drain", resolve));
          }
          fileDownloaded += buf.length;
          onProgress({
            downloadedBytes: baseDownloaded + fileDownloaded,
            totalBytes,
            resumedFromBytes: resumedFrom,
          });
        }
      } else {
        const arrayBuf = await response.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        writeStream.write(buf);
        fileDownloaded += buf.length;
        onProgress({
          downloadedBytes: baseDownloaded + fileDownloaded,
          totalBytes,
          resumedFromBytes: resumedFrom,
        });
      }
      await new Promise((resolve, reject) => {
        writeStream.once("error", reject);
        writeStream.end(resolve);
      });
    } catch (error) {
      writeStream.destroy();
      // A user cancel keeps the .part so a later Download resumes from it;
      // only a truncated upstream response is discarded.
      if (!signal?.aborted && fileTotal > 0 && fileDownloaded < fileTotal) {
        fs.rmSync(partPath, { force: true });
        fs.rmSync(destPath, { force: true });
        throw Object.assign(
          new Error(
            `download_incomplete: expected ${fileTotal} bytes for ${path.basename(destPath)}, received ${fileDownloaded}. The partial file was removed; retry the download.`,
          ),
          {
            code: "download_incomplete",
            expectedBytes: fileTotal,
            actualBytes: fileDownloaded,
          },
        );
      }
      throw error;
    }

    // A response that ends cleanly but short of its declared length is just as
    // truncated as one that errors mid-stream.
    if (fileTotal > 0 && fileDownloaded < fileTotal) {
      fs.rmSync(partPath, { force: true });
      fs.rmSync(destPath, { force: true });
      throw Object.assign(
        new Error(
          `download_incomplete: expected ${fileTotal} bytes for ${path.basename(destPath)}, received ${fileDownloaded}. The partial file was removed; retry the download.`,
        ),
        { code: "download_incomplete", expectedBytes: fileTotal, actualBytes: fileDownloaded },
      );
    }

    if (expectedSha256) {
      const actualSha256 = await computeFileSha256(partPath);
      if (actualSha256 !== expectedSha256.toLowerCase()) {
        fs.rmSync(partPath, { force: true });
        throw Object.assign(new Error("checksum_mismatch"), {
          code: "checksum_mismatch",
          expected: expectedSha256,
          actual: actualSha256,
        });
      }
    }

    fs.renameSync(partPath, destPath);
    return { bytes: fileDownloaded, resumedFromBytes: resumedFrom };
  }

  function resolveModelDownloadPlan(model, options = {}) {
    const requestedHfEndpoint =
      typeof options.hfEndpoint === "string"
        ? options.hfEndpoint.trim().replace(/\/+$/, "")
        : "";
    const hfBase = VOO_HF_ALLOWED_ENDPOINTS.includes(requestedHfEndpoint)
      ? requestedHfEndpoint
      : (env.HF_ENDPOINT || VOO_HF_HUB_ORIGIN).replace(/\/+$/, "");
    const customUrl =
      allowCustomSourceUrls && typeof options.sourceUrl === "string" && options.sourceUrl.trim()
        ? options.sourceUrl.trim()
        : null;
    const customSha =
      allowCustomSourceUrls && typeof options.expectedSha256 === "string" && options.expectedSha256.trim()
        ? options.expectedSha256.trim()
        : null;

    if (model.filename && (customUrl || model.sourceUrl)) {
      const destDir =
        model.tier === "bundled" || model.runtime === "onnx-asset"
          ? path.join(storageConfig.modelsRoot, "assets")
          : path.join(storageConfig.modelsRoot, model.subdir || model.id);
      const steps = [
        {
          name: model.filename,
          url: customUrl || resolveHuggingFaceUrl(model.sourceUrl, hfBase),
          destPath: path.join(destDir, model.filename),
          sha256: customSha ?? model.sha256 ?? null,
        },
      ];
      if (!customUrl && Array.isArray(model.companionFiles)) {
        for (const cf of model.companionFiles) {
          if (cf?.filename && cf?.sourceUrl) {
            steps.push({
              name: cf.filename,
              url: resolveHuggingFaceUrl(cf.sourceUrl, hfBase),
              destPath: path.join(destDir, cf.filename),
              sha256: cf.sha256 ?? null,
            });
          }
        }
      }
      return steps;
    }

    if (model.repo && Array.isArray(model.files) && model.files.length > 0) {
      const destDir = path.join(storageConfig.modelsRoot, model.subdir || model.id);
      return model.files.map((file) => ({
        name: file,
        url: customUrl && model.files.length === 1
          ? customUrl
          : `${hfBase}/${model.repo}/resolve/main/${file}`,
        destPath: path.join(destDir, file),
        sha256: customSha && model.files.length === 1 ? customSha : null,
      }));
    }

    if (customUrl) {
      const destDir = path.join(storageConfig.modelsRoot, model.subdir || model.id);
      const filename = model.filename || `${model.id}.bin`;
      return [
        {
          name: filename,
          url: customUrl,
          destPath: path.join(destDir, filename),
          sha256: customSha ?? model.sha256 ?? null,
        },
      ];
    }

    return null;
  }

  const readAvailableDiskBytes = () =>
    availableDiskBytesImpl
      ? availableDiskBytesImpl(storageConfig.modelsRoot)
      : (diskSpaceSnapshot(storageConfig.modelsRoot)?.freeBytes ?? null);

  function startModelInstall(modelId, options = {}) {
    const model = getCatalogModelById(modelId);
    if (!model) {
      return { ok: false, statusCode: 404, error: "unknown_model" };
    }

    const existing = downloads.get(modelId);
    if (existing && existing.status === "downloading") {
      return { ok: true, alreadyRunning: true, download: publicDownloadState(existing) };
    }

    const plan = resolveModelDownloadPlan(model, options);
    if (!plan || plan.length === 0) {
      return {
        ok: false,
        statusCode: 400,
        error: "source_url_not_configured",
        detail: `Model ${modelId} requires a configured download source or manual placement under ${path.join(storageConfig.modelsRoot, model.subdir || model.id)}.`,
      };
    }

    // Refuse before writing anything when the models disk cannot hold the
    // download plus its margin. Unknown free space is allowed (best effort).
    const requiredBytes = Number(model.expectedBytes) || 0;
    const freeBytes = readAvailableDiskBytes();
    const space = diskSpaceVerdict({ freeBytes, requiredBytes });
    if (!space.ok) {
      const gb = (bytes) => `${(Number(bytes) / 1e9).toFixed(1)} GB`;
      return {
        ok: false,
        statusCode: 507,
        error: "insufficient_disk_space",
        detail: `Downloading ${model.name || modelId} needs about ${gb(space.neededBytes)} free, but only ${gb(space.freeBytes)} is available on the models disk. Free space or pick a smaller model.`,
        requiredBytes,
        freeBytes: space.freeBytes,
        neededBytes: space.neededBytes,
      };
    }

    // Auto-provision the matching local inference runtime (sd-server / llama-server / h3-ncnn-vulkan)
    // in the background if missing, so users never have to install runtimes manually.
    if (options.autoInstallRuntime !== false) {
      const requiredRuntimeId =
        model.runtime === "sd-server"
          ? "sd-server"
          : model.runtime === "llama-server" || model.runtime === "unlimited-svg"
            ? "llama-server"
            : model.runtime === "h3-ncnn-vulkan"
              ? "h3-ncnn-vulkan"
              : null;
      if (requiredRuntimeId && !getRuntimeBinaryPath(requiredRuntimeId)) {
        startRuntimeInstall(requiredRuntimeId, options);
      }
    }

    const controller = new AbortController();
    const state = {
      modelId,
      status: "downloading",
      percent: 0,
      downloadedBytes: 0,
      totalBytes: model.expectedBytes || 0,
      resumedFromBytes: 0,
      currentFile: plan[0].name,
      error: null,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: null,
      controller,
      partPaths: plan.map((step) => `${step.destPath}.part`),
      pauseRequested: false,
      discardPart: false,
    };
    downloads.set(modelId, state);
    notifyDownloadListeners(modelId, state);

    (async () => {
      let baseDownloaded = 0;
      try {
        for (const step of plan) {
          if (controller.signal.aborted) throw new Error("cancelled");
          state.currentFile = step.name;
          state.updatedAt = Date.now();
          notifyDownloadListeners(modelId, state);

          const res = await downloadSingleFileWithResume({
            url: step.url,
            destPath: step.destPath,
            expectedSha256: step.sha256,
            signal: controller.signal,
            baseDownloaded,
            overallTotal: state.totalBytes,
            onProgress: ({ downloadedBytes, totalBytes, resumedFromBytes }) => {
              state.downloadedBytes = downloadedBytes;
              state.totalBytes = totalBytes || state.totalBytes;
              state.resumedFromBytes = Math.max(state.resumedFromBytes, resumedFromBytes);
              state.percent =
                state.totalBytes > 0
                  ? Math.min(99, Math.round((downloadedBytes / state.totalBytes) * 100))
                  : 0;
              state.updatedAt = Date.now();
              notifyDownloadListeners(modelId, state);
            },
          });
          baseDownloaded += res.bytes;
        }
        // A GGUF can be the right length and still be corrupt: read the header
        // and tensor table before calling the model installed.
        for (const step of plan) {
          if (!step.destPath.toLowerCase().endsWith(".gguf")) continue;
          const integrity = validateGgufFile(step.destPath);
          if (!integrity.ok) {
            fs.rmSync(step.destPath, { force: true });
            throw Object.assign(
              new Error(
                `download_corrupt: ${path.basename(step.destPath)} failed GGUF integrity check (${integrity.message}). The file was removed; retry the download.`,
              ),
              { code: "download_corrupt", retryable: true },
            );
          }
        }
        state.status = "completed";
        state.percent = 100;
        state.downloadedBytes = baseDownloaded;
        state.totalBytes = Math.max(state.totalBytes, baseDownloaded);
        state.completedAt = Date.now();
        state.updatedAt = Date.now();
        notifyDownloadListeners(modelId, state);
      } catch (error) {
        if (controller.signal.aborted || error?.message === "cancelled") {
          state.status = state.pauseRequested ? "paused" : "cancelled";
          state.error = state.pauseRequested ? null : "cancelled";
          if (state.discardPart) {
            for (const partPath of state.partPaths || []) {
              fs.rmSync(partPath, { force: true });
            }
          }
        } else {
          state.status = "failed";
          state.error =
            ["download_incomplete", "download_corrupt"].includes(error?.code)
              ? error.message
              : error?.code || error?.message || "download_failed";
          state.retryable = true;
        }
        state.updatedAt = Date.now();
        notifyDownloadListeners(modelId, state);
      }
    })();

    return { ok: true, download: publicDownloadState(state) };
  }

  function cancelModelInstall(modelId) {
    const state = downloads.get(modelId);
    if (!state || state.status !== "downloading") {
      return { ok: false, error: "no_active_download" };
    }
    state.discardPart = true;
    state.controller.abort();
    state.status = "cancelled";
    state.error = "cancelled";
    state.updatedAt = Date.now();
    notifyDownloadListeners(modelId, state);
    return { ok: true, download: publicDownloadState(state) };
  }

  function pauseModelInstall(modelId) {
    const state = downloads.get(modelId);
    if (!state || state.status !== "downloading") {
      return { ok: false, error: "no_active_download" };
    }
    state.pauseRequested = true;
    state.controller.abort();
    state.updatedAt = Date.now();
    notifyDownloadListeners(modelId, state);
    return { ok: true, download: publicDownloadState(state) };
  }

  function removeInstalledModel(modelId) {
    const model = getCatalogModelById(modelId);
    if (!model) return { ok: false, statusCode: 404, error: "unknown_model" };

    const active = downloads.get(modelId);
    if (active && active.status === "downloading") {
      active.controller.abort();
      active.status = "cancelled";
    }
    downloads.delete(modelId);

    const targets = [];
    if (model.filename) {
      targets.push(path.join(storageConfig.modelsRoot, "assets", model.filename));
      targets.push(path.join(storageConfig.modelsRoot, "assets", `${model.filename}.part`));
      targets.push(path.join(storageConfig.modelsRoot, model.filename));
      targets.push(path.join(storageConfig.modelsRoot, `${model.filename}.part`));
    }
    if (model.subdir && model.subdir !== "assets") {
      targets.push(path.join(storageConfig.modelsRoot, model.subdir));
    }

    let removed = false;
    for (const target of targets) {
      if (!isWithinDir(storageConfig.modelsRoot, target)) continue;
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
        removed = true;
      }
    }

    return { ok: true, removed, modelId };
  }

  // ---- Unified Single-Queue Job Scheduler + Idle LRU Model Unload ----
  const jobs = new Map(); // jobId -> job record
  const jobQueue = [];
  let activeJob = null;
  let completedJobsCount = 0;

  // One heavy GPU task at a time across LLM chat, image, vector and queued jobs.
  const gpuLease = createGpuLeaseScheduler({
    log: (entry) => console.info(JSON.stringify(entry)),
  });

  // Never start heavy work on a nearly full card: wait for room and let
  // /queue explain why, instead of an OOM that can take the engine down.
  // Tests and embedders can inject the VRAM reading so the queue is not
  // gated on the host GPU's momentary free memory.
  const gpuMemory = injectedGpuMemoryMonitor ?? createGpuMemoryMonitor({
    execFileImpl: execFile,
    reserveMiB: Number(process.env.VOO_GPU_RESERVE_MIB) || undefined,
    lowMiB: Number(process.env.VOO_GPU_LOW_MIB) || undefined,
  });

  function gpuCancelled() {
    return Object.assign(new Error("gpuLeaseCancelled"), { code: "gpuLeaseCancelled" });
  }

  async function waitForGpuMemory(signal, kind) {
    let waiting = false;
    for (;;) {
      if (signal?.aborted) throw signal.reason ?? gpuCancelled();
      const reading = await gpuMemory.read();
      if (!shouldWaitForGpuMemory(reading)) {
        if (waiting) {
          console.info(JSON.stringify({ event: "gpu_memory_resumed", kind, freeMiB: reading.freeMiB ?? null }));
        }
        return reading;
      }
      if (!waiting) {
        waiting = true;
        console.info(JSON.stringify({ event: "gpu_memory_wait", kind, freeMiB: reading.freeMiB, reserveMiB: reading.reserveMiB }));
      }
      await new Promise((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer);
          reject(signal.reason ?? gpuCancelled());
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }, 2000);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
      gpuMemory.invalidate();
    }
  }


  // Tracks active/warm models in memory for LRU eviction & idle unload
  const loadedModels = new Map(); // key -> { modelId, capability, estimatedBytes, loadedAt, lastUsedAt, unload }

  async function terminateRuntimeChild(child) {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        clearTimeout(hardTimer);
        child.off?.("exit", done);
        child.off?.("close", done);
        resolve();
      };
      child.once?.("exit", done);
      child.once?.("close", done);
      const killTimer = setTimeout(() => {
        if (settled || child.exitCode !== null) return;
        try {
          child.kill("SIGKILL");
        } catch {
          done();
        }
      }, 2500);
      const hardTimer = setTimeout(done, 4000);
      try {
        if (!child.killed) child.kill("SIGTERM");
        else if (child.exitCode !== null) done();
      } catch {
        done();
      }
    });
    // Windows WDDM / Vulkan drivers take a brief moment after process exit to release 20+ GB VRAM page tables.
    if (platform === "win32") {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }

  async function touchLoadedModel({ modelId, capability, estimatedBytes = 0, unload = null }) {
    const key = `${capability}:${modelId}`;
    const now = Date.now();
    // Evict and await other heavy models before loading a new heavy model so GPU VRAM is genuinely freed
    // (prevents Windows WDDM from spilling sd-server or llama-server into slow PCIe shared system memory).
    const evictions = [];
    for (const [existingKey, entry] of loadedModels.entries()) {
      if (existingKey !== key) {
        loadedModels.delete(existingKey);
        if (typeof entry.unload === "function") {
          evictions.push(
            Promise.resolve()
              .then(() => entry.unload())
              .catch(() => {}),
          );
        }
      }
    }
    if (evictions.length > 0) {
      await Promise.all(evictions);
    }
    loadedModels.set(key, {
      modelId,
      capability,
      estimatedBytes,
      loadedAt: loadedModels.get(key)?.loadedAt ?? now,
      lastUsedAt: now,
      unload,
    });
  }

  const runtimeDownloads = new Map(); // runtimeId -> { status, percent, downloadedBytes, totalBytes, error, updatedAt }

  function getRuntimeBinaryPath(runtimeId) {
    if (runtimeId === "sd-server") {
      return findSdServerBinary(env, storageConfig.sdServerBinaryPath, storageConfig.modelsRoot);
    }
    if (runtimeId === "llama-server") {
      return findLlamaServerBinary(env, storageConfig.llamaServerBinaryPath, storageConfig.modelsRoot);
    }
    if (runtimeId === "h3-ncnn-vulkan") {
      return findH3NcnnBinary(env, storageConfig.h3NcnnBinaryPath, storageConfig.modelsRoot);
    }
    return null;
  }

  function getRuntimesSnapshot() {
    const runtimeBaseUrl = env.VOO_RUNTIME_BASE_URL || "";
    return VOO_LOCAL_RUNTIMES.map((rt) => {
      const binaryPath = getRuntimeBinaryPath(rt.id);
      const dl = runtimeDownloads.get(rt.id) ?? null;
      const archive = resolveRuntimeArchiveForPlatform(rt.id, platform, arch, runtimeBaseUrl);
      return {
        id: rt.id,
        name: rt.name,
        version: rt.version,
        capabilities: [...rt.capabilities],
        installed: Boolean(binaryPath),
        binaryPath,
        supported: Boolean(archive),
        archiveUrl: archive?.url ?? null,
        expectedBytes: archive?.expectedBytes ?? null,
        status:
          dl?.status === "downloading" || dl?.status === "extracting"
            ? dl.status
            : binaryPath
              ? "ready"
              : archive
                ? "downloadable"
                : "unsupported",
        percent: dl?.percent ?? (binaryPath ? 100 : 0),
        error: dl?.error ?? null,
      };
    });
  }

  function startRuntimeInstall(runtimeId, options = {}) {
    const rt = getLocalRuntimeById(runtimeId);
    if (!rt) {
      return { ok: false, statusCode: 404, error: "unknown_runtime" };
    }
    const existingBin = getRuntimeBinaryPath(runtimeId);
    if (existingBin && !options.force) {
      return {
        ok: true,
        alreadyInstalled: true,
        runtimeId,
        binaryPath: existingBin,
        status: "ready",
      };
    }
    const active = runtimeDownloads.get(runtimeId);
    if (active && (active.status === "downloading" || active.status === "extracting")) {
      return { ok: true, alreadyRunning: true, runtimeId, status: active.status, percent: active.percent };
    }

    const runtimeBaseUrl =
      (typeof options.runtimeBaseUrl === "string" && options.runtimeBaseUrl.trim()) ||
      env.VOO_RUNTIME_BASE_URL ||
      "";
    const archive = resolveRuntimeArchiveForPlatform(runtimeId, platform, arch, runtimeBaseUrl);
    if (!archive) {
      return {
        ok: false,
        statusCode: 400,
        error: "unsupported_platform",
        detail: `No prebuilt ${runtimeId} archive for ${platform}-${arch}.`,
      };
    }

    const controller = new AbortController();
    const state = {
      status: "downloading",
      percent: 0,
      downloadedBytes: 0,
      totalBytes: archive.expectedBytes || 0,
      error: null,
      controller,
      updatedAt: Date.now(),
    };
    runtimeDownloads.set(runtimeId, state);

    (async () => {
      const dlDir = path.join(storageConfig.modelsRoot, "bin", "_downloads");
      const archivePath = path.join(dlDir, archive.filename);
      const destDir = path.join(storageConfig.modelsRoot, "bin", rt.subDir);
      try {
        await downloadSingleFileWithResume({
          url: archive.url,
          destPath: archivePath,
          expectedSha256: null,
          signal: controller.signal,
          baseDownloaded: 0,
          overallTotal: state.totalBytes,
          onProgress: ({ downloadedBytes, totalBytes }) => {
            state.downloadedBytes = downloadedBytes;
            state.totalBytes = totalBytes || state.totalBytes;
            state.percent =
              state.totalBytes > 0
                ? Math.min(95, Math.round((downloadedBytes / state.totalBytes) * 95))
                : 0;
            state.updatedAt = Date.now();
          },
        });
        state.status = "extracting";
        state.percent = 96;
        state.updatedAt = Date.now();
        await extractArchiveToDir(archivePath, destDir, archive.format, rt.binaryName);
        fs.rmSync(archivePath, { force: true });
        state.status = "ready";
        state.percent = 100;
        state.updatedAt = Date.now();
      } catch (error) {
        state.status = "failed";
        state.error = error?.code || error?.message || "runtime_install_failed";
        state.updatedAt = Date.now();
      }
    })();

    return { ok: true, runtimeId, status: "downloading", percent: 0 };
  }

  let unlimitedSvgRuntime = {
    child: null,
    endpoint: null,
    starting: null,
  };

  async function stopUnlimitedSvgRuntime() {
    const child = unlimitedSvgRuntime.child;
    unlimitedSvgRuntime = { child: null, endpoint: null, starting: null };
    await terminateRuntimeChild(child);
  }

  let sdServerRuntime = {
    child: null,
    endpoint: null,
    modelId: null,
    starting: null,
  };

  async function stopSdServerRuntime() {
    const child = sdServerRuntime.child;
    sdServerRuntime = { child: null, endpoint: null, modelId: null, starting: null };
    await terminateRuntimeChild(child);
  }

  async function ensureSdServerUpstream(requestedModelId = "") {
    const external = storageConfig.sdServerEndpoint || env.VOO_SD_SERVER_ENDPOINT || "";
    if (external) return external.replace(/\/+$/, "");

    const files = findInstalledSdModelFiles(storageConfig.modelsRoot, requestedModelId);
    if (!files) {
      const err = new Error(
        "No local image model weights are installed in VOO Local Engine.",
      );
      err.statusCode = 503;
      err.code = "localEngine.modelNotInstalled";
      throw err;
    }

    if (
      sdServerRuntime.endpoint &&
      sdServerRuntime.child &&
      !sdServerRuntime.child.killed &&
      sdServerRuntime.modelId === files.modelId
    ) {
      await touchLoadedModel({
        modelId: files.modelId,
        capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
        estimatedBytes: 6_000_000_000,
        unload: () => stopSdServerRuntime(),
      });
      return sdServerRuntime.endpoint;
    }

    if (sdServerRuntime.starting) {
      return sdServerRuntime.starting;
    }

    const startPromise = (async () => {
      await stopSdServerRuntime();
      const sdBinary = findSdServerBinary(
        env,
        storageConfig.sdServerBinaryPath,
        storageConfig.modelsRoot,
      );
      if (!sdBinary) {
        const err = new Error(
          "sd-server runtime is not installed. Call POST /runtimes/sd-server/install to provision it automatically.",
        );
        err.statusCode = 503;
        err.code = "localEngine.runtimeNotInstalled";
        throw err;
      }

      await touchLoadedModel({
        modelId: files.modelId,
        capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
        estimatedBytes: 6_000_000_000,
        unload: () => stopSdServerRuntime(),
      });

      const port = await pickEphemeralPort();
      const endpoint = `http://127.0.0.1:${port}`;
      const args = [
        "--listen-ip",
        "127.0.0.1",
        "--listen-port",
        String(port),
      ];
      if (files.isDiffusionSplit) {
        args.push(
          "--diffusion-model",
          files.mainPath,
          "--vae",
          files.vaePath,
          "--llm",
          files.llmPath,
        );
        if (files.llmVisionPath) {
          args.push("--llm_vision", files.llmVisionPath);
        }
        args.push(
          "--flash-attn",
          "off,diffusion=on",
          "--vae-tiling",
        );
      } else {
        args.push("-m", files.mainPath, "--vae-tiling");
      }
      args.push(...sdServerSamplingArgsForModel(files));
      const loraDir = sdServerLoraDir(storageConfig.modelsRoot);
      if (loraDir) {
        try {
          fs.mkdirSync(loraDir, { recursive: true });
          args.push("--lora-model-dir", loraDir);
        } catch {
          // A read-only or unavailable models folder just means no LoRAs.
        }
      }

      const child = spawnImpl(sdBinary, args, {
        stdio: "ignore",
        windowsHide: true,
      });
      sdServerRuntime.child = child;
      sdServerRuntime.modelId = files.modelId;
      child.once("exit", () => {
        if (sdServerRuntime.child === child) {
          sdServerRuntime = { child: null, endpoint: null, modelId: null, starting: null };
        }
      });

      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.killed) {
          const err = new Error("sd-server exited before becoming ready.");
          err.statusCode = 503;
          err.code = "localEngine.runtimeExited";
          throw err;
        }
        try {
          const probe = await fetchImpl(`${endpoint}/v1/models`, {
            signal: AbortSignal.timeout(1500),
          });
          if (probe.ok) {
            sdServerRuntime.endpoint = endpoint;
            sdServerRuntime.starting = null;
            return endpoint;
          }
        } catch {
          // still booting
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      await stopSdServerRuntime();
      const err = new Error("Timed out waiting for sd-server to start.");
      err.statusCode = 504;
      err.code = "localEngine.runtimeTimeout";
      throw err;
    })();

    sdServerRuntime.starting = startPromise;
    try {
      return await startPromise;
    } catch (error) {
      if (sdServerRuntime.starting === startPromise) {
        sdServerRuntime.starting = null;
      }
      throw error;
    }
  }

  let llamaLlmRuntime = {
    child: null,
    endpoint: null,
    modelId: null,
    starting: null,
  };

  async function stopLlamaLlmRuntime() {
    const child = llamaLlmRuntime.child;
    const modelId = llamaLlmRuntime.modelId;
    llamaLlmRuntime = { child: null, endpoint: null, modelId: null, starting: null };
    // The registry must not keep claiming this model is loaded once its
    // runtime is gone, or the idle sweep and /models report a phantom entry.
    if (modelId) loadedModels.delete(`${VOO_LOCAL_CAPABILITY_ID.LLM}:${modelId}`);
    await terminateRuntimeChild(child);
  }

  async function ensureLlamaLlmUpstream(requestedModelId = "") {
    const external = storageConfig.llamaServerEndpoint || env.VOO_LLAMA_SERVER_ENDPOINT || "";
    if (external) return external.replace(/\/+$/, "");

    const found = findInstalledLlmModelFile(storageConfig.modelsRoot, requestedModelId);
    if (found?.substitutedFrom) {
      console.warn(
        `[voo-local-engine] ${found.substitutedFrom} does not fit in memory; using ${found.modelId} (${(found.sizeBytes / 1e9).toFixed(1)} GB).`,
      );
    }
    if (!found) {
      const err = new Error("No local LLM GGUF weights are installed in VOO Local Engine.");
      err.statusCode = 503;
      err.code = "localEngine.modelNotInstalled";
      throw err;
    }

    if (
      llamaLlmRuntime.endpoint &&
      llamaLlmRuntime.child &&
      !llamaLlmRuntime.child.killed &&
      llamaLlmRuntime.modelId === found.modelId
    ) {
      await touchLoadedModel({
        modelId: found.modelId,
        capability: VOO_LOCAL_CAPABILITY_ID.LLM,
        estimatedBytes: 22_000_000_000,
        unload: () => stopLlamaLlmRuntime(),
      });
      return llamaLlmRuntime.endpoint;
    }

    if (llamaLlmRuntime.starting) {
      return llamaLlmRuntime.starting;
    }

    const startPromise = (async () => {
      await stopLlamaLlmRuntime();
      const llamaBinary = findLlamaServerBinary(
        env,
        storageConfig.llamaServerBinaryPath,
        storageConfig.modelsRoot,
      );
      if (!llamaBinary) {
        const err = new Error(
          "llama-server runtime is not installed. Call POST /runtimes/llama-server/install to provision it automatically.",
        );
        err.statusCode = 503;
        err.code = "localEngine.runtimeNotInstalled";
        throw err;
      }

      await touchLoadedModel({
        modelId: found.modelId,
        capability: VOO_LOCAL_CAPABILITY_ID.LLM,
        estimatedBytes: 22_000_000_000,
        unload: () => stopLlamaLlmRuntime(),
      });

      const port = await pickEphemeralPort();
      const endpoint = `http://127.0.0.1:${port}`;
      // Bound the offload so the production reserve survives the load and the
      // inference that follows it. Without a target, --fit leaves ~1 GiB, which
      // is below the 1536 MiB reserve and makes the chat memory gate block on
      // the model it just loaded.
      const gpuReading = await gpuMemory.read();
      const reserveMiB = Number(gpuReading?.reserveMiB) || DEFAULT_GPU_RESERVE_MIB;
      const fitTargetMiB = reserveMiB + LLAMA_GPU_INFERENCE_HEADROOM_MIB;
      const args = [
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "-m",
        found.modelPath,
        "--fit",
        "on",
        "--fit-target",
        String(fitTargetMiB),
        "--ctx-size",
        String(LOCAL_LLM_CONTEXT_SIZE),
        // One chat runs at a time (the GPU lease serializes the route), so one
        // slot keeps the KV cache at the size the contract estimates instead
        // of multiplying it by the default slot count.
        "--parallel",
        "1",
        "--flash-attn",
        "on",
        "--cache-type-k",
        "q8_0",
        "--cache-type-v",
        "q8_0",
        "--jinja",
      ];
      if (found.mmprojPath) {
        args.push("--mmproj", found.mmprojPath);
      }

      const child = spawnImpl(llamaBinary, args, {
        stdio: "ignore",
        windowsHide: true,
      });
      llamaLlmRuntime.child = child;
      llamaLlmRuntime.modelId = found.modelId;
      child.once("exit", () => {
        if (llamaLlmRuntime.child === child) {
          llamaLlmRuntime = { child: null, endpoint: null, modelId: null, starting: null };
        }
      });

      const startTimeoutMs = llamaServerStartTimeoutMs(env);
      const deadline = Date.now() + startTimeoutMs;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.killed) {
          const err = new Error("llama-server exited before becoming ready.");
          err.statusCode = 503;
          err.code = "localEngine.runtimeExited";
          throw err;
        }
        try {
          const probe = await fetchImpl(`${endpoint}/health`, {
            signal: AbortSignal.timeout(1500),
          });
          if (probe.ok) {
            llamaLlmRuntime.endpoint = endpoint;
            llamaLlmRuntime.starting = null;
            return endpoint;
          }
        } catch {
          // still booting
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      await stopLlamaLlmRuntime();
      const err = new Error(
        llamaStartTimeoutMessage({
          modelId: found.modelId,
          modelBytes: found.sizeBytes,
          totalMemoryBytes: os.totalmem(),
          timeoutMs: startTimeoutMs,
        }),
      );
      err.statusCode = 503;
      err.code = "localEngine.runtimeTimeout";
      throw err;
    })();

    llamaLlmRuntime.starting = startPromise;
    try {
      return await startPromise;
    } catch (error) {
      if (llamaLlmRuntime.starting === startPromise) {
        llamaLlmRuntime.starting = null;
      }
      throw error;
    }
  }

  async function ensureUnlimitedSvgUpstream() {
    const external = storageConfig.unlimitedSvgEndpoint || env.VOO_UNLIMITED_SVG_ENDPOINT || "";
    if (external) return external.replace(/\/+$/, "");

    if (unlimitedSvgRuntime.endpoint && unlimitedSvgRuntime.child && !unlimitedSvgRuntime.child.killed) {
      await touchLoadedModel({
        modelId: "unlimited-svg",
        capability: VOO_LOCAL_CAPABILITY_ID.VECTORIZE,
        estimatedBytes: 3_950_000_000,
        unload: () => stopUnlimitedSvgRuntime(),
      });
      return unlimitedSvgRuntime.endpoint;
    }

    if (unlimitedSvgRuntime.starting) {
      return unlimitedSvgRuntime.starting;
    }

    const startPromise = (async () => {
      const llamaBinary = findLlamaServerBinary(env, storageConfig.llamaServerBinaryPath, storageConfig.modelsRoot);
      if (!llamaBinary) {
        const err = new Error("llama-server binary not found for Unlimited-SVG.");
        err.statusCode = 503;
        err.code = "localEngine.runtimeUnavailable";
        throw err;
      }
      const files = findUnlimitedSvgFiles(storageConfig.modelsRoot);
      if (!files) {
        const err = new Error("Unlimited-SVG GGUF weights are not installed in the local engine.");
        err.statusCode = 503;
        err.code = "localEngine.modelNotInstalled";
        throw err;
      }

      await touchLoadedModel({
        modelId: "unlimited-svg",
        capability: VOO_LOCAL_CAPABILITY_ID.VECTORIZE,
        estimatedBytes: 3_950_000_000,
        unload: () => stopUnlimitedSvgRuntime(),
      });

      const port = await pickEphemeralPort();
      const endpoint = `http://127.0.0.1:${port}`;
      const args = [
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "-m",
        files.modelPath,
        "-ngl",
        "99",
        "--ctx-size",
        String(LOCAL_LLM_CONTEXT_SIZE),
      ];
      if (files.mmprojPath) {
        args.push("--mmproj", files.mmprojPath);
      }

      const child = spawnImpl(llamaBinary, args, {
        stdio: "ignore",
        windowsHide: true,
      });
      unlimitedSvgRuntime.child = child;
      child.once("exit", () => {
        if (unlimitedSvgRuntime.child === child) {
          unlimitedSvgRuntime = { child: null, endpoint: null, starting: null };
        }
      });

      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.killed) {
          const err = new Error("llama-server exited before becoming ready.");
          err.statusCode = 503;
          err.code = "localEngine.runtimeExited";
          throw err;
        }
        try {
          const probe = await fetchImpl(`${endpoint}/health`, {
            signal: AbortSignal.timeout(1500),
          });
          if (probe.ok) {
            unlimitedSvgRuntime.endpoint = endpoint;
            unlimitedSvgRuntime.starting = null;
            return endpoint;
          }
        } catch {
          // still booting
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      await stopUnlimitedSvgRuntime();
      const err = new Error("Timed out waiting for llama-server to start.");
      err.statusCode = 504;
      err.code = "localEngine.runtimeTimeout";
      throw err;
    })();

    unlimitedSvgRuntime.starting = startPromise;
    try {
      return await startPromise;
    } catch (error) {
      if (unlimitedSvgRuntime.starting === startPromise) {
        unlimitedSvgRuntime.starting = null;
      }
      throw error;
    }
  }

  function sweepIdleModels(now = Date.now()) {
    if (activeJob || !(effectiveIdleUnloadMs > 0)) return 0;
    let unloaded = 0;
    for (const [key, entry] of loadedModels.entries()) {
      if (now - entry.lastUsedAt >= effectiveIdleUnloadMs) {
        try {
          entry.unload?.();
        } catch {
          // ignore
        }
        loadedModels.delete(key);
        unloaded += 1;
      }
    }
    return unloaded;
  }

  const idleTimer =
    effectiveIdleUnloadMs > 0 && idleCheckIntervalMs > 0
      ? setInterval(() => sweepIdleModels(), idleCheckIntervalMs)
      : null;
  idleTimer?.unref?.();

  function publicJobRecord(job) {
    return {
      id: job.id,
      capability: job.capability,
      model: job.model,
      status: job.status,
      phase: job.phase,
      percent: job.percent,
      stage: job.stage,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      result: job.result,
      error: job.error,
    };
  }

  async function runJob(job) {
    job.status = "processing";
    job.phase = "starting";
    job.startedAt = Date.now();

    const customHandler = jobHandlers?.[job.capability];
    if (typeof customHandler === "function") {
      touchLoadedModel({
        modelId: job.model || job.capability,
        capability: job.capability,
        estimatedBytes: job.estimatedBytes || 0,
      });
      const result = await customHandler(job.input, {
        jobId: job.id,
        signal: job.abortController.signal,
        onProgress: (patch = {}) => {
          if (patch.percent != null) job.percent = patch.percent;
          if (patch.phase) job.phase = patch.phase;
          if (patch.stage) job.stage = patch.stage;
        },
      });
      if (job.abortController.signal.aborted) {
        job.status = "cancelled";
        job.phase = "cancelled";
        job.completedAt = Date.now();
        return;
      }
      job.status = "completed";
      job.phase = "done";
      job.percent = 100;
      job.result = result;
      job.completedAt = Date.now();
      completedJobsCount += 1;
      return;
    }

    if (job.capability === VOO_LOCAL_CAPABILITY_ID.THREE_D) {
      const slotId = job.model || job.input?.shapeSlot || HY3D_DEFAULT_SHAPE_SLOT;
      touchLoadedModel({
        modelId: slotId,
        capability: VOO_LOCAL_CAPABILITY_ID.THREE_D,
        estimatedBytes: 5.6 * 1024 ** 3,
      });
      const res = await hy3dManager.run({
        jobId: job.id,
        mode: job.input?.mode || HY3D_MODE.SHAPE,
        shapeSlot: slotId,
        paintSlot: job.input?.paintSlot,
        imageBase64: job.input?.imageBase64,
        imageDataUrl: job.input?.imageDataUrl || job.input?.image,
        imagePath: job.input?.imagePath,
        steps: job.input?.steps,
        guidance: job.input?.guidance,
        octree: job.input?.octree,
        quantize: job.input?.quantize,
        seed: job.input?.seed,
        paintModel: job.input?.paintModel,
        paintSteps: job.input?.paintSteps,
        res: job.input?.res,
        tex: job.input?.tex,
        noSuperres: job.input?.noSuperres,
      });
      if (!res?.ok) {
        job.status = res?.code === "hy3d.cancelled" ? "cancelled" : "failed";
        job.phase = job.status;
        job.error = { code: res?.code || "hy3d.processFailed", message: res?.detail || null };
        job.completedAt = Date.now();
        return;
      }
      job.status = "completed";
      job.phase = "done";
      job.percent = 100;
      job.result = {
        glbBase64: res.glbBase64,
        dataUrl: res.glbBase64 ? `data:model/gltf-binary;base64,${res.glbBase64}` : null,
        vertices: res.vertices ?? null,
        faces: res.faces ?? null,
        durationSec: res.durationSec ?? null,
        sizeBytes: res.sizeBytes ?? null,
      };
      job.completedAt = Date.now();
      completedJobsCount += 1;
      return;
    }

    if (job.capability === VOO_LOCAL_CAPABILITY_ID.IMAGE) {
      let sdEndpoint = storageConfig.sdServerEndpoint || env.VOO_SD_SERVER_ENDPOINT || "";
      let autoSpawned = false;
      if (!sdEndpoint) {
        try {
          sdEndpoint = await ensureSdServerUpstream(job.model || "");
          autoSpawned = true;
        } catch (error) {
          job.status = "failed";
          job.phase = "failed";
          job.error = {
            code: error?.code || "localEngine.runtimeNotInstalled",
            message:
              error?.message ||
              "sd-server runtime or image weights are not configured. Install a local image model or configure sdServerEndpoint.",
          };
          job.completedAt = Date.now();
          return;
        }
      }
      await touchLoadedModel({
        modelId: sdServerRuntime.modelId || job.model || "sd-server",
        capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
        estimatedBytes: 11 * 1024 ** 3,
        unload: autoSpawned ? () => stopSdServerRuntime() : null,
      });
      const targetUrl = autoSpawned
        ? `${sdEndpoint.replace(/\/+$/, "")}/v1/images/generations`
        : `${sdEndpoint.replace(/\/+$/, "")}/sdcpp/v1/img_gen`;
      const rawInput = job.input || {};
      let forwardBody = rawInput;
      if (autoSpawned) {
        const w = Number.isFinite(Number(rawInput.width)) ? Math.round(Number(rawInput.width)) : 768;
        const h = Number.isFinite(Number(rawInput.height)) ? Math.round(Number(rawInput.height)) : 768;
        const n = Number.isFinite(Number(rawInput.batch_count ?? rawInput.n))
          ? Math.max(1, Math.round(Number(rawInput.batch_count ?? rawInput.n)))
          : 1;
        forwardBody = {
          prompt: String(rawInput.prompt || ""),
          ...(rawInput.negative_prompt ? { negative_prompt: String(rawInput.negative_prompt) } : {}),
          size: typeof rawInput.size === "string" && /^\d+x\d+$/i.test(rawInput.size) ? rawInput.size : `${w}x${h}`,
          n,
          response_format: "b64_json",
        };
      }
      const resp = await fetchImpl(targetUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(forwardBody),
        signal: job.abortController.signal,
      });
      if (!resp.ok) {
        job.status = "failed";
        job.error = { code: "localEngine.upstreamError", message: `sd-server HTTP ${resp.status}` };
        job.completedAt = Date.now();
        return;
      }
      const data = await resp.json();
      const normalized =
        autoSpawned && Array.isArray(data?.data) && !Array.isArray(data?.images)
          ? { ...data, images: data.data }
          : data;
      job.status = "completed";
      job.phase = "done";
      job.percent = 100;
      job.result = normalized;
      job.completedAt = Date.now();
      completedJobsCount += 1;
      return;
    }

    if (job.capability === VOO_LOCAL_CAPABILITY_ID.VIDEO) {
      const backend = resolveVideoBackend(env, storageConfig);
      if (!backend.supported) {
        job.status = "failed";
        job.phase = "failed";
        job.error = { code: backend.code, message: backend.message };
        job.completedAt = Date.now();
        return;
      }
      const h3Binary = backend.binary;
      const h3ModelDir = backend.modelDir;

      await touchLoadedModel({
        modelId: job.model || "minimax-h3-pruned-q4",
        capability: VOO_LOCAL_CAPABILITY_ID.VIDEO,
        estimatedBytes: 14 * 1024 ** 3,
        unload: null,
      });

      const rawInput = job.input || {};
      const prompt = String(rawInput.prompt || "").trim();
      const width = roundToMultipleOf32(rawInput.width, 640);
      const height = roundToMultipleOf32(rawInput.height, 352);
      const frames =
        Number.isFinite(Number(rawInput.video_frames)) && Number(rawInput.video_frames) > 0
          ? Math.max(16, Math.round(Number(rawInput.video_frames)))
          : Number.isFinite(Number(rawInput.duration)) && Number(rawInput.duration) > 0
            ? Math.max(16, Math.round(Number(rawInput.duration) * 24))
            : 56;
      const steps =
        Number.isFinite(Number(rawInput.steps)) && Number(rawInput.steps) > 0
          ? Math.round(Number(rawInput.steps))
          : 50;
      const seed = Number.isFinite(Number(rawInput.seed))
        ? Math.round(Number(rawInput.seed))
        : 42;
      const roughMode = Number.isFinite(Number(rawInput.rough_mode))
        ? Math.max(0, Math.min(3, Math.round(Number(rawInput.rough_mode))))
        : 0;

      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-h3-job-"));
      const pagingDir = path.join(storageConfig.modelsRoot, "tmp", "h3-paging");
      fs.mkdirSync(pagingDir, { recursive: true });
      const outputPath = path.join(workDir, "output.webm");

      try {
        const firstImagePath = writeImageInputToFile(
          rawInput.init_image || rawInput.image || rawInput.first_image,
          workDir,
          "first",
        );
        const lastImagePath = writeImageInputToFile(
          rawInput.end_image || rawInput.last_image,
          workDir,
          "last",
        );
        const workflow = firstImagePath || lastImagePath ? "fl2va" : "t2va";

        const args = [
          "-t", workflow,
          "-m", h3ModelDir,
          "-s", `${width},${height}`,
          "-f", String(frames),
          "-l", String(steps),
          "-r", String(seed),
          "--rough-mode", String(roughMode),
          "-p", prompt,
          "-o", outputPath,
        ];
        if (firstImagePath) {
          args.push("-i", firstImagePath);
        }
        if (lastImagePath) {
          args.push("--last-image", lastImagePath);
        }

        job.phase = "generating";
        job.stage = "generating";
        job.percent = 5;

        await new Promise((resolve, reject) => {
          const child = spawnImpl(h3Binary, args, {
            cwd: path.dirname(h3Binary),
            env: {
              ...env,
              H3_WEIGHT_TMPDIR: env.H3_WEIGHT_TMPDIR || pagingDir,
            },
            windowsHide: true,
          });
          let stderrTail = "";
          const onLine = (chunk) => {
            const text = String(chunk || "");
            stderrTail = (stderrTail + text).slice(-4000);
            const stepMatch = /(\d+)\s*\/\s*(\d+)/.exec(text);
            if (stepMatch) {
              const cur = Number(stepMatch[1]);
              const tot = Number(stepMatch[2]);
              if (Number.isFinite(cur) && Number.isFinite(tot) && tot > 0 && cur <= tot) {
                job.percent = Math.max(5, Math.min(95, Math.round((cur / tot) * 90) + 5));
              }
            }
          };
          child.stdout?.on("data", onLine);
          child.stderr?.on("data", onLine);

          const onAbort = () => {
            try {
              child.kill("SIGTERM");
            } catch {
              // ignore
            }
          };
          if (job.abortController.signal.aborted) {
            onAbort();
          } else {
            job.abortController.signal.addEventListener("abort", onAbort, { once: true });
          }

          child.on("error", (err) => {
            job.abortController.signal.removeEventListener("abort", onAbort);
            reject(err);
          });
          child.on("close", (code) => {
            job.abortController.signal.removeEventListener("abort", onAbort);
            if (job.abortController.signal.aborted) {
              const err = new Error("Video generation cancelled.");
              err.code = "localEngine.cancelled";
              reject(err);
              return;
            }
            if (code !== 0) {
              const err = new Error(
                `h3-ncnn-vulkan exited with code ${code}${stderrTail.trim() ? `: ${stderrTail.trim().slice(-300)}` : ""}`,
              );
              err.code = "localEngine.videoExecutionFailed";
              reject(err);
              return;
            }
            resolve();
          });
        });

        if (!isFileSafe(outputPath)) {
          const err = new Error("h3-ncnn-vulkan completed without producing an output video file.");
          err.code = "localEngine.noOutput";
          throw err;
        }
        const webmBuffer = fs.readFileSync(outputPath);
        const b64 = webmBuffer.toString("base64");
        job.status = "completed";
        job.phase = "done";
        job.stage = "done";
        job.percent = 100;
        job.result = {
          output_format: "webm",
          mime_type: "video/webm",
          b64_json: b64,
          dataUrl: `data:video/webm;base64,${b64}`,
          model: job.model || "minimax-h3-pruned-q4",
          workflow,
          width,
          height,
          frames,
        };
        job.completedAt = Date.now();
        completedJobsCount += 1;
        return;
      } finally {
        try {
          fs.rmSync(workDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup failure
        }
      }
    }

    // Lightweight ONNX/WASM capabilities execute directly in client/WebGPU using `/assets/:filename`
    if (
      job.capability === VOO_LOCAL_CAPABILITY_ID.MATTING ||
      job.capability === VOO_LOCAL_CAPABILITY_ID.REPAIR ||
      job.capability === VOO_LOCAL_CAPABILITY_ID.VECTORIZE ||
      job.capability === VOO_LOCAL_CAPABILITY_ID.UPSCALE
    ) {
      job.status = "failed";
      job.phase = "failed";
      job.error = {
        code: "localEngine.clientSideAssetCapability",
        message: `Capability "${job.capability}" uses lightweight local assets served from /assets/:filename.`,
      };
      job.completedAt = Date.now();
      return;
    }

    job.status = "failed";
    job.phase = "failed";
    job.error = {
      code: "localEngine.unsupportedCapability",
      message: `Unsupported capability: ${String(job.capability)}`,
    };
    job.completedAt = Date.now();
  }

  function drainJobQueue() {
    if (activeJob || jobQueue.length === 0) return;
    const next = jobQueue.shift();
    if (!next || next.status === "cancelled") {
      drainJobQueue();
      return;
    }
    activeJob = next;
    const timeout =
      next.timeoutMs > 0
        ? setTimeout(() => {
            next.abortController.abort(
              Object.assign(new Error("jobTimeout"), {
                code: "localEngine.jobTimeout",
              }),
            );
          }, next.timeoutMs)
        : null;
    Promise.resolve()
      .then(async () => {
        await waitForGpuMemory(next.abortController.signal, `job:${next.capability}`);
        const release = await gpuLease.acquire(`job:${next.capability}`, next.abortController.signal);
        try {
          await runJob(next);
        } finally {
          release();
        }
      })
      .then(() => {
        if (next.abortController.signal.aborted) {
          throw next.abortController.signal.reason;
        }
      })
      .catch((error) => {
        if (next.abortController.signal.aborted) {
          const reason = next.abortController.signal.reason;
          if (reason?.code === "localEngine.jobTimeout") {
            next.status = "failed";
            next.phase = "failed";
            next.error = {
              code: "localEngine.jobTimeout",
              message: "Job timed out",
            };
          } else {
            next.status = "cancelled";
            next.phase = "cancelled";
          }
        } else {
          const oom = gpuOutOfMemoryError(error?.message || error);
          next.status = "failed";
          next.phase = "failed";
          next.error = oom
            ? { code: oom.code, message: oom.message, hint: "Close other GPU apps or unload a local model, then retry." }
            : {
                code: error?.code || "localEngine.jobFailed",
                message: String(error?.message || error),
              };
        }
        next.completedAt = Date.now();
      })
      .finally(() => {
        if (timeout) clearTimeout(timeout);
        const key = `${next.capability}:${next.model || next.capability}`;
        const loaded = loadedModels.get(key);
        if (loaded) loaded.lastUsedAt = Date.now();
        activeJob = null;
        drainJobQueue();
      });
  }

  function enqueueJob({ capability, model = null, input = {} }) {
    const id = `job_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const job = {
      id,
      capability: String(capability || "").trim(),
      model,
      input,
      status: "queued",
      phase: "queued",
      percent: 0,
      stage: "queued",
      createdAt: Date.now(),
      startedAt: null,
      completedAt: null,
      result: null,
      error: null,
      abortController: new AbortController(),
      timeoutMs: Number.isFinite(jobTimeoutMs) && jobTimeoutMs > 0 ? jobTimeoutMs : 0,
    };
    jobs.set(id, job);
    jobQueue.push(job);
    drainJobQueue();
    return job;
  }

  function cancelJob(jobId) {
    const job = jobs.get(jobId);
    if (!job) return { ok: false, statusCode: 404, error: "job_not_found" };
    if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
      return { ok: true, job: publicJobRecord(job) };
    }
    job.abortController.abort(new Error("cancelled"));
    if (job.status === "queued") {
      const idx = jobQueue.indexOf(job);
      if (idx >= 0) jobQueue.splice(idx, 1);
      job.status = "cancelled";
      job.phase = "cancelled";
      job.completedAt = Date.now();
    } else if (job.capability === VOO_LOCAL_CAPABILITY_ID.THREE_D) {
      hy3dManager.cancel(job.id);
      job.status = "cancelled";
      job.phase = "cancelled";
      job.completedAt = Date.now();
    } else {
      job.status = "cancelled";
      job.phase = "cancelled";
      job.completedAt = Date.now();
    }
    return { ok: true, job: publicJobRecord(job) };
  }

  // ---- Snapshots: /models, /capabilities, /health ----
  function getModelsSnapshot() {
    const hy3dStatus = hy3dManager.getStatus({
      binaryPath: storageConfig.hy3dBinaryPath || undefined,
      weightsDir: effectiveHy3dWeightsDir(),
    });
    const sdBinary = findSdServerBinary(env, storageConfig.sdServerBinaryPath, storageConfig.modelsRoot);
    const llamaBinary = findLlamaServerBinary(env, storageConfig.llamaServerBinaryPath, storageConfig.modelsRoot);
    const h3Binary = findH3NcnnBinary(env, storageConfig.h3NcnnBinaryPath, storageConfig.modelsRoot);

    const models = VOO_ALL_CATALOG_MODELS.map((entry) => {
      const dl = downloads.get(entry.id) ?? null;
      let installed = false;
      let sizeBytes = 0;
      let resolvedPath = null;
      let source = null;

      if (entry.runtime === "hy3d") {
        const slot = hy3dStatus.slots.find((s) => s.id === entry.hy3dSlotId);
        installed = Boolean(slot?.ready);
        sizeBytes = slot?.sizeBytes ?? 0;
        resolvedPath = slot?.path ?? path.join(effectiveHy3dWeightsDir(), entry.hy3dSlotId);
        source = installed ? "managed" : null;
      } else if (entry.tier === "bundled" || entry.runtime === "onnx-asset") {
        const found = resolveAssetFile(entry.filename);
        if (found) {
          installed = true;
          sizeBytes = found.sizeBytes;
          resolvedPath = found.path;
          source = found.source;
        } else {
          resolvedPath = path.join(storageConfig.modelsRoot, "assets", entry.filename);
        }
      } else if (entry.runtime === "h3-ncnn-vulkan") {
        const h3Dir = findInstalledH3ModelDir(storageConfig.modelsRoot);
        const baseDir = path.join(storageConfig.modelsRoot, entry.subdir || entry.id);
        installed = Boolean(h3Dir);
        sizeBytes = isDirSafe(baseDir) ? directorySizeBytes(baseDir) : 0;
        resolvedPath = h3Dir || baseDir;
        source = installed ? "managed" : null;
      } else if (entry.runtime === "sd-server" || entry.runtime === "llama-server" || entry.runtime === "video-server") {
        const dir = path.join(storageConfig.modelsRoot, entry.subdir || entry.id);
        const hasFile = hasAnyModelFile(dir, [".gguf", ".safetensors"]);
        sizeBytes = hasFile ? directorySizeBytes(dir) : 0;
        // A truncated download must not be reported as installed. Catalog
        // sizes are estimates, so only clearly short directories are rejected.
        const expectedBytes = Number(entry.expectedBytes) || 0;
        installed = hasFile && (!expectedBytes || sizeBytes >= expectedBytes * 0.9);
        resolvedPath = dir;
        source = installed ? "managed" : null;
      } else if (entry.runtime === "unlimited-svg") {
        const dir = path.join(storageConfig.modelsRoot, entry.subdir || entry.id);
        installed = Boolean(storageConfig.unlimitedSvgEndpoint) || hasAnyModelFile(dir, [".safetensors", ".gguf", ".bin"]);
        sizeBytes = isDirSafe(dir) ? directorySizeBytes(dir) : 0;
        resolvedPath = storageConfig.unlimitedSvgEndpoint || dir;
        source = storageConfig.unlimitedSvgEndpoint ? "external" : installed ? "managed" : null;
      }

      const status =
        dl?.status === "downloading"
          ? "downloading"
          : installed
            ? "ready"
            : "downloadable";

      const sdEndpoint = storageConfig.sdServerEndpoint || env.VOO_SD_SERVER_ENDPOINT || "";

      return {
        id: entry.id,
        name: entry.name,
        capability: entry.capability,
        capabilities: Array.isArray(entry.capabilities)
          ? [...entry.capabilities]
          : [entry.capability],
        tier: entry.tier,
        runtime: entry.runtime || "onnx-asset",
        filename: entry.filename ?? null,
        subdir: entry.subdir ?? null,
        assetUrl: entry.filename ? `/assets/${entry.filename}` : null,
        status,
        installed,
        source,
        sizeBytes,
        expectedBytes: entry.expectedBytes ?? null,
        sha256: entry.sha256 ?? null,
        path: resolvedPath,
        repo: entry.repo ?? null,
        repoUrl: entry.repoUrl ?? null,
        files: Array.isArray(entry.files) ? [...entry.files] : null,
        sourceUrl: entry.sourceUrl ?? null,
        peakMemoryGb: entry.peakMemoryGb ?? null,
        highMemory: Boolean(entry.highMemory),
        recommended: Boolean(entry.recommended),
        configurableSource: Boolean(entry.configurableSource),
        license: entry.license ?? null,
        runtimeReady:
          entry.runtime === "hy3d"
            ? Boolean(hy3dStatus.binaryFound && hy3dStatus.metallibFound)
            : entry.runtime === "sd-server"
              ? Boolean(sdBinary || sdEndpoint)
              : entry.runtime === "llama-server"
                ? Boolean(llamaBinary)
                : entry.runtime === "h3-ncnn-vulkan"
                  ? Boolean(h3Binary)
                  : entry.runtime === "video-server"
                    ? Boolean(storageConfig.videoServerEndpoint || env.VOO_VIDEO_SERVER_ENDPOINT)
                  : entry.runtime === "unlimited-svg"
                    ? Boolean(
                        llamaBinary ||
                          storageConfig.unlimitedSvgEndpoint ||
                          env.VOO_UNLIMITED_SVG_ENDPOINT,
                      )
                    : true,
        download: publicDownloadState(dl),
      };
    });

    return {
      ok: true,
      modelsRoot: storageConfig.modelsRoot,
      storage: diskSpaceSnapshot(storageConfig.modelsRoot),
      storageConfig: { ...storageConfig },
      models,
    };
  }

  function getCapabilitiesSnapshot() {
    const { models } = getModelsSnapshot();
    const hy3dStatus = hy3dManager.getStatus({
      binaryPath: storageConfig.hy3dBinaryPath || undefined,
      weightsDir: effectiveHy3dWeightsDir(),
    });
    const sdBinary = findSdServerBinary(env, storageConfig.sdServerBinaryPath, storageConfig.modelsRoot);
    const llamaBinary = findLlamaServerBinary(env, storageConfig.llamaServerBinaryPath, storageConfig.modelsRoot);
    const h3Binary = findH3NcnnBinary(env, storageConfig.h3NcnnBinaryPath, storageConfig.modelsRoot);

    const capabilities = {};
    for (const capId of VOO_LOCAL_ENGINE_CAPABILITY_ORDER) {
      const capModels = models.filter((m) => m.capability === capId);
      const readyModels = capModels.filter((m) => m.installed && m.runtimeReady);
      let status = readyModels.length > 0 ? "ready" : "downloadable";
      let backend = "onnx-asset";

      if (capId === VOO_LOCAL_CAPABILITY_ID.THREE_D) {
        backend = "hy3d-swift";
        status = hy3dStatus.ready ? "ready" : "downloadable";
      } else if (capId === VOO_LOCAL_CAPABILITY_ID.LLM) {
        backend = "llama-server";
        status = llamaBinary && readyModels.length > 0 ? "ready" : "downloadable";
      } else if (capId === VOO_LOCAL_CAPABILITY_ID.IMAGE) {
        backend = "sd-server";
        const sdEndpoint = storageConfig.sdServerEndpoint || env.VOO_SD_SERVER_ENDPOINT || "";
        status =
          (sdBinary || sdEndpoint) && readyModels.length > 0
            ? "ready"
            : "downloadable";
      } else if (capId === VOO_LOCAL_CAPABILITY_ID.VIDEO) {
        backend = "h3-ncnn-vulkan";
        status = readyModels.length > 0 ? "ready" : "downloadable";
      } else if (capId === VOO_LOCAL_CAPABILITY_ID.VECTORIZE) {
        backend = "rustorizer-wasm";
      }

      capabilities[capId] = {
        id: capId,
        status,
        ready: status === "ready",
        backend,
        readyModels: readyModels.map((m) => m.id),
        downloadableModels: capModels.filter((m) => !m.installed).map((m) => m.id),
        models: capModels.map((m) => ({
          id: m.id,
          name: m.name,
          capabilities: m.capabilities,
          tier: m.tier,
          status: m.status,
          installed: m.installed,
          assetUrl: m.assetUrl,
        })),
      };
    }

    return {
      ok: true,
      service: VOO_LOCAL_ENGINE_SERVICE,
      version: VOO_LOCAL_ENGINE_VERSION,
      platform: `${platform}-${arch}`,
      modelsRoot: storageConfig.modelsRoot,
      hardware: getHardwareSnapshot(),
      capabilities,
      runtimes: {
        hy3d: {
          supported: hy3dStatus.supported,
          ready: hy3dStatus.ready,
          binaryFound: hy3dStatus.binaryFound,
          binaryPath: hy3dStatus.effectiveBinaryPath,
          binarySource: hy3dStatus.binarySource,
          metallibFound: hy3dStatus.metallibFound,
          metallibPath: hy3dStatus.metallibPath,
          weightsDir: hy3dStatus.effectiveWeightsDir,
          highMemoryWarningForPaint: hy3dStatus.highMemoryWarningForPaint,
        },
        sdServer: {
          found: Boolean(sdBinary || storageConfig.sdServerEndpoint),
          binaryPath: sdBinary,
          endpoint: storageConfig.sdServerEndpoint || null,
        },
        llamaServer: {
          found: Boolean(
            llamaBinary ||
              storageConfig.unlimitedSvgEndpoint ||
              env.VOO_UNLIMITED_SVG_ENDPOINT,
          ),
          binaryPath: llamaBinary,
          endpoint: storageConfig.unlimitedSvgEndpoint || env.VOO_UNLIMITED_SVG_ENDPOINT || null,
        },
        h3Ncnn: {
          found: Boolean(h3Binary),
          binaryPath: h3Binary,
        },
        managed: getRuntimesSnapshot(),
      },
    };
  }

  function getHealthSnapshot() {
    const hy3dStatus = hy3dManager.getStatus({
      binaryPath: storageConfig.hy3dBinaryPath || undefined,
      weightsDir: effectiveHy3dWeightsDir(),
    });
    const sdBinary = findSdServerBinary(env, storageConfig.sdServerBinaryPath, storageConfig.modelsRoot);
    const llamaBinary = findLlamaServerBinary(env, storageConfig.llamaServerBinaryPath, storageConfig.modelsRoot);
    const h3Binary = findH3NcnnBinary(env, storageConfig.h3NcnnBinaryPath, storageConfig.modelsRoot);
    const mem = process.memoryUsage();
    return {
      ok: true,
      service: VOO_LOCAL_ENGINE_SERVICE,
      version: VOO_LOCAL_ENGINE_VERSION,
      status: "healthy",
      platform: `${platform}-${arch}`,
      osPlatform: platform,
      arch,
      nodeVersion: process.version,
      pid: process.pid,
      uptimeSec: Math.round(process.uptime() * 10) / 10,
      modelsRoot: storageConfig.modelsRoot,
      hardware: getHardwareSnapshot(),
      authRequired: true,
      requirePairCode: Boolean(requirePairCode),
      memory: {
        totalBytes: os.totalmem(),
        freeBytes: os.freemem(),
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
        idleUnloadMs: effectiveIdleUnloadMs,
        loadedModels: [...loadedModels.values()].map((m) => ({
          modelId: m.modelId,
          capability: m.capability,
          estimatedBytes: m.estimatedBytes,
          lastUsedAt: m.lastUsedAt,
        })),
      },
      queue: {
        activeJobId: activeJob?.id ?? null,
        queuedCount: jobQueue.length,
        completedCount: completedJobsCount,
        maxConcurrency: 1,
      },
      runtimes: {
        hy3d: {
          ready: hy3dStatus.ready,
          binaryFound: hy3dStatus.binaryFound,
          binaryPath: hy3dStatus.effectiveBinaryPath,
          metallibFound: hy3dStatus.metallibFound,
          weightsDir: hy3dStatus.effectiveWeightsDir,
        },
        sdServer: {
          found: Boolean(sdBinary || storageConfig.sdServerEndpoint),
          binaryPath: sdBinary,
        },
      },
    };
  }

  function setStorageConfig(patch = {}) {
    const nextRoot = patch.modelsRoot !== undefined ? sanitizePath(patch.modelsRoot) : storageConfig.modelsRoot;
    if (!nextRoot) {
      return { ok: false, statusCode: 400, error: "invalid_models_root" };
    }
    const resolvedRoot = path.resolve(nextRoot);
    try {
      fs.mkdirSync(resolvedRoot, { recursive: true });
      fs.accessSync(resolvedRoot, fs.constants.R_OK | fs.constants.W_OK);
    } catch (error) {
      return {
        ok: false,
        statusCode: 400,
        error: "models_root_unwritable",
        detail: String(error?.message || error),
      };
    }

    storageConfig = {
      ...storageConfig,
      modelsRoot: resolvedRoot,
      ...(patch.hy3dBinaryPath !== undefined
        ? { hy3dBinaryPath: sanitizePath(patch.hy3dBinaryPath) }
        : {}),
      ...(patch.hy3dWeightsDir !== undefined
        ? { hy3dWeightsDir: sanitizePath(patch.hy3dWeightsDir) }
        : {}),
      ...(patch.sdServerBinaryPath !== undefined
        ? { sdServerBinaryPath: sanitizePath(patch.sdServerBinaryPath) }
        : {}),
      ...(patch.sdServerEndpoint !== undefined
        ? { sdServerEndpoint: sanitizePath(patch.sdServerEndpoint) }
        : {}),
      ...(patch.unlimitedSvgEndpoint !== undefined
        ? { unlimitedSvgEndpoint: sanitizePath(patch.unlimitedSvgEndpoint) }
        : {}),
    };
    persistStorageConfig();
    if (!injectedHy3dManager) {
      hy3dManager.setConfig({
        binaryPath: storageConfig.hy3dBinaryPath,
        weightsDir: effectiveHy3dWeightsDir(),
      });
    }
    return getModelsSnapshot();
  }

  // ---- Auth & CORS Helpers ----
  function isAuthorizedToken(req) {
    const authHeader = String(req.headers.authorization || "");
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match) return false;
    const candidate = match[1].trim();
    if (!candidate) return false;
    if (timingSafeStringEqual(candidate, masterToken)) return true;
    const session = sessionTokens.get(candidate);
    if (!session) return false;
    if (session.expiresAt <= Date.now()) {
      sessionTokens.delete(candidate);
      return false;
    }
    return true;
  }

  function applyCorsHeaders(req, res) {
    const origin = req.headers.origin;
    const pnaRequested =
      String(req.headers["access-control-request-private-network"] || "").toLowerCase() === "true";

    res.setHeader("Vary", "Origin, Access-Control-Request-Private-Network");
    if (!origin) {
      if (pnaRequested) {
        res.setHeader("Access-Control-Allow-Private-Network", "true");
      }
      return { allowed: true, origin: null };
    }

    if (!isAllowedEngineOrigin(origin, parsedExtraOrigins)) {
      return { allowed: false, origin };
    }

    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, DELETE, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Voo-Client, X-Voo-Pair-Code",
    );
    res.setHeader("Access-Control-Max-Age", "600");
    if (pnaRequested || req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Private-Network", "true");
    }
    return { allowed: true, origin };
  }

  function sendJson(res, statusCode, payload) {
    if (res.writableEnded || res.destroyed) return;
    if (res.headersSent) {
      try {
        res.end();
      } catch {
        // ignore closed stream
      }
      return;
    }
    const body = JSON.stringify(payload);
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Length", Buffer.byteLength(body));
    res.end(body);
  }

  // ---- HTTP Request Router ----
  const server = http.createServer(async (req, res) => {
    const cors = applyCorsHeaders(req, res);

    if (req.method === "OPTIONS") {
      if (!cors.allowed) {
        sendJson(res, 403, { ok: false, error: "origin_not_allowed" });
        return;
      }
      res.statusCode = 204;
      res.end();
      return;
    }

    if (!cors.allowed) {
      sendJson(res, 403, { ok: false, error: "origin_not_allowed" });
      return;
    }

    let urlObj;
    try {
      urlObj = new URL(req.url || "/", `http://${safeHost}`);
    } catch {
      sendJson(res, 400, { ok: false, error: "bad_request" });
      return;
    }
    const pathname = urlObj.pathname;
    const method = req.method || "GET";

    try {
      // 1. Public discovery
      if (method === "GET" && pathname === "/health") {
        sendJson(res, 200, getHealthSnapshot());
        return;
      }

      // 2. Local handshake (Web + Desktop pairing)
      if (method === "POST" && pathname === "/auth/handshake") {
        const body = await readJsonBody(req);
        const suppliedCode = String(body?.pairCode || req.headers["x-voo-pair-code"] || "").trim();
        if (requirePairCode && !timingSafeStringEqual(suppliedCode, activePairCode)) {
          sendJson(res, 401, { ok: false, error: "invalid_pair_code" });
          return;
        }
        const token = crypto.randomBytes(32).toString("hex");
        const now = Date.now();
        const expiresAt = now + SESSION_TOKEN_TTL_MS;
        sessionTokens.set(token, {
          origin: cors.origin || "local",
          client: String(body?.client || req.headers["x-voo-client"] || "web"),
          createdAt: now,
          expiresAt,
        });
        sendJson(res, 200, {
          ok: true,
          token,
          tokenType: "Bearer",
          expiresAt,
          service: VOO_LOCAL_ENGINE_SERVICE,
          version: VOO_LOCAL_ENGINE_VERSION,
        });
        return;
      }

      // 3. Capabilities & model catalog
      if (method === "GET" && pathname === "/capabilities") {
        sendJson(res, 200, getCapabilitiesSnapshot());
        return;
      }

      if (method === "GET" && pathname === "/models") {
        sendJson(res, 200, getModelsSnapshot());
        return;
      }

      if (method === "GET" && pathname === "/models/llm-candidates") {
        const totalMemoryBytes = os.totalmem();
        const installed = listInstalledLlmCandidates(storageConfig.modelsRoot);
        const installedIds = new Set(installed.map((candidate) => candidate.modelId));
        const planned = selectInstalledLlmCandidate(installed, { totalMemoryBytes });
        // The picker also lists catalog LLMs that are not installed yet, so
        // every visible row can show its size and fit verdict.
        const catalogOnly = VOO_ALL_CATALOG_MODELS.filter(
          (entry) => entry.runtime === "llama-server" && !installedIds.has(entry.id),
        ).map((entry) => ({
          modelId: entry.id,
          sizeBytes: Number(entry.expectedBytes) || 0,
          installed: false,
          sizeEstimated: true,
        }));
        sendJson(res, 200, {
          ok: true,
          totalMemoryBytes,
          plannedModelId: planned?.modelId ?? null,
          candidates: [
            ...installed.map((candidate) => ({ ...candidate, installed: true })),
            ...catalogOnly,
          ].map((candidate) => {
            const requiredBytes = estimateLocalLlmMemoryBytes(candidate.sizeBytes, {
              kvCacheBytes: candidate.kvCacheBytes,
            });
            return {
              modelId: candidate.modelId,
              sizeBytes: candidate.sizeBytes,
              kvCacheBytes: candidate.kvCacheBytes ?? 0,
              requiredBytes,
              installed: candidate.installed,
              sizeEstimated: Boolean(candidate.sizeEstimated),
              fits: !totalMemoryBytes || !candidate.sizeBytes || requiredBytes <= totalMemoryBytes,
            };
          }),
        });
        return;
      }

      if (method === "GET" && pathname === "/models/planned") {
        const requested = String(urlObj.searchParams.get("requested") || "");
        const planned = findInstalledLlmModelFile(storageConfig.modelsRoot, requested);
        sendJson(res, 200, {
          ok: true,
          requestedModelId: requested || null,
          modelId: planned?.modelId ?? null,
          sizeBytes: planned?.sizeBytes ?? 0,
          substitutedFrom: planned?.substitutedFrom ?? null,
        });
        return;
      }

      if (method === "GET" && pathname === "/loras") {
        sendJson(res, 200, {
          ok: true,
          dir: sdServerLoraDir(storageConfig.modelsRoot),
          files: listSdServerLoras(storageConfig.modelsRoot),
        });
        return;
      }

      if (method === "GET" && pathname === "/queue") {
        sendJson(res, 200, {
          ok: true,
          ...gpuLease.snapshot(),
          memory: await gpuMemory.read(),
          jobs: { active: activeJob?.id ?? null, queued: jobQueue.length },
        });
        return;
      }

      // 4. Storage configuration (protected)
      if (method === "POST" && pathname === "/models/storage") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const body = await readJsonBody(req);
        const updated = setStorageConfig(body);
        sendJson(res, updated.ok ? 200 : updated.statusCode || 400, updated);
        return;
      }

      // 5. Model progress (JSON or SSE)
      const progressMatch = /^\/models\/([^/]+)\/progress$/.exec(pathname);
      if (method === "GET" && progressMatch) {
        const modelId = decodeURIComponent(progressMatch[1]);
        const model = getCatalogModelById(modelId);
        if (!model) {
          sendJson(res, 404, { ok: false, error: "unknown_model" });
          return;
        }
        const current = publicDownloadState(downloads.get(modelId)) || {
          modelId,
          status: "idle",
          percent: 0,
          downloadedBytes: 0,
          totalBytes: model.expectedBytes || 0,
          resumedFromBytes: 0,
        };
        const wantsSse =
          urlObj.searchParams.get("stream") === "1" ||
          String(req.headers.accept || "").includes("text/event-stream");
        if (!wantsSse) {
          sendJson(res, 200, { ok: true, progress: current });
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.write(`event: progress\ndata: ${JSON.stringify(current)}\n\n`);
        if (current.status !== "downloading") {
          res.end();
          return;
        }
        if (!downloadListeners.has(modelId)) downloadListeners.set(modelId, new Set());
        const listeners = downloadListeners.get(modelId);
        const onUpdate = (snap) => {
          res.write(`event: progress\ndata: ${JSON.stringify(snap)}\n\n`);
          if (snap.status !== "downloading") {
            listeners.delete(onUpdate);
            res.end();
          }
        };
        listeners.add(onUpdate);
        req.on("close", () => listeners.delete(onUpdate));
        return;
      }

      // 6. Managed model install / cancel / delete (protected)
      const installMatch = /^\/models\/([^/]+)\/install$/.exec(pathname);
      if (method === "POST" && installMatch) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const modelId = decodeURIComponent(installMatch[1]);
        const body = await readJsonBody(req);
        const result = startModelInstall(modelId, body);
        sendJson(res, result.ok ? 202 : result.statusCode || 400, result);
        return;
      }

      const pauseInstallMatch = /^\/models\/([^/]+)\/pause$/.exec(pathname);
      if (method === "POST" && pauseInstallMatch) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const result = pauseModelInstall(decodeURIComponent(pauseInstallMatch[1]));
        sendJson(res, result.ok ? 200 : 404, result);
        return;
      }

      const cancelInstallMatch = /^\/models\/([^/]+)\/cancel$/.exec(pathname);
      if ((method === "POST" && cancelInstallMatch) || (method === "DELETE" && installMatch)) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const modelId = decodeURIComponent((cancelInstallMatch || installMatch)[1]);
        const result = cancelModelInstall(modelId);
        sendJson(res, result.ok ? 200 : 404, result);
        return;
      }

      const deleteModelMatch = /^\/models\/([^/]+)$/.exec(pathname);
      if (method === "DELETE" && deleteModelMatch) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const modelId = decodeURIComponent(deleteModelMatch[1]);
        const result = removeInstalledModel(modelId);
        sendJson(res, result.ok ? 200 : result.statusCode || 400, result);
        return;
      }

      // 7. Lightweight model & WASM assets (/assets/:filename)
      if ((method === "GET" || method === "HEAD") && pathname.startsWith("/assets/")) {
        const rawName = pathname.slice("/assets/".length);
        let filename;
        try {
          filename = decodeURIComponent(rawName);
        } catch {
          sendJson(res, 400, { ok: false, error: "invalid_asset_name" });
          return;
        }
        if (!isValidAssetFilename(filename)) {
          sendJson(res, 400, { ok: false, error: "invalid_asset_name" });
          return;
        }
        const resolved = resolveAssetFile(filename);
        if (!resolved) {
          sendJson(res, 404, { ok: false, error: "asset_not_found", filename });
          return;
        }

        const total = resolved.sizeBytes;
        const etag = `"${total}-${Math.round(resolved.mtimeMs)}"`;
        res.setHeader("Content-Type", contentTypeForAsset(filename));
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("ETag", etag);
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.setHeader("X-Voo-Asset-Source", resolved.source);

        if (method === "HEAD") {
          res.statusCode = 200;
          res.setHeader("Content-Length", total);
          res.end();
          return;
        }

        const rangeHeader = req.headers.range;
        if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
          const [startStr, endStr] = rangeHeader.trim().slice(6).split("-");
          const start = startStr ? Number(startStr) : 0;
          const end = endStr ? Math.min(total - 1, Number(endStr)) : total - 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${total}`);
            res.end();
            return;
          }
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
          res.setHeader("Content-Length", end - start + 1);
          fs.createReadStream(resolved.path, { start, end }).pipe(res);
          return;
        }

        res.statusCode = 200;
        res.setHeader("Content-Length", total);
        fs.createReadStream(resolved.path).pipe(res);
        return;
      }

      // 8. Unified Job Queue (/jobs, /jobs/:id) (protected)
      if (pathname === "/jobs" && method === "GET") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          activeJobId: activeJob?.id ?? null,
          queuedCount: jobQueue.length,
          jobs: [...jobs.values()].map(publicJobRecord),
        });
        return;
      }

      if (pathname === "/jobs" && method === "POST") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const body = await readJsonBody(req);
        if (!body?.capability || typeof body.capability !== "string") {
          sendJson(res, 400, { ok: false, error: "capability_required" });
          return;
        }
        if (body.capability === VOO_LOCAL_CAPABILITY_ID.VIDEO) {
          const backend = resolveVideoBackend(env, storageConfig);
          if (!backend.supported) {
            sendJson(res, 409, { ok: false, code: backend.code, error: backend.message });
            return;
          }
        }
        const job = enqueueJob({
          capability: body.capability,
          model: body.model ?? null,
          input: body.input ?? body,
        });
        sendJson(res, 202, { ok: true, job: publicJobRecord(job) });
        return;
      }

      const jobMatch = /^\/jobs\/([^/]+)$/.exec(pathname);
      if (jobMatch && method === "GET") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const jobId = decodeURIComponent(jobMatch[1]);
        const job = jobs.get(jobId);
        if (!job) {
          sendJson(res, 404, { ok: false, error: "job_not_found" });
          return;
        }
        sendJson(res, 200, { ok: true, job: publicJobRecord(job) });
        return;
      }

      if (jobMatch && method === "DELETE") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const jobId = decodeURIComponent(jobMatch[1]);
        const result = cancelJob(jobId);
        sendJson(res, result.ok ? 200 : result.statusCode || 404, result);
        return;
      }

      // 9. Backwards-compatible `/sdcpp/v1/*` adapter
      if (method === "GET" && pathname === "/sdcpp/v1/capabilities") {
        const capSnap = getCapabilitiesSnapshot();
        const readyImage = capSnap.capabilities[VOO_LOCAL_CAPABILITY_ID.IMAGE]?.readyModels ?? [];
        const readyVideo = capSnap.capabilities[VOO_LOCAL_CAPABILITY_ID.VIDEO]?.readyModels ?? [];
        const supportedModes = [
          ...(readyImage.length > 0 ? ["img_gen"] : []),
          ...(readyVideo.length > 0 ? ["vid_gen"] : []),
        ];
        const primaryModel = readyImage[0] || readyVideo[0] || "voo-local-engine";
        sendJson(res, 200, {
          service: VOO_LOCAL_ENGINE_SERVICE,
          version: VOO_LOCAL_ENGINE_VERSION,
          model: { name: primaryModel, stem: primaryModel },
          supported_modes: supportedModes,
          output_formats_by_mode: {
            ...(readyVideo.length > 0 ? { vid_gen: ["webm"] } : {}),
          },
          features_by_mode: {
            img_gen: { init_image: readyImage.length > 0 },
            ...(readyVideo.length > 0
              ? { vid_gen: { init_image: true, end_image: true, audio: true } }
              : {}),
          },
        });
        return;
      }

      if (method === "POST" && pathname === "/sdcpp/v1/img_gen") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const body = await readJsonBody(req);
        const job = enqueueJob({
          capability: VOO_LOCAL_CAPABILITY_ID.IMAGE,
          model: body?.model ?? null,
          input: body,
        });
        sendJson(res, 202, { id: job.id, status: job.status });
        return;
      }

      if (method === "POST" && pathname === "/sdcpp/v1/vid_gen") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const body = await readJsonBody(req);
        const backend = resolveVideoBackend(env, storageConfig);
        if (!backend.supported) {
          sendJson(res, 409, { ok: false, code: backend.code, error: backend.message });
          return;
        }
        const job = enqueueJob({
          capability: VOO_LOCAL_CAPABILITY_ID.VIDEO,
          model: body?.model ?? "minimax-h3-pruned-q4",
          input: body,
        });
        sendJson(res, 202, { id: job.id, status: job.status });
        return;
      }

      const sdJobMatch = /^\/sdcpp\/v1\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && sdJobMatch) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const job = jobs.get(decodeURIComponent(sdJobMatch[1]));
        if (!job) {
          sendJson(res, 404, { ok: false, error: "job_not_found" });
          return;
        }
        sendJson(res, 200, {
          id: job.id,
          status: job.status,
          result: job.result,
          error: job.error,
        });
        return;
      }

      const sdCancelMatch = /^\/sdcpp\/v1\/jobs\/([^/]+)\/cancel$/.exec(pathname);
      if (method === "POST" && sdCancelMatch) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const result = cancelJob(decodeURIComponent(sdCancelMatch[1]));
        sendJson(res, result.ok ? 200 : 404, result);
        return;
      }

      if (method === "GET" && pathname === "/runtimes") {
        sendJson(res, 200, {
          ok: true,
          platform,
          arch,
          runtimes: getRuntimesSnapshot(),
        });
        return;
      }

      const installRuntimeMatch = /^\/runtimes\/([^/]+)\/install$/.exec(pathname);
      if (method === "POST" && installRuntimeMatch) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const runtimeId = decodeURIComponent(installRuntimeMatch[1]);
        const body = await readJsonBody(req);
        const result = startRuntimeInstall(runtimeId, body);
        sendJson(
          res,
          result.ok ? (result.alreadyInstalled ? 200 : 202) : result.statusCode || 400,
          result,
        );
        return;
      }

      if (method === "POST" && pathname === "/v1/chat/completions") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const body = await readJsonBody(req);
        const upstreamBody =
          body && typeof body === "object" && body.chat_template_kwargs === undefined
            ? { ...body, chat_template_kwargs: { enable_thinking: false } }
            : body;
        const abortController = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) abortController.abort();
        });
        let releaseChat;
        try {
          await waitForGpuMemory(abortController.signal, "chat");
          releaseChat = await gpuLease.acquire("chat", abortController.signal);
        } catch {
          res.statusCode = 499;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, error: "cancelled" }));
          return;
        }
        try {
        let upstream;
        try {
          // Own the GPU slot before loading: a load that starts outside the
          // lease can race an image job for the same VRAM.
          upstream = await ensureLlamaLlmUpstream(body?.model || "");
        } catch (error) {
          res.statusCode = error?.statusCode || 503;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify(localEngineErrorPayload(error)));
          return;
        }
        if (abortController.signal.aborted) {
          res.statusCode = 499;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, error: "cancelled" }));
          return;
        }
        // --fit-target is a request, not a guarantee: verify the loaded model
        // actually left the production reserve free before serving.
        gpuMemory.invalidate();
        const afterLoad = await gpuMemory.read();
        if (shouldWaitForGpuMemory(afterLoad)) {
          await stopLlamaLlmRuntime();
          res.statusCode = 503;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              ok: false,
              code: "localEngine.gpuInsufficient",
              error: `Local LLM left less than the ${afterLoad?.reserveMiB ?? DEFAULT_GPU_RESERVE_MIB} MiB GPU reserve free.`,
              memory: afterLoad,
            }),
          );
          return;
        }
        const targetUrl = `${upstream.replace(/\/+$/, "")}/v1/chat/completions`;
        let upstreamResp;
        try {
          upstreamResp = await fetchImpl(targetUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(upstreamBody),
            signal: abortController.signal,
          });
        } catch (error) {
          const oom = gpuOutOfMemoryError(error?.message);
          if (!oom) throw error;
          res.statusCode = 503;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, code: oom.code, error: oom.message }));
          return;
        }
        if (upstreamResp.status === 500) {
          const errText = await upstreamResp.text();
          const oom = gpuOutOfMemoryError(errText);
          if (/Failed to parse tool call arguments as JSON/i.test(errText)) {
            upstreamResp = await fetchImpl(targetUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...upstreamBody, temperature: 0.1 }),
              signal: abortController.signal,
            });
          } else if (oom) {
            res.statusCode = 503;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ ok: false, code: oom.code, error: oom.message }));
            return;
          } else {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(errText);
            return;
          }
        }
        const contentType =
          upstreamResp.headers.get("content-type") || "application/json; charset=utf-8";
        res.statusCode = upstreamResp.status;
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "no-cache");
        if (!upstreamResp.body) {
          res.end(await upstreamResp.text());
          return;
        }
        const reader = upstreamResp.body.getReader();
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) res.write(Buffer.from(value));
          }
        } finally {
          reader.releaseLock();
          res.end();
        }
        } finally {
          releaseChat();
        }
        return;
      }

      if (method === "POST" && pathname === "/v1/images/generations") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const body = await readJsonBody(req);
        const upstream = await ensureSdServerUpstream(body?.model || "");
        const targetUrl = `${upstream.replace(/\/+$/, "")}/v1/images/generations`;
        const abortController = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) abortController.abort();
        });
        let releaseImage;
        try {
          await waitForGpuMemory(abortController.signal, "image");
          releaseImage = await gpuLease.acquire("image", abortController.signal);
        } catch {
          res.statusCode = 499;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, error: "cancelled" }));
          return;
        }
        try {
        let upstreamResp;
        try {
          upstreamResp = await fetchImpl(targetUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: abortController.signal,
          });
        } catch (error) {
          const oom = gpuOutOfMemoryError(error?.message);
          if (!oom) throw error;
          res.statusCode = 503;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, code: oom.code, error: oom.message }));
          return;
        }
        const text = await upstreamResp.text();
        const oom = upstreamResp.status >= 500 ? gpuOutOfMemoryError(text) : null;
        if (oom) {
          res.statusCode = 503;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, code: oom.code, error: oom.message }));
          return;
        }
        const contentType =
          upstreamResp.headers.get("content-type") || "application/json; charset=utf-8";
        res.statusCode = upstreamResp.status;
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "no-cache");
        res.end(text);
        } finally {
          releaseImage();
        }
        return;
      }

      if (method === "POST" && pathname === "/v1/unlimited-svg/chat/completions") {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const body = await readJsonBody(req);
        const upstream = await ensureUnlimitedSvgUpstream();
        const targetUrl = `${upstream.replace(/\/+$/, "")}/v1/chat/completions`;
        const abortController = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) abortController.abort();
        });
        const upstreamResp = await fetchImpl(targetUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: abortController.signal,
        });
        const contentType =
          upstreamResp.headers.get("content-type") || "application/json; charset=utf-8";
        res.statusCode = upstreamResp.status;
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "no-cache");
        if (!upstreamResp.body) {
          res.end(await upstreamResp.text());
          return;
        }
        const reader = upstreamResp.body.getReader();
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) res.write(Buffer.from(value));
          }
        } finally {
          reader.releaseLock();
          res.end();
        }
        return;
      }

      if (pathname.startsWith("/remote-server/")) {
        if (!isAuthorizedToken(req)) {
          sendJson(res, 401, { ok: false, error: "unauthorized" });
          return;
        }
        const mgr = getRemoteServerManager();
        if (pathname === "/remote-server/status" && method === "GET") {
          sendJson(res, 200, await mgr.getStatus());
          return;
        }
        if (pathname === "/remote-server/transports" && method === "GET") {
          sendJson(res, 200, { ok: true, transports: await mgr.detectTransports() });
          return;
        }
        if (pathname === "/remote-server/start" && method === "POST") {
          const body = await readJsonBody(req);
          try {
            sendJson(res, 200, await mgr.start(body || {}));
          } catch (error) {
            sendJson(res, 200, {
              ok: false,
              code: "remoteServer.startFailed",
              detail: String(error?.message || error),
            });
          }
          return;
        }
        if (pathname === "/remote-server/stop" && method === "POST") {
          sendJson(res, 200, await mgr.stop());
          return;
        }
        if (pathname === "/remote-server/regenerate-pair" && method === "POST") {
          sendJson(res, 200, await mgr.regeneratePairCode());
          return;
        }
        if (pathname === "/remote-server/collab-meta" && method === "POST") {
          const body = await readJsonBody(req);
          sendJson(res, 200, await mgr.setCollabMeta(body || {}));
          return;
        }
        if (pathname === "/remote-server/pair" && method === "POST") {
          const body = await readJsonBody(req);
          sendJson(res, 200, await mgr.pairRemoteServer(body || {}));
          return;
        }
        if (pathname === "/remote-server/request" && method === "POST") {
          const body = await readJsonBody(req);
          sendJson(res, 200, await mgr.proxyRemoteRequest(body || {}));
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: "not_found", path: pathname });
    } catch (error) {
      sendJson(res, error?.statusCode || 500, localEngineErrorPayload(error));
    }
  });

  let actualPort = effectivePort;
  let running = false;
  let remoteServerManager = null;

  function getRemoteServerManager() {
    if (!remoteServerManager) {
      remoteServerManager = createRemoteServerManager({
        getLocalEngineManager: () => ({
          getStatus: async () => ({
            serving: running,
            endpoint: `http://${safeHost}:${actualPort}`,
            token: masterToken,
            models: getModelsSnapshot(),
          }),
          ensureRunning: async () => ({
            serving: running,
            endpoint: `http://${safeHost}:${actualPort}`,
            token: masterToken,
          }),
        }),
      });
    }
    return remoteServerManager;
  }

  return {
    async start() {
      if (running) {
        return {
          host: safeHost,
          port: actualPort,
          endpoint: `http://${safeHost}:${actualPort}`,
          token: masterToken,
          pairCode: activePairCode,
          modelsRoot: storageConfig.modelsRoot,
        };
      }
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.off("listening", onListening);
          reject(err);
        };
        const onListening = () => {
          server.off("error", onError);
          const addr = server.address();
          actualPort = typeof addr === "object" && addr ? addr.port : effectivePort;
          running = true;
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(effectivePort, safeHost);
      });
      return {
        host: safeHost,
        port: actualPort,
        endpoint: `http://${safeHost}:${actualPort}`,
        token: masterToken,
        pairCode: activePairCode,
        modelsRoot: storageConfig.modelsRoot,
      };
    },

    async stop() {
      if (idleTimer) clearInterval(idleTimer);
      for (const state of downloads.values()) {
        if (state.status === "downloading") state.controller.abort();
      }
      for (const job of jobs.values()) {
        if (job.status === "queued" || job.status === "processing") {
          job.abortController.abort();
        }
      }
      await stopUnlimitedSvgRuntime();
      await stopSdServerRuntime();
      await stopLlamaLlmRuntime();
      for (const state of runtimeDownloads.values()) {
        if (state.status === "downloading") state.controller?.abort?.();
      }
      if (remoteServerManager) {
        await remoteServerManager.dispose?.().catch(() => {});
        remoteServerManager = null;
      }
      if (!injectedHy3dManager) {
        await hy3dManager.dispose?.();
      }
      if (!running) return;
      running = false;
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },

    getPort: () => actualPort,
    getEndpoint: () => `http://${safeHost}:${actualPort}`,
    getToken: () => masterToken,
    getPairCode: () => activePairCode,
    getModelsRoot: () => storageConfig.modelsRoot,
    getHealthSnapshot,
    getCapabilitiesSnapshot,
    getModelsSnapshot,
    setStorageConfig,
    sweepIdleModels,
    getLoadedModelsCount: () => loadedModels.size,
  };
}
