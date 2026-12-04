/**
 * Native Swift Hunyuan3D-Swift (`hy3d` + `mlx.metallib`) sidecar manager and
 * Electron IPC handlers.
 *
 * Keeps all heavy binaries and model weights on user-configured external paths
 * (defaulting to `/Volumes/TD/env/hunyuan3d-swift/bin/hy3d` and
 * `/Volumes/TD/models/hunyuan3d-mlx`), runs at most one `hy3d` process at a
 * time via a FIFO queue to avoid unified-memory contention, streams real-time
 * unbuffered progress to the renderer, and supports cancellation & timeouts.
 */

import { execFileSync, spawn as nodeSpawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  HY3D_DEFAULT_BINARY_CANDIDATES,
  HY3D_DEFAULT_PAINT_SLOT,
  HY3D_DEFAULT_SHAPE_SLOT,
  HY3D_DEFAULT_WEIGHTS_DIR,
  HY3D_IPC_CHANNEL,
  HY3D_MODE,
  HY3D_MODEL_SLOTS,
  HY3D_PAINT_MODEL,
  getHy3dModelSlot,
  inspectGlbBuffer,
  isHy3dHighMemoryRisk,
  parseHy3dOutputLine,
} from "../src/shared/hy3d_swift_contract.js";
import { isAuthorizedSender } from "./local_backend_bridge.js";

const CONFIG_FILENAME = "hy3d-swift-config.json";
const DEFAULT_SHAPE_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_GENERATE_TIMEOUT_MS = 30 * 60 * 1000;
const KILL_GRACE_MS = 2000;

function isFileSafe(fsImpl, target) {
  try {
    return Boolean(target) && fsImpl.existsSync(target) && fsImpl.statSync(target).isFile();
  } catch {
    return false;
  }
}

function isDirSafe(fsImpl, target) {
  try {
    return Boolean(target) && fsImpl.existsSync(target) && fsImpl.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function realpathSafe(fsImpl, target) {
  try {
    return fsImpl.realpathSync(target);
  } catch {
    return target;
  }
}

function sanitizePathString(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("\0") || trimmed.includes("\n") || trimmed.includes("\r")) {
    return "";
  }
  return trimmed;
}

function directorySizeBytes(fsImpl, dirPath, maxDepth = 2) {
  if (!isDirSafe(fsImpl, dirPath)) return 0;
  let total = 0;
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fsImpl.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      try {
        if (entry.isFile()) {
          total += fsImpl.statSync(full).size;
        } else if (entry.isDirectory() && depth < maxDepth) {
          walk(full, depth + 1);
        }
      } catch {
        // ignore unreadable entries
      }
    }
  };
  walk(dirPath, 0);
  return total;
}

function findMetallibForBinary(fsImpl, binaryPath) {
  if (!binaryPath) return null;
  const dirs = new Set([path.dirname(binaryPath)]);
  const resolved = realpathSafe(fsImpl, binaryPath);
  if (resolved) dirs.add(path.dirname(resolved));

  for (const dir of dirs) {
    const direct = path.join(dir, "mlx.metallib");
    if (isFileSafe(fsImpl, direct)) return direct;
    const bundled = path.join(
      dir,
      "mlx-swift_Cmlx.bundle",
      "Contents",
      "Resources",
      "default.metallib",
    );
    if (isFileSafe(fsImpl, bundled)) return bundled;
    const defaultDirect = path.join(dir, "default.metallib");
    if (isFileSafe(fsImpl, defaultDirect)) return defaultDirect;
  }
  return null;
}

function findShapeCheckpoint(fsImpl, dirPath) {
  if (!dirPath) return null;
  if (dirPath.endsWith(".safetensors") && isFileSafe(fsImpl, dirPath)) {
    return dirPath;
  }
  if (!isDirSafe(fsImpl, dirPath)) return null;
  const preferred = path.join(dirPath, "model.fp16.safetensors");
  if (isFileSafe(fsImpl, preferred)) return preferred;
  try {
    const entries = fsImpl.readdirSync(dirPath);
    const match = entries.find((name) => name.endsWith(".safetensors"));
    if (match) {
      const full = path.join(dirPath, match);
      if (isFileSafe(fsImpl, full)) return full;
    }
  } catch {
    // ignore
  }
  return null;
}

function hasPaintWeights(fsImpl, dirPath, paintModel) {
  if (!isDirSafe(fsImpl, dirPath)) return false;
  const expectedSubdirs =
    paintModel === HY3D_PAINT_MODEL.PBR
      ? ["hunyuan3d-paintpbr-v2-1", "hunyuan3d-paint-v2-1"]
      : ["hunyuan3d-paint-v2-0"];
  for (const sub of expectedSubdirs) {
    if (isDirSafe(fsImpl, path.join(dirPath, sub))) return true;
  }
  try {
    const entries = fsImpl.readdirSync(dirPath);
    return entries.some((name) => name.endsWith(".safetensors"));
  } catch {
    return false;
  }
}

function detectMacProxyEnv(env) {
  if (env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || env.ALL_PROXY) {
    return {};
  }
  if (process.platform !== "darwin") return {};
  try {
    const out = execFileSync("scutil", ["--proxy"], {
      encoding: "utf8",
      timeout: 2000,
    });
    const httpsEnable = /HTTPSEnable\s*:\s*1/.test(out);
    const httpsHost = /HTTPSProxy\s*:\s*(\S+)/.exec(out)?.[1];
    const httpsPort = /HTTPSPort\s*:\s*(\d+)/.exec(out)?.[1];
    if (httpsEnable && httpsHost && httpsPort) {
      const url = `http://${httpsHost}:${httpsPort}`;
      return { HTTPS_PROXY: url, HTTP_PROXY: url };
    }
    const httpEnable = /HTTPEnable\s*:\s*1/.test(out);
    const httpHost = /HTTPProxy\s*:\s*(\S+)/.exec(out)?.[1];
    const httpPort = /HTTPPort\s*:\s*(\d+)/.exec(out)?.[1];
    if (httpEnable && httpHost && httpPort) {
      const url = `http://${httpHost}:${httpPort}`;
      return { HTTPS_PROXY: url, HTTP_PROXY: url };
    }
  } catch {
    // system proxy detection is best-effort
  }
  return {};
}

function decodeInputImageToBuffer(options = {}) {
  if (typeof options.imageBase64 === "string" && options.imageBase64.trim()) {
    return {
      ext: ".png",
      buffer: Buffer.from(options.imageBase64.trim(), "base64"),
    };
  }
  if (typeof options.imageDataUrl === "string" && options.imageDataUrl.trim()) {
    const match = /^data:image\/([a-z0-9.+-]+);base64,(.+)$/i.exec(
      options.imageDataUrl.trim(),
    );
    if (!match) return null;
    const rawExt = match[1].toLowerCase();
    const ext = rawExt === "jpeg" ? ".jpg" : rawExt === "webp" ? ".webp" : ".png";
    return {
      ext,
      buffer: Buffer.from(match[2], "base64"),
    };
  }
  return null;
}

function boundedInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === "") return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function boundedFloat(value, fallback, min, max) {
  if (value === undefined || value === null || value === "") return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Builds the validated CLI argument array for `hy3d`.
 */
export function buildHy3dArgs({
  mode = HY3D_MODE.SHAPE,
  inputImagePath,
  inputMeshPath = null,
  outputGlbPath,
  shapeWeightsPath,
  paintWeightsPath = null,
  steps,
  guidance,
  octree,
  quantize,
  seed,
  paintModel = HY3D_PAINT_MODEL.RGB,
  paintSteps,
  res,
  tex,
  noSuperres = false,
}) {
  if (mode === HY3D_MODE.SHAPE) {
    const args = [
      "shape",
      inputImagePath,
      "-o",
      outputGlbPath,
      "--weights",
      shapeWeightsPath,
    ];
    if (steps != null) args.push("--steps", String(boundedInt(steps, 30, 1, 100)));
    if (guidance != null) args.push("--guidance", String(boundedFloat(guidance, 5.0, 0, 20)));
    if (octree != null) args.push("--octree", String(boundedInt(octree, 256, 64, 512)));
    if (quantize === 4 || quantize === 8) args.push("--quantize", String(quantize));
    if (seed != null && seed !== "") {
      args.push("--seed", String(boundedInt(seed, 0, 0, 2147483647)));
    }
    return args;
  }

  if (mode === HY3D_MODE.GENERATE) {
    const normalizedPaintModel =
      paintModel === HY3D_PAINT_MODEL.PBR ? HY3D_PAINT_MODEL.PBR : HY3D_PAINT_MODEL.RGB;
    const args = [
      "generate",
      inputImagePath,
      "-o",
      outputGlbPath,
      "--shape-weights",
      shapeWeightsPath,
      "--paint-weights",
      paintWeightsPath,
      "--paint-model",
      normalizedPaintModel,
    ];
    if (steps != null) args.push("--steps", String(boundedInt(steps, 30, 1, 100)));
    if (guidance != null) args.push("--guidance", String(boundedFloat(guidance, 5.0, 0, 20)));
    if (octree != null) args.push("--octree", String(boundedInt(octree, 256, 64, 512)));
    if (quantize === 4 || quantize === 8) args.push("--quantize", String(quantize));
    if (paintSteps != null) args.push("--paint-steps", String(boundedInt(paintSteps, 15, 1, 60)));
    if (res != null) args.push("--res", String(boundedInt(res, 512, 256, 1024)));
    if (tex != null) args.push("--tex", String(boundedInt(tex, 2048, 512, 4096)));
    if (noSuperres) args.push("--no-superres");
    if (seed != null && seed !== "") {
      args.push("--seed", String(boundedInt(seed, 0, 0, 2147483647)));
    }
    return args;
  }

  if (mode === HY3D_MODE.PAINT) {
    const normalizedPaintModel =
      paintModel === HY3D_PAINT_MODEL.PBR ? HY3D_PAINT_MODEL.PBR : HY3D_PAINT_MODEL.RGB;
    const args = [
      "paint",
      inputMeshPath,
      inputImagePath,
      "-o",
      outputGlbPath,
      "--weights",
      paintWeightsPath,
      "--model",
      normalizedPaintModel,
    ];
    if (paintSteps != null) args.push("--steps", String(boundedInt(paintSteps, 15, 1, 60)));
    if (res != null) args.push("--res", String(boundedInt(res, 512, 256, 1024)));
    if (tex != null) args.push("--tex", String(boundedInt(tex, 2048, 512, 4096)));
    if (noSuperres) args.push("--no-superres");
    if (seed != null && seed !== "") {
      args.push("--seed", String(boundedInt(seed, 0, 0, 2147483647)));
    }
    return args;
  }

  throw new Error(`Unsupported hy3d mode: ${String(mode)}`);
}

/**
 * Creates a testable manager for the native `hy3d` Swift sidecar.
 */
export function createHy3dSwiftManager({
  userDataDir = null,
  resourcesPath = process.resourcesPath || null,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  totalMemoryBytes = os.totalmem(),
  fsImpl = fs,
  spawnImpl = nodeSpawn,
  tempRoot = os.tmpdir(),
  onProgress = () => {},
  onDownloadProgress = () => {},
} = {}) {
  const configPath = userDataDir ? path.join(userDataDir, CONFIG_FILENAME) : null;
  let cachedConfig = loadConfig();

  // Single-task FIFO queue state
  let activeJob = null;
  const queuedJobs = [];

  // Active weight download state
  let activeDownload = null;

  function loadConfig() {
    if (!configPath) return { binaryPath: "", weightsDir: "" };
    try {
      if (fsImpl.existsSync(configPath)) {
        const parsed = JSON.parse(fsImpl.readFileSync(configPath, "utf8"));
        return {
          binaryPath: sanitizePathString(parsed?.binaryPath),
          weightsDir: sanitizePathString(parsed?.weightsDir),
        };
      }
    } catch {
      // fall through to defaults
    }
    return { binaryPath: "", weightsDir: "" };
  }

  function saveConfig(next = {}) {
    const merged = {
      binaryPath:
        next.binaryPath !== undefined
          ? sanitizePathString(next.binaryPath)
          : cachedConfig.binaryPath,
      weightsDir:
        next.weightsDir !== undefined
          ? sanitizePathString(next.weightsDir)
          : cachedConfig.weightsDir,
    };
    cachedConfig = merged;
    if (configPath) {
      try {
        fsImpl.mkdirSync(path.dirname(configPath), { recursive: true });
        fsImpl.writeFileSync(configPath, JSON.stringify(merged, null, 2), "utf8");
      } catch {
        // non-fatal if userDataDir is read-only in tests
      }
    }
    return { ...cachedConfig };
  }

  function resolveBinary(overrideBinaryPath = "") {
    const candidates = [];
    const explicit = sanitizePathString(overrideBinaryPath) || cachedConfig.binaryPath;
    if (explicit) candidates.push({ path: explicit, source: "custom" });

    const envBin = sanitizePathString(env.VOO_HY3D_BIN);
    if (envBin) candidates.push({ path: envBin, source: "env" });

    if (resourcesPath) {
      candidates.push({
        path: path.join(resourcesPath, "hy3d", "hy3d"),
        source: "bundled",
      });
    }

    for (const externalPath of HY3D_DEFAULT_BINARY_CANDIDATES) {
      candidates.push({ path: externalPath, source: "external" });
    }

    const pathEntries = (env.PATH || "").split(path.delimiter).filter(Boolean);
    for (const dir of pathEntries) {
      candidates.push({ path: path.join(dir, "hy3d"), source: "path" });
    }

    for (const candidate of candidates) {
      if (isFileSafe(fsImpl, candidate.path)) {
        return {
          found: true,
          path: candidate.path,
          realPath: realpathSafe(fsImpl, candidate.path),
          source: candidate.source,
        };
      }
    }

    return {
      found: false,
      path: explicit || HY3D_DEFAULT_BINARY_CANDIDATES[0],
      realPath: null,
      source: explicit ? "custom" : null,
    };
  }

  function resolveWeightsDir(overrideWeightsDir = "") {
    return (
      sanitizePathString(overrideWeightsDir) ||
      cachedConfig.weightsDir ||
      sanitizePathString(env.VOO_HY3D_WEIGHTS_DIR) ||
      HY3D_DEFAULT_WEIGHTS_DIR
    );
  }

  function inspectSlots(weightsDir) {
    return HY3D_MODEL_SLOTS.map((slot) => {
      const slotDir = path.join(weightsDir, slot.subdir);
      let ready = false;
      let resolvedPath = slotDir;

      if (slot.kind === "shape") {
        const directCheckpoint = findShapeCheckpoint(fsImpl, slotDir);
        if (directCheckpoint) {
          ready = true;
          resolvedPath = slotDir;
        } else if (
          slot.id === HY3D_DEFAULT_SHAPE_SLOT &&
          path.basename(weightsDir) === slot.subdir &&
          findShapeCheckpoint(fsImpl, weightsDir)
        ) {
          ready = true;
          resolvedPath = weightsDir;
        }
      } else {
        if (hasPaintWeights(fsImpl, slotDir, slot.paintModel)) {
          ready = true;
          resolvedPath = slotDir;
        } else if (hasPaintWeights(fsImpl, weightsDir, slot.paintModel)) {
          ready = true;
          resolvedPath = weightsDir;
        }
      }

      const sizeBytes = ready ? directorySizeBytes(fsImpl, resolvedPath) : 0;
      return {
        id: slot.id,
        kind: slot.kind,
        labelKey: slot.labelKey,
        repo: slot.repo,
        path: resolvedPath,
        ready,
        sizeBytes,
        peakMemoryGb: slot.peakMemoryGb,
        highMemory: slot.highMemory,
        recommended: slot.recommended,
        defaultSteps: slot.defaultSteps,
        defaultOctree: slot.defaultOctree ?? null,
        paintModel: slot.paintModel ?? null,
      };
    });
  }

  function getStatus(overrides = {}) {
    const supported = platform === "darwin" && arch === "arm64";
    const binary = resolveBinary(overrides.binaryPath);
    const metallibPath = binary.found ? findMetallibForBinary(fsImpl, binary.path) : null;
    const metallibFound = Boolean(metallibPath);
    const effectiveWeightsDir = resolveWeightsDir(overrides.weightsDir);
    const weightsDirExists = isDirSafe(fsImpl, effectiveWeightsDir);
    const slots = inspectSlots(effectiveWeightsDir);
    const anyShapeReady = slots.some((slot) => slot.kind === "shape" && slot.ready);

    return {
      supported,
      platform,
      arch,
      totalMemoryBytes,
      highMemoryWarningForPaint: isHy3dHighMemoryRisk(
        totalMemoryBytes,
        HY3D_MODE.GENERATE,
      ),
      config: { ...cachedConfig },
      effectiveBinaryPath: binary.path,
      binarySource: binary.source,
      binaryFound: binary.found,
      metallibPath,
      metallibFound,
      effectiveWeightsDir,
      weightsDirExists,
      slots,
      ready: supported && binary.found && metallibFound && anyShapeReady,
      queue: {
        activeJobId: activeJob?.jobId ?? null,
        queuedCount: queuedJobs.length,
      },
      downloadingSlotId: activeDownload?.slotId ?? null,
    };
  }

  function emitProgress(payload) {
    try {
      onProgress(payload);
    } catch {
      // listener errors must not abort inference
    }
  }

  function emitDownloadProgress(payload) {
    try {
      onDownloadProgress(payload);
    } catch {
      // ignore listener errors
    }
  }

  function terminateChild(child) {
    if (!child || child.killed) return;
    try {
      child.kill("SIGTERM");
    } catch {
      return;
    }
    const timer = setTimeout(() => {
      try {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill("SIGKILL");
        }
      } catch {
        // already dead
      }
    }, KILL_GRACE_MS);
    timer.unref?.();
  }

  async function executeJob(job) {
    const { jobId, options } = job;
    const mode = options.mode || HY3D_MODE.SHAPE;
    const status = getStatus({
      binaryPath: options.binaryPath,
      weightsDir: options.weightsDir,
    });

    if (!status.supported) {
      return {
        ok: false,
        jobId,
        code: "hy3d.unsupportedPlatform",
        detail: `${status.platform}/${status.arch}`,
      };
    }
    if (!status.binaryFound) {
      return {
        ok: false,
        jobId,
        code: "hy3d.binaryMissing",
        detail: status.effectiveBinaryPath,
      };
    }
    if (!status.metallibFound) {
      return {
        ok: false,
        jobId,
        code: "hy3d.metallibMissing",
        detail: path.dirname(status.effectiveBinaryPath),
      };
    }

    const shapeSlotId = options.shapeSlot || HY3D_DEFAULT_SHAPE_SLOT;
    const paintSlotId = options.paintSlot || HY3D_DEFAULT_PAINT_SLOT;
    const shapeSlot = status.slots.find((s) => s.id === shapeSlotId) ?? null;
    const paintSlot = status.slots.find((s) => s.id === paintSlotId) ?? null;

    if ((mode === HY3D_MODE.SHAPE || mode === HY3D_MODE.GENERATE) && !shapeSlot?.ready) {
      return {
        ok: false,
        jobId,
        code: "hy3d.weightsMissing",
        detail: shapeSlot?.path || path.join(status.effectiveWeightsDir, shapeSlotId),
        missingSlot: shapeSlotId,
      };
    }
    if ((mode === HY3D_MODE.GENERATE || mode === HY3D_MODE.PAINT) && !paintSlot?.ready) {
      return {
        ok: false,
        jobId,
        code: "hy3d.weightsMissing",
        detail: paintSlot?.path || path.join(status.effectiveWeightsDir, paintSlotId),
        missingSlot: paintSlotId,
      };
    }

    const workDir = path.join(tempRoot, `voo-hy3d-${jobId}`);
    fsImpl.mkdirSync(workDir, { recursive: true });
    let inputImagePath = sanitizePathString(options.imagePath);
    let inputMeshPath = sanitizePathString(options.meshPath);
    const keepOutput = Boolean(sanitizePathString(options.outputPath));
    const outputGlbPath =
      sanitizePathString(options.outputPath) || path.join(workDir, "output.glb");

    try {
      if (!inputImagePath) {
        const decoded = decodeInputImageToBuffer(options);
        if (!decoded || decoded.buffer.byteLength === 0) {
          return { ok: false, jobId, code: "hy3d.invalidInput", detail: "imageRequired" };
        }
        inputImagePath = path.join(workDir, `input${decoded.ext}`);
        fsImpl.writeFileSync(inputImagePath, decoded.buffer);
      } else if (!isFileSafe(fsImpl, inputImagePath)) {
        return { ok: false, jobId, code: "hy3d.invalidInput", detail: inputImagePath };
      }

      if (mode === HY3D_MODE.PAINT && !isFileSafe(fsImpl, inputMeshPath)) {
        return { ok: false, jobId, code: "hy3d.invalidInput", detail: "meshRequired" };
      }

      fsImpl.mkdirSync(path.dirname(outputGlbPath), { recursive: true });

      const paintModel =
        options.paintModel ||
        paintSlot?.paintModel ||
        HY3D_PAINT_MODEL.RGB;

      const cliArgs = buildHy3dArgs({
        mode,
        inputImagePath,
        inputMeshPath,
        outputGlbPath,
        shapeWeightsPath: shapeSlot?.path,
        paintWeightsPath: paintSlot?.path,
        steps: options.steps ?? shapeSlot?.defaultSteps,
        guidance: options.guidance,
        octree: options.octree ?? shapeSlot?.defaultOctree,
        quantize: options.quantize,
        seed: options.seed,
        paintModel,
        paintSteps: options.paintSteps,
        res: options.res,
        tex: options.tex,
        noSuperres: Boolean(options.noSuperres),
      });

      const binaryRealPath = realpathSafe(fsImpl, status.effectiveBinaryPath);
      const runCwd = path.dirname(binaryRealPath);
      const timeoutMs = boundedInt(
        options.timeoutMs,
        mode === HY3D_MODE.SHAPE ? DEFAULT_SHAPE_TIMEOUT_MS : DEFAULT_GENERATE_TIMEOUT_MS,
        5_000,
        2 * 60 * 60 * 1000,
      );

      emitProgress({
        jobId,
        mode,
        phase: "starting",
        percent: 0,
        stage: "starting",
      });

      const startedAt = Date.now();
      const result = await new Promise((resolve) => {
        const child = spawnImpl(binaryRealPath, cliArgs, {
          cwd: runCwd,
          stdio: ["ignore", "pipe", "pipe"],
          env: { ...env, LLVM_PROFILE_FILE: "/dev/null" },
        });
        job.child = child;

        let stdoutBuf = "";
        let stderrBuf = "";
        const stderrLines = [];
        let stageIndex = 1;
        let vertices = null;
        let faces = null;
        let durationSec = null;
        let oomDetected = false;
        let timedOut = false;

        const timer = setTimeout(() => {
          timedOut = true;
          terminateChild(child);
        }, timeoutMs);
        timer.unref?.();

        const handleLine = (line, stream) => {
          const parsed = parseHy3dOutputLine(line, { mode, stageIndex });
          if (!parsed) return;
          if (parsed.kind === "stage") {
            stageIndex = parsed.stageIndex;
            if (parsed.vertices != null) vertices = parsed.vertices;
            if (parsed.faces != null) faces = parsed.faces;
            emitProgress({
              jobId,
              mode,
              phase: parsed.phase,
              percent: parsed.percent,
              stage: parsed.stage,
              stream,
            });
          } else if (parsed.kind === "progress") {
            emitProgress({
              jobId,
              mode,
              phase: parsed.phase,
              percent: parsed.percent,
              stage: parsed.stage,
              stream,
            });
          } else if (parsed.kind === "summary") {
            vertices = parsed.vertices;
            faces = parsed.faces;
            durationSec = parsed.durationSec;
            emitProgress({
              jobId,
              mode,
              phase: "done",
              percent: 100,
              stage: parsed.stage,
              vertices,
              faces,
              durationSec,
              stream,
            });
          } else if (parsed.kind === "error") {
            if (parsed.isOom) oomDetected = true;
            stderrLines.push(parsed.message);
          } else if (stream === "stderr") {
            stderrLines.push(parsed.stage);
          }
        };

        const consumeChunk = (stream, chunk) => {
          const text = String(chunk);
          if (stream === "stdout") {
            stdoutBuf += text;
            const lines = stdoutBuf.split(/\r?\n/);
            stdoutBuf = lines.pop() ?? "";
            for (const line of lines) handleLine(line, "stdout");
          } else {
            stderrBuf += text;
            const lines = stderrBuf.split(/\r?\n/);
            stderrBuf = lines.pop() ?? "";
            for (const line of lines) handleLine(line, "stderr");
          }
        };

        child.stdout?.on("data", (chunk) => consumeChunk("stdout", chunk));
        child.stderr?.on("data", (chunk) => consumeChunk("stderr", chunk));

        child.on("error", (err) => {
          clearTimeout(timer);
          resolve({
            ok: false,
            jobId,
            code: "hy3d.binaryMissing",
            detail: String(err?.message || err),
          });
        });

        child.on("close", (code, signal) => {
          clearTimeout(timer);
          if (stdoutBuf.trim()) handleLine(stdoutBuf, "stdout");
          if (stderrBuf.trim()) handleLine(stderrBuf, "stderr");

          if (job.cancelled) {
            resolve({ ok: false, jobId, code: "hy3d.cancelled" });
            return;
          }
          if (timedOut) {
            resolve({
              ok: false,
              jobId,
              code: "hy3d.timeout",
              detail: `Timed out after ${Math.round(timeoutMs / 1000)}s`,
            });
            return;
          }
          if (oomDetected || code === 137 || signal === "SIGKILL") {
            resolve({
              ok: false,
              jobId,
              code: "hy3d.outOfMemory",
              detail: stderrLines.join("\n").trim() || `Process killed (${signal || code})`,
            });
            return;
          }
          if (code !== 0) {
            resolve({
              ok: false,
              jobId,
              code: "hy3d.processFailed",
              detail: stderrLines.join("\n").trim() || `hy3d exited with code ${code}`,
              exitCode: code,
            });
            return;
          }
          if (!isFileSafe(fsImpl, outputGlbPath)) {
            resolve({
              ok: false,
              jobId,
              code: "hy3d.noOutput",
              detail: outputGlbPath,
            });
            return;
          }
          const bytes = fsImpl.readFileSync(outputGlbPath);
          const glbInfo = inspectGlbBuffer(bytes);
          if (!glbInfo.valid) {
            resolve({
              ok: false,
              jobId,
              code: "hy3d.invalidGlb",
              detail: glbInfo.reason,
            });
            return;
          }
          resolve({
            ok: true,
            jobId,
            mode,
            shapeSlot: shapeSlotId,
            paintSlot: mode === HY3D_MODE.SHAPE ? null : paintSlotId,
            glbPath: keepOutput ? outputGlbPath : null,
            glbBase64: bytes.toString("base64"),
            sizeBytes: bytes.byteLength,
            meshCount: glbInfo.meshCount,
            vertices,
            faces,
            durationSec: durationSec ?? Number(((Date.now() - startedAt) / 1000).toFixed(1)),
          });
        });
      });

      return result;
    } finally {
      if (!keepOutput) {
        try {
          fsImpl.rmSync(workDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup failure
        }
      } else {
        // Keep the requested output file, but remove our temporary input image if created inside workDir.
        try {
          if (path.dirname(outputGlbPath) !== workDir) {
            fsImpl.rmSync(workDir, { recursive: true, force: true });
          }
        } catch {
          // ignore
        }
      }
    }
  }

  function pumpQueue() {
    if (activeJob || queuedJobs.length === 0) return;
    const next = queuedJobs.shift();
    if (!next || next.cancelled) {
      pumpQueue();
      return;
    }
    activeJob = next;
    void executeJob(next)
      .then((result) => {
        next.resolve(result);
      })
      .catch((error) => {
        next.resolve({
          ok: false,
          jobId: next.jobId,
          code: "hy3d.processFailed",
          detail: String(error?.message || error),
        });
      })
      .finally(() => {
        if (activeJob === next) activeJob = null;
        pumpQueue();
      });
  }

  function run(options = {}) {
    const jobId = options.jobId || `hy3d_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    return new Promise((resolve) => {
      const job = {
        jobId,
        options,
        cancelled: false,
        child: null,
        resolve,
      };
      if (activeJob) {
        emitProgress({
          jobId,
          mode: options.mode || HY3D_MODE.SHAPE,
          phase: "queued",
          percent: 0,
          stage: "queued",
          queuePosition: queuedJobs.length + 1,
        });
      }
      queuedJobs.push(job);
      pumpQueue();
    });
  }

  function cancel(jobId = null) {
    if (activeJob && (!jobId || activeJob.jobId === jobId)) {
      activeJob.cancelled = true;
      terminateChild(activeJob.child);
      return { ok: true, cancelledJobId: activeJob.jobId };
    }
    const idx = queuedJobs.findIndex((j) => !jobId || j.jobId === jobId);
    if (idx >= 0) {
      const [removed] = queuedJobs.splice(idx, 1);
      removed.cancelled = true;
      removed.resolve({ ok: false, jobId: removed.jobId, code: "hy3d.cancelled" });
      return { ok: true, cancelledJobId: removed.jobId };
    }
    return { ok: false, code: "hy3d.noActiveJob" };
  }

  async function downloadWeights({ slotId = HY3D_DEFAULT_SHAPE_SLOT, weightsDir } = {}) {
    const slot = getHy3dModelSlot(slotId);
    if (!slot || !Array.isArray(slot.files) || slot.files.length === 0) {
      return { ok: false, code: "hy3d.downloadUnsupported", detail: slotId };
    }
    if (activeDownload) {
      return { ok: false, code: "hy3d.downloadBusy", detail: activeDownload.slotId };
    }

    const baseDir = resolveWeightsDir(weightsDir);
    const targetDir = path.join(baseDir, slot.subdir);
    fsImpl.mkdirSync(targetDir, { recursive: true });

    const proxyEnv = detectMacProxyEnv(env);
    const dlState = { slotId, cancelled: false, child: null };
    activeDownload = dlState;

    try {
      for (let i = 0; i < slot.files.length; i += 1) {
        if (dlState.cancelled) {
          return { ok: false, code: "hy3d.cancelled" };
        }
        const filename = slot.files[i];
        const finalPath = path.join(targetDir, filename);
        const partPath = `${finalPath}.part`;
        if (isFileSafe(fsImpl, finalPath) && fsImpl.statSync(finalPath).size > 0) {
          emitDownloadProgress({
            slotId,
            file: filename,
            fileIndex: i + 1,
            fileCount: slot.files.length,
            percent: 100,
          });
          continue;
        }
        const url = `https://huggingface.co/${slot.repo}/resolve/main/${filename}`;
        const ok = await new Promise((resolve) => {
          const child = spawnImpl(
            "curl",
            ["-fSL", "-C", "-", "--progress-bar", "-o", partPath, url],
            {
              stdio: ["ignore", "pipe", "pipe"],
              env: { ...env, ...proxyEnv },
            },
          );
          dlState.child = child;
          let errLog = "";
          const onData = (chunk) => {
            const text = String(chunk);
            errLog += text;
            const pctMatches = [...text.matchAll(/(\d+(?:\.\d+)?)%/g)];
            if (pctMatches.length > 0) {
              const lastPct = Math.max(
                0,
                Math.min(100, Math.round(Number(pctMatches[pctMatches.length - 1][1]))),
              );
              emitDownloadProgress({
                slotId,
                file: filename,
                fileIndex: i + 1,
                fileCount: slot.files.length,
                percent: lastPct,
              });
            }
          };
          child.stderr?.on("data", onData);
          child.stdout?.on("data", onData);
          child.on("error", (err) => resolve({ ok: false, detail: String(err) }));
          child.on("close", (code) => {
            if (dlState.cancelled) {
              resolve({ ok: false, cancelled: true });
            } else if (code === 0 && isFileSafe(fsImpl, partPath)) {
              fsImpl.renameSync(partPath, finalPath);
              resolve({ ok: true });
            } else {
              resolve({ ok: false, detail: errLog.slice(-500) || `curl exited ${code}` });
            }
          });
        });

        if (!ok.ok) {
          return ok.cancelled
            ? { ok: false, code: "hy3d.cancelled" }
            : { ok: false, code: "hy3d.downloadFailed", detail: ok.detail };
        }
      }
      return {
        ok: true,
        slotId,
        path: targetDir,
        status: getStatus(),
      };
    } finally {
      activeDownload = null;
    }
  }

  function cancelDownload() {
    if (!activeDownload) return { ok: false, code: "hy3d.noActiveDownload" };
    activeDownload.cancelled = true;
    terminateChild(activeDownload.child);
    return { ok: true, slotId: activeDownload.slotId };
  }

  async function dispose() {
    while (queuedJobs.length > 0) {
      const removed = queuedJobs.shift();
      removed.cancelled = true;
      removed.resolve({ ok: false, jobId: removed.jobId, code: "hy3d.cancelled" });
    }
    if (activeJob) {
      activeJob.cancelled = true;
      terminateChild(activeJob.child);
    }
    if (activeDownload) {
      activeDownload.cancelled = true;
      terminateChild(activeDownload.child);
    }
  }

  return {
    getConfig: () => ({ ...cachedConfig }),
    setConfig: saveConfig,
    getStatus,
    run,
    cancel,
    downloadWeights,
    cancelDownload,
    dispose,
  };
}

/**
 * Registers Electron IPC handlers for the native `hy3d` sidecar.
 */
export function registerHy3dSwiftIpc(
  ipcMain,
  {
    app = {},
    dialog = null,
    getWindow = () => null,
    isAuthorized = isAuthorizedSender,
    resourcesPath = process.resourcesPath || null,
  } = {},
) {
  let userDataDir = null;
  try {
    userDataDir = app?.getPath?.("userData") || null;
  } catch {
    userDataDir = null;
  }

  const sendToRenderer = (channel, payload) => {
    try {
      const win = getWindow?.();
      if (win && !win.isDestroyed?.()) {
        win.webContents?.send?.(channel, payload);
      }
    } catch {
      // ignore if window already closed
    }
  };

  const manager = createHy3dSwiftManager({
    userDataDir,
    resourcesPath,
    onProgress: (payload) => sendToRenderer(HY3D_IPC_CHANNEL.PROGRESS_EVENT, payload),
    onDownloadProgress: (payload) =>
      sendToRenderer(HY3D_IPC_CHANNEL.DOWNLOAD_PROGRESS_EVENT, payload),
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.STATUS, async (_event, overrides) => {
    return manager.getStatus(overrides || {});
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.GET_CONFIG, async () => {
    return manager.getConfig();
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.SET_CONFIG, async (event, config) => {
    if (!isAuthorized(event)) {
      return { ok: false, code: "hy3d.unauthorized" };
    }
    const saved = manager.setConfig(config || {});
    return { ok: true, config: saved, status: manager.getStatus() };
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.CHOOSE_BINARY, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "hy3d.unauthorized" };
    if (!dialog?.showOpenDialog) return { ok: false, code: "hy3d.dialogUnavailable" };
    const current = manager.getStatus();
    const result = await dialog.showOpenDialog(getWindow?.() || undefined, {
      title: "Select hy3d Binary",
      defaultPath: path.dirname(current.effectiveBinaryPath || HY3D_DEFAULT_BINARY_CANDIDATES[0]),
      properties: ["openFile"],
    });
    if (result.canceled || !result.filePaths?.length) {
      return { ok: false, canceled: true };
    }
    const binaryPath = result.filePaths[0];
    manager.setConfig({ binaryPath });
    return { ok: true, binaryPath, status: manager.getStatus() };
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.CHOOSE_WEIGHTS_DIR, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "hy3d.unauthorized" };
    if (!dialog?.showOpenDialog) return { ok: false, code: "hy3d.dialogUnavailable" };
    const current = manager.getStatus();
    const result = await dialog.showOpenDialog(getWindow?.() || undefined, {
      title: "Select Hunyuan3D-MLX Weights Directory",
      defaultPath: current.effectiveWeightsDir || HY3D_DEFAULT_WEIGHTS_DIR,
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths?.length) {
      return { ok: false, canceled: true };
    }
    const weightsDir = result.filePaths[0];
    manager.setConfig({ weightsDir });
    return { ok: true, weightsDir, status: manager.getStatus() };
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.DOWNLOAD_WEIGHTS, async (event, options) => {
    if (!isAuthorized(event)) return { ok: false, code: "hy3d.unauthorized" };
    return await manager.downloadWeights(options || {});
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.CANCEL_DOWNLOAD, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "hy3d.unauthorized" };
    return manager.cancelDownload();
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.RUN, async (event, options) => {
    if (!isAuthorized(event)) return { ok: false, code: "hy3d.unauthorized" };
    return await manager.run(options || {});
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.CANCEL, async (event, jobId) => {
    if (!isAuthorized(event)) return { ok: false, code: "hy3d.unauthorized" };
    return manager.cancel(jobId || null);
  });

  ipcMain.handle(HY3D_IPC_CHANNEL.SAVE_GLB, async (event, { glbBase64, defaultName } = {}) => {
    if (!isAuthorized(event)) return { ok: false, code: "hy3d.unauthorized" };
    if (!dialog?.showSaveDialog) return { ok: false, code: "hy3d.dialogUnavailable" };
    if (typeof glbBase64 !== "string" || !glbBase64) {
      return { ok: false, code: "hy3d.invalidInput" };
    }
    const result = await dialog.showSaveDialog(getWindow?.() || undefined, {
      title: "Export 3D Model (.glb)",
      defaultPath: defaultName || "model.glb",
      filters: [{ name: "glTF Binary (.glb)", extensions: ["glb"] }],
    });
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    await fs.promises.writeFile(result.filePath, Buffer.from(glbBase64, "base64"));
    return { ok: true, filePath: result.filePath };
  });

  return {
    manager,
    dispose: () => manager.dispose(),
  };
}
