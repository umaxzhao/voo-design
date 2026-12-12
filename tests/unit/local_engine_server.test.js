import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalEngineServer, listSdServerLoras, sdServerLoraDir } from "../../electron/local_engine_server.js";
import {
  createLocalEngineManager,
  registerLocalEngineIpc,
} from "../../electron/local_engine_manager.js";
import { buildLocalEngineMacosPackage } from "../../scripts/build-local-engine-macos.mjs";
import {
  HY3D_DEFAULT_BINARY_CANDIDATES,
} from "../../src/shared/hy3d_swift_contract.js";
import {
  VOO_LOCAL_ENGINE_IPC_CHANNEL,
  VOO_LOCAL_ENGINE_SERVICE,
} from "../../src/shared/local_engine_contract.js";

const cleanups = [];

function makeTempDir(prefix = "voo-local-engine-test-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(async () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// The queue waits for VRAM on a real GPU; tests inject a stable reading so
// they do not depend on how much memory the host happens to have free.
function ampleGpuMemory() {
  return {
    supported: true,
    read: async () => ({ available: true, pressure: "ok", freeMiB: 24 * 1024, reserveMiB: 1536 }),
    invalidate() {},
  };
}

async function startRangeFileServer(payloadBuffer) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, range: req.headers.range ?? null });
    const range = req.headers.range;
    if (range && /^bytes=(\d+)-(\d*)$/.test(range)) {
      const [, startStr, endStr] = /^bytes=(\d+)-(\d*)$/.exec(range);
      const start = Number(startStr);
      if (start >= payloadBuffer.length) {
        res.statusCode = 416;
        res.setHeader("Content-Range", `bytes */${payloadBuffer.length}`);
        res.end();
        return;
      }
      const end = endStr ? Math.min(payloadBuffer.length - 1, Number(endStr)) : payloadBuffer.length - 1;
      const slice = payloadBuffer.subarray(start, end + 1);
      res.statusCode = 206;
      res.setHeader("Content-Range", `bytes ${start}-${end}/${payloadBuffer.length}`);
      res.setHeader("Content-Length", slice.length);
      res.end(slice);
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Length", payloadBuffer.length);
    res.end(payloadBuffer);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  cleanups.push(() => new Promise((resolve) => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${port}/model.bin`, requests };
}

async function startSlowRangeFileServer(payloadBuffer, holdMs = 400) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ range: req.headers.range ?? null });
    const range = req.headers.range;
    const match = range && /^bytes=(\d+)-/.exec(range);
    const start = match ? Number(match[1]) : 0;
    if (start >= payloadBuffer.length) {
      res.statusCode = 416;
      res.setHeader("Content-Range", `bytes */${payloadBuffer.length}`);
      res.end();
      return;
    }
    const slice = payloadBuffer.subarray(start);
    res.statusCode = range ? 206 : 200;
    if (range) {
      res.setHeader("Content-Range", `bytes ${start}-${payloadBuffer.length - 1}/${payloadBuffer.length}`);
    }
    res.setHeader("Content-Length", slice.length);
    const first = slice.subarray(0, Math.min(200, slice.length));
    res.write(first);
    setTimeout(() => {
      try {
        res.end(slice.subarray(first.length));
      } catch {
        // client cancelled
      }
    }, holdMs);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  cleanups.push(() => new Promise((resolve) => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${port}/model.bin`, requests };
}

async function startTruncatedFileServer(payloadBuffer) {
  const server = http.createServer((req, res) => {
    res.statusCode = 200;
    res.setHeader("Content-Length", payloadBuffer.length);
    res.write(payloadBuffer.subarray(0, Math.floor(payloadBuffer.length / 2)));
    setTimeout(() => res.destroy(), 10);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  cleanups.push(() => new Promise((resolve) => server.close(() => resolve())));
  return { url: `http://127.0.0.1:${port}/model.bin` };
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    await fn();
  }
});

describe("VOO Local Engine unified daemon", () => {
  it("discovers LoRA files in the shared sd-server folder", () => {
    const root = makeTempDir();
    const dir = sdServerLoraDir(root);
    expect(dir).toBe(path.join(root, "sd-server", "loras"));
    expect(listSdServerLoras(root)).toEqual([]);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "zeta.safetensors"), "");
    fs.writeFileSync(path.join(dir, "alpha.gguf"), "");
    fs.writeFileSync(path.join(dir, "notes.txt"), "");
    fs.mkdirSync(path.join(dir, "nested.pt"));
    expect(listSdServerLoras(root)).toEqual(["alpha.gguf", "zeta.safetensors"]);
  });
  it("prioritizes case-accurate /Volumes/TD/env/Hunyuan3D-Swift/bin/hy3d while keeping lowercase fallback", () => {
    expect(HY3D_DEFAULT_BINARY_CANDIDATES[0]).toBe("/Volumes/TD/env/Hunyuan3D-Swift/bin/hy3d");
    expect(HY3D_DEFAULT_BINARY_CANDIDATES).toContain("/Volumes/TD/env/hunyuan3d-swift/bin/hy3d");
  });

  it("enforces Origin CORS whitelist, Chrome PNA preflight, and Bearer token auth", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      requirePairCode: true,
      pairCode: "654321",
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    // 1. Public /health succeeds with whitelisted Origin
    const healthRes = await fetch(`${started.endpoint}/health`, {
      headers: { Origin: "https://voo.run" },
    });
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("access-control-allow-origin")).toBe("https://voo.run");
    const health = await healthRes.json();
    expect(health.ok).toBe(true);
    expect(health.service).toBe(VOO_LOCAL_ENGINE_SERVICE);
    expect(health.modelsRoot).toBe(modelsRoot);

    // 2. Chrome Private Network Access preflight returns 204 + PNA header for whitelisted Origin
    const pnaRes = await fetch(`${started.endpoint}/capabilities`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://voo.run",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Private-Network": "true",
      },
    });
    expect(pnaRes.status).toBe(204);
    expect(pnaRes.headers.get("access-control-allow-origin")).toBe("https://voo.run");
    expect(pnaRes.headers.get("access-control-allow-private-network")).toBe("true");

    // 3. Disallowed Origin is blocked with 403 and no ACAO header
    const evilRes = await fetch(`${started.endpoint}/health`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(evilRes.status).toBe(403);
    expect(evilRes.headers.get("access-control-allow-origin")).toBeNull();

    // 4. Protected route rejects missing or wrong Bearer token with 401
    const unauthRes = await fetch(`${started.endpoint}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ capability: "image" }),
    });
    expect(unauthRes.status).toBe(401);

    const badTokenRes = await fetch(`${started.endpoint}/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-token",
      },
      body: JSON.stringify({ capability: "image" }),
    });
    expect(badTokenRes.status).toBe(401);

    // 5. Handshake rejects wrong pairCode, succeeds with valid pairCode and returns usable Bearer token
    const badHand = await fetch(`${started.endpoint}/auth/handshake`, {
      method: "POST",
      headers: {
        Origin: "https://voo.run",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ client: "web", pairCode: "000000" }),
    });
    expect(badHand.status).toBe(401);

    const goodHand = await fetch(`${started.endpoint}/auth/handshake`, {
      method: "POST",
      headers: {
        Origin: "https://voo.run",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ client: "web", pairCode: "654321" }),
    });
    expect(goodHand.status).toBe(200);
    const { token } = await goodHand.json();
    expect(typeof token).toBe("string");
    expect(token.length).toBeGreaterThan(20);

    // Authorized call succeeds
    const jobsRes = await fetch(`${started.endpoint}/jobs`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(jobsRes.status).toBe(200);
    expect((await jobsRes.json()).ok).toBe(true);
  });

  it("serves bundled realesr assets, rejects path traversal, and switches storage directory", async () => {
    const stateDir = makeTempDir();
    const initialModels = path.join(stateDir, "models-a");
    const nextModels = path.join(stateDir, "models-b");
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot: initialModels,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    // Serves bundled realesr-general-x4v3.onnx from repo vendor/client-models
    const headRes = await fetch(`${started.endpoint}/assets/realesr-general-x4v3.onnx`, {
      method: "HEAD",
    });
    expect(headRes.status).toBe(200);
    expect(Number(headRes.headers.get("content-length"))).toBe(4_866_428);

    const rangeRes = await fetch(`${started.endpoint}/assets/realesr-general-x4v3.onnx`, {
      headers: { Range: "bytes=0-15" },
    });
    expect(rangeRes.status).toBe(206);
    expect((await rangeRes.arrayBuffer()).byteLength).toBe(16);

    // Path traversal rejected
    const badAsset = await fetch(`${started.endpoint}/assets/..%2Fpackage.json`);
    expect(badAsset.status).toBe(400);

    // Capabilities reports upscale ready because realesr models are bundled
    const capRes = await fetch(`${started.endpoint}/capabilities`);
    const caps = await capRes.json();
    expect(caps.capabilities.upscale.status).toBe("ready");
    expect(caps.capabilities.upscale.readyModels).toContain("realesr-general-x4v3");

    // Switch storage directory
    const storageRes = await fetch(`${started.endpoint}/models/storage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ modelsRoot: nextModels }),
    });
    expect(storageRes.status).toBe(200);
    const updated = await storageRes.json();
    expect(updated.modelsRoot).toBe(nextModels);
    expect(fs.existsSync(nextModels)).toBe(true);
  });

  it("supports HTTP Range resumable download, SHA-256 verification, checksum rejection, and model removal", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("VOO-LOCAL-ENGINE-TEST-MODEL-PAYLOAD-0123456789".repeat(32));
    const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");
    const mockSource = await startRangeFileServer(payload);

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    // Pre-seed a partial .part file to verify HTTP Range resume (206)
    const assetsDir = path.join(modelsRoot, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });
    const partialLen = 100;
    const partPath = path.join(assetsDir, "rustorizer.wasm.part");
    fs.writeFileSync(partPath, payload.subarray(0, partialLen));

    const installRes = await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({
        sourceUrl: mockSource.url,
        expectedSha256: expectedSha,
      }),
    });
    expect(installRes.status).toBe(202);

    // Wait for completion via progress endpoint
    let progress;
    for (let i = 0; i < 40; i += 1) {
      const pRes = await fetch(`${started.endpoint}/models/rustorizer/progress`);
      progress = (await pRes.json()).progress;
      if (progress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(progress.status).toBe("completed");
    expect(progress.resumedFromBytes).toBe(partialLen);
    expect(mockSource.requests[0].range).toBe(`bytes=${partialLen}-`);

    const finalPath = path.join(assetsDir, "rustorizer.wasm");
    expect(fs.existsSync(finalPath)).toBe(true);
    expect(fs.readFileSync(finalPath).equals(payload)).toBe(true);

    // Delete installed model
    const delRes = await fetch(`${started.endpoint}/models/rustorizer`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${started.token}` },
    });
    expect(delRes.status).toBe(200);
    expect(fs.existsSync(finalPath)).toBe(false);

    // SHA-256 mismatch must fail and clean up .part
    const badInstall = await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({
        sourceUrl: mockSource.url,
        expectedSha256: "0".repeat(64),
      }),
    });
    expect(badInstall.status).toBe(202);
    let badProgress;
    for (let i = 0; i < 40; i += 1) {
      const pRes = await fetch(`${started.endpoint}/models/rustorizer/progress`);
      badProgress = (await pRes.json()).progress;
      if (badProgress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(badProgress.status).toBe("failed");
    expect(badProgress.error).toBe("checksum_mismatch");
    expect(fs.existsSync(finalPath)).toBe(false);
    expect(fs.existsSync(partPath)).toBe(false);
  });

  it("rejects a truncated download, removes it, and allows a retry", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("VOO-TRUNCATED-DOWNLOAD-PAYLOAD-0123456789".repeat(32));
    const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");
    const truncated = await startTruncatedFileServer(payload);

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    const installRes = await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ sourceUrl: truncated.url, expectedSha256: expectedSha }),
    });
    expect(installRes.status).toBe(202);

    let progress;
    for (let i = 0; i < 200; i += 1) {
      const pRes = await fetch(`${started.endpoint}/models/rustorizer/progress`);
      progress = (await pRes.json()).progress;
      if (progress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(progress.status).toBe("failed");
    expect(progress.error).toContain("download_incomplete");
    expect(progress.error).toContain("retry");
    expect(progress.retryable).toBe(true);

    const finalPath = path.join(modelsRoot, "assets", "rustorizer.wasm");
    expect(fs.existsSync(finalPath)).toBe(false);
    expect(fs.existsSync(`${finalPath}.part`)).toBe(false);

    // Retry against a complete source succeeds.
    const complete = await startRangeFileServer(payload);
    const retryRes = await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ sourceUrl: complete.url, expectedSha256: expectedSha }),
    });
    expect(retryRes.status).toBe(202);
    let retryProgress;
    for (let i = 0; i < 60; i += 1) {
      const pRes = await fetch(`${started.endpoint}/models/rustorizer/progress`);
      retryProgress = (await pRes.json()).progress;
      if (retryProgress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(retryProgress.status).toBe("completed");
    expect(fs.readFileSync(finalPath).equals(payload)).toBe(true);
  });

  it("rejects a corrupted GGUF with a valid length, removes it, and allows a retry", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const ggufHeader = (tensorCount) => {
      const header = Buffer.alloc(24);
      header.write("GGUF", 0, "ascii");
      header.writeUInt32LE(3, 4);
      header.writeBigUInt64LE(BigInt(tensorCount), 8);
      header.writeBigUInt64LE(0n, 16);
      return header;
    };
    const corrupt = ggufHeader(1); // claims a tensor table the file lacks
    const valid = ggufHeader(0);
    const corruptSource = await startRangeFileServer(corrupt);

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const modelId = "qwen4-35b-a3b-iq4xs";
    const dest = path.join(
      modelsRoot,
      "llama-server",
      modelId,
      "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",
    );
    const install = (sourceUrl) =>
      fetch(`${started.endpoint}/models/${modelId}/install`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${started.token}`,
        },
        body: JSON.stringify({ sourceUrl, autoInstallRuntime: false }),
      });
    const waitProgress = async () => {
      let progress;
      for (let i = 0; i < 200; i += 1) {
        const res = await fetch(`${started.endpoint}/models/${modelId}/progress`);
        progress = (await res.json()).progress;
        if (progress.status !== "downloading") break;
        await new Promise((r) => setTimeout(r, 25));
      }
      return progress;
    };

    expect((await install(corruptSource.url)).status).toBe(202);
    const failed = await waitProgress();
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("download_corrupt");
    expect(failed.retryable).toBe(true);
    expect(fs.existsSync(dest)).toBe(false);

    // The retry with a valid GGUF header succeeds and keeps the file.
    const validSource = await startRangeFileServer(valid);
    expect((await install(validSource.url)).status).toBe(202);
    const retried = await waitProgress();
    expect(retried.status).toBe("completed");
    expect(fs.existsSync(dest)).toBe(true);
    expect(fs.readFileSync(dest).equals(valid)).toBe(true);
  });

  it("resumes a partial .part from disk in a fresh engine instance", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("RESTART-RESUME-PAYLOAD-".repeat(64));
    const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");
    const half = Math.floor(payload.length / 2);
    const assetsDir = path.join(modelsRoot, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });
    // A previous process died after writing half the file.
    fs.writeFileSync(path.join(assetsDir, "rustorizer.wasm.part"), payload.subarray(0, half));

    const source = await startRangeFileServer(payload);
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const installRes = await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ sourceUrl: source.url, expectedSha256: expectedSha }),
    });
    expect(installRes.status).toBe(202);
    let progress;
    for (let i = 0; i < 200; i += 1) {
      progress = (await (await fetch(`${started.endpoint}/models/rustorizer/progress`)).json()).progress;
      if (progress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(progress.status).toBe("completed");
    expect(progress.resumedFromBytes).toBe(half);
    expect(source.requests[0].range).toBe(`bytes=${half}-`);
    expect(fs.readFileSync(path.join(assetsDir, "rustorizer.wasm")).equals(payload)).toBe(true);
  });

  it("discards a corrupt .part instead of promoting it", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("CORRUPT-PART-PAYLOAD-".repeat(64));
    const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");
    const half = Math.floor(payload.length / 2);
    const assetsDir = path.join(modelsRoot, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, "rustorizer.wasm.part"), Buffer.alloc(half, 7));

    const source = await startRangeFileServer(payload);
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());
    await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ sourceUrl: source.url, expectedSha256: expectedSha }),
    });
    let progress;
    for (let i = 0; i < 200; i += 1) {
      progress = (await (await fetch(`${started.endpoint}/models/rustorizer/progress`)).json()).progress;
      if (progress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(progress.status).toBe("failed");
    expect(progress.error).toBe("checksum_mismatch");
    expect(fs.existsSync(path.join(assetsDir, "rustorizer.wasm"))).toBe(false);
    expect(fs.existsSync(path.join(assetsDir, "rustorizer.wasm.part"))).toBe(false);
  });

  it("redownloads when a .part is longer than the source file", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("OVERSIZED-PART-PAYLOAD-".repeat(64));
    const assetsDir = path.join(modelsRoot, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, "rustorizer.wasm.part"), Buffer.alloc(payload.length + 16, 9));
    const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");

    const source = await startRangeFileServer(payload);
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());
    await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ sourceUrl: source.url, expectedSha256: expectedSha }),
    });
    let progress;
    for (let i = 0; i < 200; i += 1) {
      progress = (await (await fetch(`${started.endpoint}/models/rustorizer/progress`)).json()).progress;
      if (progress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(progress.error).toBe(null);
    expect(progress.status).toBe("completed");
    expect(source.requests[0].range).toBe(`bytes=${payload.length + 16}-`);
    expect(source.requests.at(-1).range).toBeNull();
    expect(fs.readFileSync(path.join(assetsDir, "rustorizer.wasm")).equals(payload)).toBe(true);
  });

  it("keeps the .part on pause and resumes from it on the next download", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("CANCEL-RESUME-PAYLOAD-".repeat(200));
    const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");
    const slow = await startSlowRangeFileServer(payload);

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const auth = { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` };
    const install = (sourceUrl) =>
      fetch(`${started.endpoint}/models/rustorizer/install`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ sourceUrl, expectedSha256: expectedSha }),
      });
    const progress = async () =>
      (await (await fetch(`${started.endpoint}/models/rustorizer/progress`)).json()).progress;

    expect((await install(slow.url)).status).toBe(202);
    const partPath = path.join(modelsRoot, "assets", "rustorizer.wasm.part");
    for (let i = 0; i < 200 && !(fs.existsSync(partPath) && fs.statSync(partPath).size > 0); i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(fs.statSync(partPath).size).toBeGreaterThan(0);

    const pauseRes = await fetch(`${started.endpoint}/models/rustorizer/pause`, {
      method: "POST",
      headers: auth,
    });
    expect(pauseRes.status).toBe(200);
    for (let i = 0; i < 100 && (await progress()).status === "downloading"; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect((await progress()).status).toBe("paused");
    const keptBytes = fs.statSync(partPath).size;
    expect(keptBytes).toBeGreaterThan(0);

    // The next install resumes at the kept offset instead of starting over.
    const complete = await startRangeFileServer(payload);
    expect((await install(complete.url)).status).toBe(202);
    let finalProgress;
    for (let i = 0; i < 200; i += 1) {
      finalProgress = await progress();
      if (finalProgress.status !== "downloading") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(finalProgress.status).toBe("completed");
    expect(complete.requests[0].range).toBe(`bytes=${keptBytes}-`);
    expect(fs.readFileSync(path.join(modelsRoot, "assets", "rustorizer.wasm")).equals(payload)).toBe(true);
  });

  it("discards the .part on cancel", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("CANCEL-DISCARD-PAYLOAD-".repeat(200));
    const slow = await startSlowRangeFileServer(payload);
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const auth = { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` };
    const partPath = path.join(modelsRoot, "assets", "rustorizer.wasm.part");
    await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ sourceUrl: slow.url }),
    });
    for (let i = 0; i < 200 && !(fs.existsSync(partPath) && fs.statSync(partPath).size > 0); i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(fs.statSync(partPath).size).toBeGreaterThan(0);
    await fetch(`${started.endpoint}/models/rustorizer/cancel`, { method: "POST", headers: auth });
    for (let i = 0; i < 100 && fs.existsSync(partPath); i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(fs.existsSync(partPath)).toBe(false);
    expect(fs.existsSync(path.join(modelsRoot, "assets", "rustorizer.wasm"))).toBe(false);
  });

  it("reports a deleted model as not installed so it can be downloaded again", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const dir = path.join(modelsRoot, "llama-server", "qwen4-35b-a3b-iq4xs");
    fs.mkdirSync(dir, { recursive: true });
    const shard = path.join(dir, "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf");
    fs.writeFileSync(shard, "");
    fs.truncateSync(shard, 100 * 1024 ** 3);
    const server = createLocalEngineServer({ port: 0, stateDir, modelsRoot });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const readModel = async () => {
      const body = await (await fetch(`${started.endpoint}/models`)).json();
      return body.models.find((model) => model.id === "qwen4-35b-a3b-iq4xs");
    };
    expect((await readModel()).installed).toBe(true);
    const del = await fetch(`${started.endpoint}/models/qwen4-35b-a3b-iq4xs`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${started.token}` },
    });
    expect(del.status).toBe(200);
    const after = await readModel();
    expect(after.installed).toBe(false);
    expect(after.status).toBe("downloadable");
    // The row is downloadable again (the actual re-download path is covered above).
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(shard, "");
    fs.truncateSync(shard, 100 * 1024 ** 3);
    expect((await readModel()).installed).toBe(true);
  });

  it("refuses a download that cannot fit on the models disk, with a readable message", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const payload = Buffer.from("DISK-GUARD-PAYLOAD-".repeat(32));
    const source = await startRangeFileServer(payload);
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      allowCustomSourceUrls: true,
      availableDiskBytes: () => 1024,
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    const res = await fetch(`${started.endpoint}/models/rustorizer/install`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ sourceUrl: source.url }),
    });
    expect(res.status).toBe(507);
    const body = await res.json();
    expect(body.error).toBe("insufficient_disk_space");
    expect(body.freeBytes).toBe(1024);
    expect(body.neededBytes).toBeGreaterThan(1024);
    expect(body.detail).toContain("needs about");
    expect(body.detail).toContain("available on the models disk");
    expect(fs.existsSync(path.join(modelsRoot, "assets", "rustorizer.wasm.part"))).toBe(false);
    expect(source.requests).toHaveLength(0);
  });

  it("reports free disk space with the model snapshot", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    fs.mkdirSync(modelsRoot, { recursive: true });
    const server = createLocalEngineServer({ port: 0, stateDir, modelsRoot });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const body = await (await fetch(`${started.endpoint}/models`)).json();
    expect(body.storage).toMatchObject({
      freeBytes: expect.any(Number),
      totalBytes: expect.any(Number),
    });
    expect(body.storage.freeBytes).toBeGreaterThan(0);
    expect(body.storage.totalBytes).toBeGreaterThanOrEqual(body.storage.freeBytes);
  });

  it("serializes jobs in a single FIFO queue, supports cancellation, and unloads idle models", async () => {
    const stateDir = makeTempDir();
    const executionOrder = [];
    let releaseFirst;
    const firstGate = new Promise((resolve) => {
      releaseFirst = resolve;
    });
    let signalFirstStarted;
    const firstStarted = new Promise((resolve) => {
      signalFirstStarted = resolve;
    });

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot: path.join(stateDir, "models"),
      idleUnloadMs: 10,
      idleCheckIntervalMs: 0,
      gpuMemoryMonitor: ampleGpuMemory(),
      jobHandlers: {
        image: async (input, { jobId }) => {
          executionOrder.push(`start:${input.tag}`);
          if (input.tag === "first") {
            signalFirstStarted();
            await firstGate;
          }
          executionOrder.push(`end:${input.tag}`);
          return { ok: true, jobId, tag: input.tag };
        },
      },
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    const postJob = async (tag) => {
      const res = await fetch(`${started.endpoint}/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${started.token}`,
        },
        body: JSON.stringify({ capability: "image", model: "qwen", input: { tag } }),
      });
      return (await res.json()).job;
    };

    const j1 = await postJob("first");
    const j2 = await postJob("second");
    const j3 = await postJob("third");

    // Cancel queued j2 before j1 finishes
    const cancelRes = await fetch(`${started.endpoint}/jobs/${j2.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${started.token}` },
    });
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).job.status).toBe("cancelled");

    // Only j1 should have started so far; wait for the queue to actually start it
    // instead of assuming it has run by the time the HTTP calls return.
    await firstStarted;
    expect(executionOrder).toEqual(["start:first"]);
    releaseFirst();

    // Wait for j3 to finish
    let j3State;
    for (let i = 0; i < 40; i += 1) {
      const r = await fetch(`${started.endpoint}/jobs/${j3.id}`, {
        headers: { Authorization: `Bearer ${started.token}` },
      });
      j3State = (await r.json()).job;
      if (j3State.status === "completed") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(j3State.status).toBe("completed");
    expect(executionOrder).toEqual(["start:first", "end:first", "start:third", "end:third"]);
    expect(server.getLoadedModelsCount()).toBe(1);

    // Idle LRU unload frees the loaded model
    const unloaded = server.sweepIdleModels(Date.now() + 1000);
    expect(unloaded).toBe(1);
    expect(server.getLoadedModelsCount()).toBe(0);
  });

  it("times out a running async job, cancels another, and keeps the queue usable", async () => {
    const stateDir = makeTempDir();
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot: path.join(stateDir, "models"),
      jobTimeoutMs: 40,
      gpuMemoryMonitor: ampleGpuMemory(),
      jobHandlers: {
        image: async (input, { signal }) => {
          if (input.tag === "fast") return { ok: true };
          await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, 500);
            signal.addEventListener("abort", () => {
              clearTimeout(timer);
              reject(signal.reason);
            }, { once: true });
          });
          return { ok: true };
        },
      },
    });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const headers = { Authorization: `Bearer ${started.token}` };
    const post = async (tag) => {
      const res = await fetch(`${started.endpoint}/jobs`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ capability: "image", model: "qwen", input: { tag } }),
      });
      return (await res.json()).job;
    };
    const read = async (id) => {
      const res = await fetch(`${started.endpoint}/jobs/${id}`, { headers });
      return (await res.json()).job;
    };
    const waitFor = async (id, status) => {
      let job;
      for (let i = 0; i < 80; i += 1) {
        job = await read(id);
        if (job.status === status) return job;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return job;
    };

    const timedOut = await post("slow");
    expect(["queued", "processing"]).toContain((await read(timedOut.id)).status);
    const failed = await waitFor(timedOut.id, "failed");
    expect(failed.error.code).toBe("localEngine.jobTimeout");

    const cancelled = await post("slow");
    await waitFor(cancelled.id, "processing");
    const cancelRes = await fetch(`${started.endpoint}/jobs/${cancelled.id}`, {
      method: "DELETE",
      headers,
    });
    expect(cancelRes.status).toBe(200);
    expect((await read(cancelled.id)).status).toBe("cancelled");

    const fast = await post("fast");
    expect((await waitFor(fast.id, "completed")).status).toBe("completed");
  });

  it("reuses an already running daemon in Electron manager and enforces IPC authorization", async () => {
    const stateDir = makeTempDir();
    const externalServer = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot: path.join(stateDir, "models"),
    });
    const started = await externalServer.start();
    cleanups.push(() => externalServer.stop());

    const createServerSpy = vi.fn();
    const manager = createLocalEngineManager({
      endpoint: started.endpoint,
      stateDir,
      createServer: createServerSpy,
    });

    const status = await manager.ensureRunning();
    expect(status.ok).toBe(true);
    expect(status.serving).toBe(true);
    expect(status.mode).toBe("reused");
    // Must reuse the running instance instead of spawning a second server
    expect(createServerSpy).not.toHaveBeenCalled();

    // IPC authorization check
    const handlers = new Map();
    const fakeIpc = { handle: (ch, fn) => handlers.set(ch, fn) };
    registerLocalEngineIpc(fakeIpc, { manager, isAuthorized: () => false });
    const denied = await handlers.get(VOO_LOCAL_ENGINE_IPC_CHANNEL.START)({});
    expect(denied).toEqual({ ok: false, code: "localEngine.unauthorized" });
  });

  it("honors injected env.VOO_LOCAL_ENGINE_MODELS_DIR in both server and manager", async () => {
    const stateDir = makeTempDir("voo-env-state-");
    const injectedModelsDir = path.join(makeTempDir("voo-env-models-"), "custom-models");
    fs.mkdirSync(injectedModelsDir, { recursive: true });

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      env: { ...process.env, VOO_LOCAL_ENGINE_MODELS_DIR: injectedModelsDir },
    });
    expect(server.getModelsRoot()).toBe(injectedModelsDir);
    await server.stop();

    const stoppedManager = createLocalEngineManager({
      endpoint: "http://127.0.0.1:19999",
      stateDir,
      env: { ...process.env, VOO_LOCAL_ENGINE_MODELS_DIR: injectedModelsDir },
      fetchImpl: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    });
    const status = await stoppedManager.getStatus();
    expect(status.serving).toBe(false);
    expect(status.modelsRoot).toBe(injectedModelsDir);
  });

  it("builds a self-contained macOS Apple Silicon package staging directory, template, and manifest", () => {
    const outDir = path.join(makeTempDir("voo-mac-pkg-"), "stage");
    const result = buildLocalEngineMacosPackage({ outDir });
    expect(fs.existsSync(path.join(outDir, "bin", "voo-local-engine"))).toBe(true);
    expect(fs.existsSync(path.join(outDir, "app", "electron", "ipc_auth.js"))).toBe(true);
    expect(fs.existsSync(path.join(outDir, "app", "electron", "local_backend_bridge.js"))).toBe(false);
    expect(fs.existsSync(path.join(outDir, "LaunchAgents", "run.voo.local-engine.plist"))).toBe(true);
    const plistTemplatePath = path.join(outDir, "LaunchAgents", "run.voo.local-engine.plist.template");
    expect(fs.existsSync(plistTemplatePath)).toBe(true);
    expect(fs.readFileSync(plistTemplatePath, "utf8")).toContain("{{MODELS_DIR}}");
    expect(fs.readFileSync(path.join(outDir, "install.sh"), "utf8")).toContain("run.voo.local-engine.plist.template");
    expect(fs.existsSync(path.join(outDir, "assets", "realesr-general-x4v3.onnx"))).toBe(true);
    expect(fs.existsSync(result.manifestPath)).toBe(true);
    expect(result.manifest.target).toBe("darwin-arm64");
    expect(result.manifest.bundledAssets.map((a) => a.filename)).toContain("realesr-general-x4v3.onnx");
    expect(result.manifest.managedHeavyModels.map((m) => m.id)).toContain("shape-small");
    expect(result.manifest.managedHeavyModels.map((m) => m.id)).toContain("qwen-image-2.1-q4");
  });

  it("exposes managed runtimes catalog, protects runtime install, and serves unified /v1/chat/completions & /v1/images/generations", async () => {
    const stateDir = makeTempDir("voo-rt-state-");
    const modelsRoot = makeTempDir("voo-rt-models-");
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      platform: "win32",
      arch: "x64",
      env: { ...process.env, VOO_RUNTIME_BASE_URL: "https://voo.run/runtimes" },
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    const rtRes = await fetch(`${started.endpoint}/runtimes`);
    expect(rtRes.status).toBe(200);
    const rtJson = await rtRes.json();
    expect(rtJson.ok).toBe(true);
    const llamaRt = rtJson.runtimes.find((r) => r.id === "llama-server");
    const sdRt = rtJson.runtimes.find((r) => r.id === "sd-server");
    expect(llamaRt?.archiveUrl).toBe("https://voo.run/runtimes/llama-b13007-bin-win-vulkan-x64.zip");
    expect(sdRt?.archiveUrl).toBe("https://voo.run/runtimes/sd-master-c7e2aaa-bin-win-vulkan-x64.zip");

    // Unauthorized install & inference endpoints return 401
    const unauthRt = await fetch(`${started.endpoint}/runtimes/llama-server/install`, { method: "POST" });
    expect(unauthRt.status).toBe(401);
    const unauthChat = await fetch(`${started.endpoint}/v1/chat/completions`, { method: "POST", body: "{}" });
    expect(unauthChat.status).toBe(401);
    const unauthImg = await fetch(`${started.endpoint}/v1/images/generations`, { method: "POST", body: "{}" });
    expect(unauthImg.status).toBe(401);

    // Authorized inference with no installed weights returns structured 503
    const noLlm = await fetch(`${started.endpoint}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` },
      body: JSON.stringify({ model: "qwen4-35b-a3b-iq4xs", messages: [] }),
    });
    expect(noLlm.status).toBe(503);
    expect((await noLlm.json()).error).toBe("localEngine.modelNotInstalled");

    const noImg = await fetch(`${started.endpoint}/v1/images/generations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` },
      body: JSON.stringify({ model: "flux2-klein-4b-q4", prompt: "cat" }),
    });
    expect(noImg.status).toBe(503);
    expect((await noImg.json()).error).toBe("localEngine.modelNotInstalled");

    const h3Rt = rtJson.runtimes.find((r) => r.id === "h3-ncnn-vulkan");
    expect(h3Rt?.archiveUrl).toBe("https://voo.run/runtimes/h3-ncnn-vulkan-20261205-windows.zip");
  });

  it("runs MiniMax H3 video generation directly in-app via h3-ncnn-vulkan without an external server", async () => {
    const stateDir = makeTempDir("voo-h3-state-");
    const modelsRoot = makeTempDir("voo-h3-models-");
    const h3BinDir = path.join(modelsRoot, "bin", "h3");
    fs.mkdirSync(h3BinDir, { recursive: true });
    const fakeBinName = process.platform === "win32" ? "h3-ncnn-vulkan.exe" : "h3-ncnn-vulkan";
    const fakeBinPath = path.join(h3BinDir, fakeBinName);
    fs.writeFileSync(fakeBinPath, "#!/bin/sh\n", { mode: 0o755 });

    // Seed required h3-ncnn model marker files
    const h3Dir = path.join(modelsRoot, "video", "minimax-h3", "h3");
    for (const rel of [
      "transformer/fl2va/transformer-core.ncnn.param",
      "transformer/fl2va/transformer-core.ncnn.bin",
      "text_encoder/text_encoder.ncnn.param",
      "vae/decoder.ncnn.param",
      "audio_vae/decoder.ncnn.param",
    ]) {
      const full = path.join(h3Dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, "stub");
    }

    const spawnedCalls = [];
    const fakeWebmBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]);
    const fakeSpawn = (bin, args, opts) => {
      spawnedCalls.push({ bin, args, opts });
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => {};
      const outIdx = args.indexOf("-o");
      const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
      setImmediate(() => {
        child.stderr.emit("data", "step 25/50\n");
        if (outPath) fs.writeFileSync(outPath, fakeWebmBytes);
        child.emit("close", 0);
      });
      return child;
    };

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      spawnImpl: fakeSpawn,
      gpuMemoryMonitor: ampleGpuMemory(),
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    // Capabilities should report video ready via h3-ncnn-vulkan
    const capRes = await fetch(`${started.endpoint}/capabilities`);
    const capJson = await capRes.json();
    expect(capJson.capabilities.video.ready).toBe(true);
    expect(capJson.capabilities.video.backend).toBe("h3-ncnn-vulkan");
    expect(capJson.capabilities.video.readyModels).toContain("minimax-h3-pruned-q4");

    // /sdcpp/v1/capabilities should advertise vid_gen + webm
    const sdCapRes = await fetch(`${started.endpoint}/sdcpp/v1/capabilities`);
    const sdCapJson = await sdCapRes.json();
    expect(sdCapJson.supported_modes).toContain("vid_gen");
    expect(sdCapJson.output_formats_by_mode.vid_gen).toContain("webm");

    // Submit a video job through /sdcpp/v1/vid_gen and poll until completed
    const submitRes = await fetch(`${started.endpoint}/sdcpp/v1/vid_gen`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({
        model: "minimax-h3-pruned-q4",
        prompt: "A red ceramic teapot rotates on a pale oak table.",
        width: 640,
        height: 352,
        video_frames: 56,
        steps: 50,
        seed: 42,
        rough_mode: 2,
      }),
    });
    expect(submitRes.status).toBe(202);
    const { id: jobId } = await submitRes.json();
    expect(jobId).toBeTruthy();

    let jobJson = null;
    for (let i = 0; i < 30; i += 1) {
      const pollRes = await fetch(`${started.endpoint}/sdcpp/v1/jobs/${encodeURIComponent(jobId)}`, {
        headers: { Authorization: `Bearer ${started.token}` },
      });
      jobJson = await pollRes.json();
      if (jobJson.status === "completed" || jobJson.status === "failed") break;
      await new Promise((r) => setTimeout(r, 20));
    }

    expect(jobJson?.status).toBe("completed");
    expect(jobJson?.result?.output_format).toBe("webm");
    expect(jobJson?.result?.b64_json).toBe(fakeWebmBytes.toString("base64"));
    expect(spawnedCalls).toHaveLength(1);
    expect(spawnedCalls[0].bin).toBe(fakeBinPath);
    expect(spawnedCalls[0].args).toContain("-t");
    expect(spawnedCalls[0].args).toContain("t2va");
    expect(spawnedCalls[0].args).toContain("-m");
    expect(spawnedCalls[0].args).toContain(h3Dir);
    expect(spawnedCalls[0].args).toContain("--rough-mode");
    expect(spawnedCalls[0].args).toContain("2");
  });

  it("resolves the planned LLM before the first request so the UI knows the real capability", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const bigDir = path.join(modelsRoot, "llama-server", "qwen4-35b-a3b-iq4xs");
    fs.mkdirSync(bigDir, { recursive: true });
    // Sparse 100 GB shard: larger than any test host's memory, no disk cost.
    const bigShard = path.join(bigDir, "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf");
    fs.writeFileSync(bigShard, "");
    fs.truncateSync(bigShard, 100 * 1024 ** 3);
    const companion = path.join(modelsRoot, "sd-server", "flux2-klein-4b-q4");
    fs.mkdirSync(companion, { recursive: true });
    fs.writeFileSync(path.join(companion, "Qwen3-4B-Q4_K_M.gguf"), Buffer.alloc(2_048));

    const server = createLocalEngineServer({ port: 0, stateDir, modelsRoot });
    const started = await server.start();
    cleanups.push(() => server.stop());

    const plannedRes = await fetch(
      `${started.endpoint}/models/planned?requested=qwen4-35b-a3b-iq4xs`,
    );
    expect(plannedRes.status).toBe(200);
    expect(await plannedRes.json()).toEqual({
      ok: true,
      requestedModelId: "qwen4-35b-a3b-iq4xs",
      modelId: "qwen3-4b-q4",
      sizeBytes: 2_048,
      substitutedFrom: "qwen4-35b-a3b-iq4xs",
    });

    const explicitRes = await fetch(`${started.endpoint}/models/planned?requested=qwen3-4b-q4`);
    expect(await explicitRes.json()).toMatchObject({
      modelId: "qwen3-4b-q4",
      substitutedFrom: null,
    });

    const defaultRes = await fetch(`${started.endpoint}/models/planned`);
    expect(await defaultRes.json()).toMatchObject({ requestedModelId: null, modelId: "qwen3-4b-q4" });
  });

  it("does not report a clearly truncated model directory as installed", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const dir = path.join(modelsRoot, "llama-server", "qwen4-35b-a3b-iq4xs");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"),
      Buffer.alloc(1024),
    );
    const server = createLocalEngineServer({ port: 0, stateDir, modelsRoot });
    const started = await server.start();
    cleanups.push(() => server.stop());
    const body = await (await fetch(`${started.endpoint}/models`)).json();
    const entry = body.models.find((model) => model.id === "qwen4-35b-a3b-iq4xs");
    expect(entry.installed).toBe(false);
    expect(entry.status).toBe("downloadable");
  });

  it("lists local LLM candidates with size and memory fit for the picker", async () => {
    const stateDir = makeTempDir();
    const modelsRoot = path.join(stateDir, "models");
    const bigDir = path.join(modelsRoot, "llama-server", "qwen4-35b-a3b-iq4xs");
    fs.mkdirSync(bigDir, { recursive: true });
    const bigShard = path.join(bigDir, "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf");
    fs.writeFileSync(bigShard, "");
    fs.truncateSync(bigShard, 100 * 1024 ** 3);
    const companion = path.join(modelsRoot, "sd-server", "flux2-klein-4b-q4");
    fs.mkdirSync(companion, { recursive: true });
    fs.writeFileSync(path.join(companion, "Qwen3-4B-Q4_K_M.gguf"), Buffer.alloc(2_048));

    const server = createLocalEngineServer({ port: 0, stateDir, modelsRoot });
    const started = await server.start();
    cleanups.push(() => server.stop());

    const res = await fetch(`${started.endpoint}/models/llm-candidates`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.totalMemoryBytes).toBeGreaterThan(0);
    expect(body.plannedModelId).toBe("qwen3-4b-q4");
    const byId = Object.fromEntries(body.candidates.map((item) => [item.modelId, item]));
    expect(byId["qwen3-4b-q4"]).toMatchObject({ sizeBytes: 2_048, fits: true });
    expect(byId["qwen4-35b-a3b-iq4xs"].fits).toBe(false);
    expect(byId["qwen4-35b-a3b-iq4xs"].requiredBytes).toBeGreaterThan(body.totalMemoryBytes);
    expect(byId["qwen4-35b-a3b-q4km"]).toMatchObject({
      installed: false,
      sizeEstimated: true,
      sizeBytes: 36_083_870_000,
    });
  });
});
