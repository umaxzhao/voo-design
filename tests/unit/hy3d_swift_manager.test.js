import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HY3D_IPC_CHANNEL,
  HY3D_MODE,
  inspectGlbBuffer,
  isHy3dHighMemoryRisk,
  parseHy3dOutputLine,
} from "../../src/shared/hy3d_swift_contract.js";
import {
  buildHy3dArgs,
  createHy3dSwiftManager,
  registerHy3dSwiftIpc,
} from "../../electron/hy3d_swift_manager.js";
import { parseGlbMesh } from "../../src/canvas/editor/glb_preview.js";
import { createModel3dNode, normalizeModel3dNode } from "../../src/canvas/editor/scene_model3d.js";

/** Builds a minimal, structurally valid glTF 2.0 binary (.glb) with one triangle. */
export function buildSampleGlbBuffer() {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const indices = new Uint16Array([0, 1, 2, 0]); // padded to 4-byte boundary (8 bytes)
  const binLen = positions.byteLength + indices.byteLength;
  const binBuf = Buffer.alloc(binLen);
  Buffer.from(positions.buffer).copy(binBuf, 0);
  Buffer.from(indices.buffer).copy(binBuf, positions.byteLength);

  const gltf = {
    asset: { version: "2.0", generator: "voo-test" },
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  };
  let jsonStr = JSON.stringify(gltf);
  while (Buffer.byteLength(jsonStr, "utf8") % 4 !== 0) jsonStr += " ";
  const jsonBuf = Buffer.from(jsonStr, "utf8");

  const totalLen = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0); // "glTF"
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(jsonBuf.byteLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // "JSON"
  jsonBuf.copy(out, 20);
  const binChunkOffset = 20 + jsonBuf.byteLength;
  out.writeUInt32LE(binBuf.byteLength, binChunkOffset);
  out.writeUInt32LE(0x004e4942, binChunkOffset + 4); // "BIN\0"
  binBuf.copy(out, binChunkOffset + 8);
  return out;
}

function createFakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = false;
  child.exitCode = null;
  child.signalCode = null;
  child.kill = vi.fn((sig = "SIGTERM") => {
    child.killed = true;
    child.signalCode = sig;
    queueMicrotask(() => child.emit("close", null, sig));
    return true;
  });
  return child;
}

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-hy3d-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("hy3d_swift_contract", () => {
  it("parses shape progress, multi-stage generate progress, summary, and OOM errors", () => {
    expect(parseHy3dOutputLine("  [ 45%] Denoising", { mode: HY3D_MODE.SHAPE })).toMatchObject({
      kind: "progress",
      phase: "shape",
      percent: 45,
      stage: "Denoising",
    });

    expect(
      parseHy3dOutputLine("generate[2/2] paint (rgb): res=512 steps=15", {
        mode: HY3D_MODE.GENERATE,
      }),
    ).toMatchObject({
      kind: "stage",
      phase: "paint",
      stageIndex: 2,
      percent: 50,
    });

    expect(
      parseHy3dOutputLine("  [ 50%] Baking UV", {
        mode: HY3D_MODE.GENERATE,
        stageIndex: 2,
      }),
    ).toMatchObject({
      kind: "progress",
      phase: "paint",
      percent: 75,
    });

    expect(
      parseHy3dOutputLine("shape: 12345 verts, 24680 faces in 19.4s -> /tmp/out.glb"),
    ).toMatchObject({
      kind: "summary",
      vertices: 12345,
      faces: 24680,
      durationSec: 19.4,
      outputPath: "/tmp/out.glb",
    });

    expect(parseHy3dOutputLine("error: Metal out of memory allocating buffer")).toMatchObject({
      kind: "error",
      isOom: true,
    });
  });

  it("flags 24 GB unified memory as high risk for textured modes only", () => {
    const ram24 = 24 * 1024 ** 3;
    const ram64 = 64 * 1024 ** 3;
    expect(isHy3dHighMemoryRisk(ram24, HY3D_MODE.SHAPE)).toBe(false);
    expect(isHy3dHighMemoryRisk(ram24, HY3D_MODE.GENERATE)).toBe(true);
    expect(isHy3dHighMemoryRisk(ram24, HY3D_MODE.PAINT)).toBe(true);
    expect(isHy3dHighMemoryRisk(ram64, HY3D_MODE.GENERATE)).toBe(false);
  });

  it("validates GLB binary headers and parses triangle geometry", () => {
    const glb = buildSampleGlbBuffer();
    const info = inspectGlbBuffer(glb);
    expect(info.valid).toBe(true);
    expect(info.version).toBe(2);
    expect(info.meshCount).toBe(1);

    const mesh = parseGlbMesh(glb);
    expect(mesh.vertexCount).toBe(3);
    expect(mesh.faceCount).toBe(1);
    expect(mesh.positions.length).toBe(9);
    expect(mesh.normals.length).toBe(9);

    expect(inspectGlbBuffer(Buffer.from("not-a-glb"))).toMatchObject({
      valid: false,
      reason: "tooShort",
    });
  });

  it("builds validated CLI arguments for shape, generate, and paint", () => {
    expect(
      buildHy3dArgs({
        mode: HY3D_MODE.SHAPE,
        inputImagePath: "/tmp/in.png",
        outputGlbPath: "/tmp/out.glb",
        shapeWeightsPath: "/weights/shape-small",
        steps: 30,
        octree: 256,
        quantize: 8,
      }),
    ).toEqual([
      "shape",
      "/tmp/in.png",
      "-o",
      "/tmp/out.glb",
      "--weights",
      "/weights/shape-small",
      "--steps",
      "30",
      "--octree",
      "256",
      "--quantize",
      "8",
    ]);

    expect(
      buildHy3dArgs({
        mode: HY3D_MODE.GENERATE,
        inputImagePath: "/tmp/in.png",
        outputGlbPath: "/tmp/out.glb",
        shapeWeightsPath: "/weights/shape-small",
        paintWeightsPath: "/weights/paint-small",
        paintModel: "rgb",
        noSuperres: true,
      }),
    ).toContain("--no-superres");
  });
});

describe("hy3d_swift_manager", () => {
  function setupMockEnv(root) {
    const binDir = path.join(root, "bin");
    const weightsDir = path.join(root, "weights");
    const shapeSmallDir = path.join(weightsDir, "shape-small");
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(shapeSmallDir, { recursive: true });
    const binPath = path.join(binDir, "hy3d");
    const metallibPath = path.join(binDir, "mlx.metallib");
    fs.writeFileSync(binPath, "#!/bin/sh\n");
    fs.writeFileSync(metallibPath, "METALLIB");
    fs.writeFileSync(path.join(shapeSmallDir, "model.fp16.safetensors"), "SAFETENSORS");
    fs.writeFileSync(path.join(shapeSmallDir, "config.yaml"), "version: 2\n");
    return { binPath, metallibPath, weightsDir, shapeSmallDir };
  }

  it("discovers binary, sibling metallib, and weight slots, and persists custom config", () => {
    const root = makeTempDir();
    const userDataDir = path.join(root, "userData");
    const { binPath, metallibPath, weightsDir } = setupMockEnv(root);

    const manager = createHy3dSwiftManager({
      userDataDir,
      platform: "darwin",
      arch: "arm64",
      totalMemoryBytes: 24 * 1024 ** 3,
      env: {},
    });

    manager.setConfig({ binaryPath: binPath, weightsDir });
    const status = manager.getStatus();
    expect(status.supported).toBe(true);
    expect(status.binaryFound).toBe(true);
    expect(status.binarySource).toBe("custom");
    expect(status.metallibFound).toBe(true);
    expect(status.metallibPath).toBe(metallibPath);
    expect(status.ready).toBe(true);
    expect(status.highMemoryWarningForPaint).toBe(true);
    expect(status.slots.find((s) => s.id === "shape-small")?.ready).toBe(true);
    expect(status.slots.find((s) => s.id === "paint-large")?.ready).toBe(false);

    // Reload from persisted config
    const reloaded = createHy3dSwiftManager({
      userDataDir,
      platform: "darwin",
      arch: "arm64",
      env: {},
    });
    expect(reloaded.getConfig()).toEqual({ binaryPath: binPath, weightsDir });
  });

  it("serializes concurrent jobs via FIFO queue, streams progress, and validates GLB output", async () => {
    const root = makeTempDir();
    const { binPath, weightsDir } = setupMockEnv(root);
    const glbBytes = buildSampleGlbBuffer();
    const progressEvents = [];
    const spawned = [];

    const spawnImpl = vi.fn((_bin, args) => {
      const child = createFakeChild();
      const outIdx = args.indexOf("-o");
      const outPath = args[outIdx + 1];
      spawned.push({ child, outPath, args });
      return child;
    });

    const manager = createHy3dSwiftManager({
      userDataDir: path.join(root, "userData"),
      platform: "darwin",
      arch: "arm64",
      env: { VOO_HY3D_BIN: binPath, VOO_HY3D_WEIGHTS_DIR: weightsDir },
      spawnImpl,
      onProgress: (ev) => progressEvents.push(ev),
    });

    const samplePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";
    const job1 = manager.run({ jobId: "job-1", imageDataUrl: samplePng });
    const job2 = manager.run({ jobId: "job-2", imageDataUrl: samplePng });

    // Only job-1 should have spawned; job-2 must be queued.
    expect(spawnImpl).toHaveBeenCalledTimes(1);
    expect(progressEvents.some((e) => e.jobId === "job-2" && e.phase === "queued")).toBe(true);

    // Complete job-1
    const first = spawned[0];
    first.child.stdout.emit("data", Buffer.from("  [ 50%] Diffusion\n"));
    fs.writeFileSync(first.outPath, glbBytes);
    first.child.stdout.emit("data", Buffer.from(`shape: 3 verts, 1 faces in 1.2s -> ${first.outPath}\n`));
    first.child.emit("close", 0, null);

    const res1 = await job1;
    expect(res1.ok).toBe(true);
    expect(res1.vertices).toBe(3);
    expect(res1.faces).toBe(1);
    expect(res1.sizeBytes).toBe(glbBytes.byteLength);
    expect(progressEvents.some((e) => e.jobId === "job-1" && e.percent === 50)).toBe(true);

    // Now job-2 spawns; cancel it while running.
    await new Promise((r) => setTimeout(r, 10));
    expect(spawnImpl).toHaveBeenCalledTimes(2);
    const cancelRes = manager.cancel("job-2");
    expect(cancelRes.ok).toBe(true);
    const res2 = await job2;
    expect(res2).toMatchObject({ ok: false, jobId: "job-2", code: "hy3d.cancelled" });
  });

  it("reports OOM errors and enforces IPC authorization", async () => {
    const root = makeTempDir();
    const { binPath, weightsDir } = setupMockEnv(root);
    const spawnImpl = vi.fn(() => {
      const child = createFakeChild();
      queueMicrotask(() => {
        child.stderr.emit("data", Buffer.from("error: Metal out of memory\n"));
        child.emit("close", 137, "SIGKILL");
      });
      return child;
    });

    const manager = createHy3dSwiftManager({
      platform: "darwin",
      arch: "arm64",
      env: { VOO_HY3D_BIN: binPath, VOO_HY3D_WEIGHTS_DIR: weightsDir },
      spawnImpl,
    });
    const res = await manager.run({
      imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe("hy3d.outOfMemory");

    // IPC authorization check
    const handlers = new Map();
    const fakeIpc = { handle: (ch, fn) => handlers.set(ch, fn) };
    registerHy3dSwiftIpc(fakeIpc, { isAuthorized: () => false });
    const denied = await handlers.get(HY3D_IPC_CHANNEL.RUN)({}, {});
    expect(denied).toEqual({ ok: false, code: "hy3d.unauthorized" });
  });

  it("creates and normalizes model3d scene nodes", () => {
    const node = createModel3dNode({
      assetId: "model3d-1",
      name: "Chair",
      box: { x: 10, y: 20, width: 320, height: 320 },
      model: { vertices: 1200, faces: 2400 },
    });
    expect(node.kind).toBe("model3d");
    expect(node.assetId).toBe("model3d-1");
    expect(node.model.vertices).toBe(1200);
    expect(normalizeModel3dNode({ ...node, model: { scale: -5 } }).model.scale).toBe(0.01);
  });
});
