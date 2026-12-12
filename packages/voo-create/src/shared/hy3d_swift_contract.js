/**
 * Shared contract for native Swift Hunyuan3D-Swift (`hy3d` + `mlx.metallib`)
 * local image-to-3D sidecar integration.
 *
 * Pure JS (no Electron or DOM dependencies) so main process, preload,
 * renderer, and unit tests all share one source of truth.
 */

export const HY3D_IPC_CHANNEL = Object.freeze({
  STATUS: "voo:hy3d-status",
  GET_CONFIG: "voo:hy3d-get-config",
  SET_CONFIG: "voo:hy3d-set-config",
  CHOOSE_BINARY: "voo:hy3d-choose-binary",
  CHOOSE_WEIGHTS_DIR: "voo:hy3d-choose-weights-dir",
  DOWNLOAD_WEIGHTS: "voo:hy3d-download-weights",
  CANCEL_DOWNLOAD: "voo:hy3d-cancel-download",
  RUN: "voo:hy3d-run",
  CANCEL: "voo:hy3d-cancel",
  SAVE_GLB: "voo:hy3d-save-glb",
  PROGRESS_EVENT: "voo:hy3d-progress",
  DOWNLOAD_PROGRESS_EVENT: "voo:hy3d-download-progress",
});

export const HY3D_DEFAULT_WEIGHTS_DIR = "/Volumes/TD/models/hunyuan3d-mlx";

export const HY3D_DEFAULT_BINARY_CANDIDATES = Object.freeze([
  "/Volumes/TD/env/Hunyuan3D-Swift/bin/hy3d",
  "/Volumes/TD/env/hunyuan3d-swift/bin/hy3d",
  "/Volumes/TD/env/bin/hy3d",
  "/Volumes/TD/env/Hunyuan3D-Swift/.derivedData/Build/Products/Release/hy3d",
  "/Volumes/TD/env/Hunyuan3D-Swift/.build/release/hy3d",
]);

export const HY3D_MODE = Object.freeze({
  SHAPE: "shape",
  GENERATE: "generate",
  PAINT: "paint",
});

export const HY3D_PAINT_MODEL = Object.freeze({
  RGB: "rgb",
  PBR: "pbr",
});

/**
 * Curated weight slots matching ZimengXiong/Hunyuan3D-Swift.
 * `shape-small` is the default because it peaks at ~5.6 GB RAM and runs
 * smoothly on 24 GB Apple Silicon Macs.
 */
export const HY3D_MODEL_SLOTS = Object.freeze([
  Object.freeze({
    id: "shape-small",
    kind: "shape",
    labelKey: "hy3d.slot.shapeSmall",
    repo: "zimengxiong/hunyuan3d-mlx-shape-small",
    subdir: "shape-small",
    defaultSteps: 30,
    defaultOctree: 256,
    peakMemoryGb: 5.6,
    highMemory: false,
    recommended: true,
    files: Object.freeze(["config.yaml", "model.fp16.safetensors"]),
  }),
  Object.freeze({
    id: "shape-large",
    kind: "shape",
    labelKey: "hy3d.slot.shapeLarge",
    repo: "zimengxiong/hunyuan3d-mlx-shape-large",
    subdir: "shape-large",
    defaultSteps: 8,
    defaultOctree: 256,
    peakMemoryGb: 7.3,
    highMemory: false,
    recommended: false,
    files: Object.freeze(["config.yaml", "model.fp16.safetensors"]),
  }),
  Object.freeze({
    id: "paint-small",
    kind: "paint",
    labelKey: "hy3d.slot.paintSmall",
    repo: "zimengxiong/hunyuan3d-mlx-paint-small",
    subdir: "paint-small",
    defaultSteps: 15,
    peakMemoryGb: 25,
    highMemory: true,
    recommended: false,
    paintModel: HY3D_PAINT_MODEL.RGB,
  }),
  Object.freeze({
    id: "paint-large",
    kind: "paint",
    labelKey: "hy3d.slot.paintLarge",
    repo: "zimengxiong/hunyuan3d-mlx-paint-large",
    subdir: "paint-large",
    defaultSteps: 15,
    peakMemoryGb: 39,
    highMemory: true,
    recommended: false,
    paintModel: HY3D_PAINT_MODEL.PBR,
  }),
]);

export const HY3D_DEFAULT_SHAPE_SLOT = "shape-small";
export const HY3D_DEFAULT_PAINT_SLOT = "paint-small";

export function getHy3dModelSlot(slotId) {
  return HY3D_MODEL_SLOTS.find((slot) => slot.id === slotId) ?? null;
}

/**
 * Returns true when running textured modes (`generate` / `paint`) on machines
 * with less than 32 GB unified memory, where peak memory (25-39 GB) can OOM.
 */
export function isHy3dHighMemoryRisk(totalMemoryBytes, mode) {
  if (mode !== HY3D_MODE.GENERATE && mode !== HY3D_MODE.PAINT) return false;
  if (!Number.isFinite(totalMemoryBytes) || totalMemoryBytes <= 0) return true;
  return totalMemoryBytes < 32 * 1024 * 1024 * 1024;
}

const PROGRESS_LINE_RE = /^\s*\[\s*(\d+(?:\.\d+)?)%\s*\]\s*(.*)$/;
const SHAPE_DONE_RE =
  /^shape:\s+(\d+)\s+verts,\s+(\d+)\s+faces\s+in\s+(\d+(?:\.\d+)?)s\s*->\s*(.+)$/i;
const GENERATE_STAGE_RE = /^generate\[(\d+)\/(\d+)\]\s+([a-z]+)/i;
const GENERATE_MESH_RE = /^generate\[1\/2\]\s+shape\s+mesh:\s+(\d+)\s+verts,\s+(\d+)\s+faces/i;
const OOM_ERROR_RE =
  /out of memory|insufficient memory|metal.*(?:alloc|buffer|oom|memory)|kIOGPUCommandBufferCallbackErrorOutOfMemory|cannot allocate memory|killed: 9/i;

/**
 * Parses a single stdout/stderr line from `hy3d` into a structured progress
 * update or metadata patch.
 */
export function parseHy3dOutputLine(rawLine, context = {}) {
  if (typeof rawLine !== "string") return null;
  const line = rawLine.trim();
  if (!line) return null;

  const mode = context.mode || HY3D_MODE.SHAPE;
  const activeStage = context.stageIndex || 1;

  const stageMatch = GENERATE_STAGE_RE.exec(line);
  if (stageMatch) {
    const stageIndex = Number(stageMatch[1]);
    const stageTotal = Number(stageMatch[2]);
    const phase = stageMatch[3].toLowerCase();
    const basePct = stageTotal > 1 ? Math.round(((stageIndex - 1) / stageTotal) * 100) : 0;
    const meshMatch = GENERATE_MESH_RE.exec(line);
    return {
      kind: "stage",
      phase,
      stageIndex,
      stageTotal,
      percent: basePct,
      stage: line,
      ...(meshMatch
        ? { vertices: Number(meshMatch[1]), faces: Number(meshMatch[2]) }
        : {}),
    };
  }

  const progressMatch = PROGRESS_LINE_RE.exec(line);
  if (progressMatch) {
    const rawPct = Math.max(0, Math.min(100, Math.round(Number(progressMatch[1]))));
    const stageText = progressMatch[2].trim();
    let overallPct = rawPct;
    let phase = mode === HY3D_MODE.PAINT ? "paint" : "shape";
    if (mode === HY3D_MODE.GENERATE) {
      if (activeStage >= 2) {
        overallPct = Math.round(50 + rawPct * 0.5);
        phase = "paint";
      } else {
        overallPct = Math.round(rawPct * 0.5);
        phase = "shape";
      }
    }
    return {
      kind: "progress",
      phase,
      rawPercent: rawPct,
      percent: overallPct,
      stage: stageText || phase,
    };
  }

  const doneMatch = SHAPE_DONE_RE.exec(line);
  if (doneMatch) {
    return {
      kind: "summary",
      phase: "done",
      percent: 100,
      vertices: Number(doneMatch[1]),
      faces: Number(doneMatch[2]),
      durationSec: Number(doneMatch[3]),
      outputPath: doneMatch[4].trim(),
      stage: line,
    };
  }

  if (line.startsWith("error:")) {
    const message = line.slice("error:".length).trim();
    return {
      kind: "error",
      message,
      isOom: OOM_ERROR_RE.test(message),
    };
  }

  if (OOM_ERROR_RE.test(line)) {
    return {
      kind: "error",
      message: line,
      isOom: true,
    };
  }

  return {
    kind: "log",
    stage: line,
  };
}

/**
 * Validates that a binary buffer begins with the glTF 2.0 binary magic header
 * ("glTF", version 2, total byteLength <= buffer length).
 */
export function inspectGlbBuffer(buffer) {
  if (!buffer || buffer.byteLength < 20) {
    return { valid: false, reason: "tooShort", byteLength: buffer?.byteLength ?? 0 };
  }
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : new Uint8Array(buffer.buffer ?? buffer, buffer.byteOffset ?? 0, buffer.byteLength);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  // "glTF" in little-endian ASCII = 0x46546C67
  if (magic !== 0x46546c67) {
    return { valid: false, reason: "badMagic", byteLength: bytes.byteLength };
  }
  if (version !== 2) {
    return { valid: false, reason: "unsupportedVersion", version, byteLength: bytes.byteLength };
  }
  if (declaredLength > bytes.byteLength || declaredLength < 20) {
    return {
      valid: false,
      reason: "truncated",
      version,
      declaredLength,
      byteLength: bytes.byteLength,
    };
  }
  const chunk0Length = view.getUint32(12, true);
  const chunk0Type = view.getUint32(16, true);
  // "JSON" in little-endian ASCII = 0x4E4F534A
  if (chunk0Type !== 0x4e4f534a || 20 + chunk0Length > bytes.byteLength) {
    return { valid: false, reason: "badJsonChunk", version, byteLength: bytes.byteLength };
  }
  let json = null;
  try {
    const decoder = new TextDecoder("utf-8");
    const jsonBytes = bytes.subarray(20, 20 + chunk0Length);
    json = JSON.parse(decoder.decode(jsonBytes));
  } catch {
    return { valid: false, reason: "invalidJson", version, byteLength: bytes.byteLength };
  }
  const meshCount = Array.isArray(json?.meshes) ? json.meshes.length : 0;
  return {
    valid: true,
    version,
    byteLength: bytes.byteLength,
    declaredLength,
    meshCount,
    generator: json?.asset?.generator ?? null,
  };
}
