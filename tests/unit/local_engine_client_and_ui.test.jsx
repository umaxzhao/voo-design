if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();
if (typeof globalThis.document === "undefined") globalThis.document = { body: {} };
if (typeof globalThis.Element === "undefined") globalThis.Element = class Element {};

import React from "react";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createLocalEngineServer } from "../../electron/local_engine_server.js";
import { createLocalEngineManager } from "../../electron/local_engine_manager.js";
import {
  clearVooEngineAuthToken,
  discoverVooLocalEngine,
  pingVooEngine,
  setConnectedVooEngineEndpoint,
  submitVooEngine3dJob,
  pollVooEngine3dJob,
} from "../../src/shared/voo_engine_client.js";
import {
  getProviderConfig,
  listProviderModels,
} from "../../src/shared/providers/provider_local.js";
import {
  statusAllowsStart,
  statusValue,
} from "../../src/shared/providers/local_backend_lifecycle.js";
import { modelSupportsRoute } from "../../src/shared/model-routes.js";
import {
  VOO_HF_HUB_ORIGIN,
  VOO_HF_MIRROR_ORIGIN,
  classifyHardwareForLocalModels,
  getCatalogModelById,
  isModelRecommendedForHardware,
  resolveModelPublicDownloadUrl,
} from "../../src/shared/local_engine_contract.js";
import {
  LOCAL_BACKENDS,
  LOCAL_BACKEND_KIND,
} from "../../src/shared/local_backends.js";
import { loadModelAssetBytes } from "../../src/canvas/editor/model_asset_loader.js";
import { loadLocale } from "../../src/shared/i18n.js";
import localEngineEn from "../../src/shared/i18n/local-engine-en.js";
import localEngineZh from "../../src/shared/i18n/local-engine-zh.js";
import SettingsLocalEngine from "../../src/canvas/components/settings_local_engine.jsx";

const cleanups = [];

// The engine queue waits for free VRAM on a real GPU; keep this test
// independent of the host's momentary memory by injecting a stable reading.
function ampleGpuMemory() {
  return {
    supported: true,
    read: async () => ({ available: true, pressure: "ok", freeMiB: 24 * 1024, reserveMiB: 1536 }),
    invalidate() {},
  };
}

afterEach(async () => {
  setConnectedVooEngineEndpoint(null);
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    await fn();
  }
  await loadLocale("en");
  vi.restoreAllMocks();
});

describe("VOO Local Engine client, asset loader, and Settings UI", () => {
  it("routes 3D through unified VOO Local Engine and marks legacy :8081 backend deprecated", () => {
    const vooBackend = LOCAL_BACKENDS.find((b) => b.kind === LOCAL_BACKEND_KIND.VOO_ENGINE);
    const legacyBackend = LOCAL_BACKENDS.find((b) => b.kind === LOCAL_BACKEND_KIND.HUNYUAN3D);
    expect(vooBackend.capabilities["model3d-generation"]).toBeTruthy();
    expect(legacyBackend.deprecated).toBe(true);
    expect(legacyBackend.lifecycle).toBeNull();
  });

  it("discovers VOO Local Engine, completes handshake, runs a 3D job, and loads /assets/:filename first", async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-client-test-"));
    cleanups.push(async () => fs.rmSync(stateDir, { recursive: true, force: true }));

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot: path.join(stateDir, "models"),
      gpuMemoryMonitor: ampleGpuMemory(),
      jobHandlers: {
        "3d": async () => ({
          glbBase64: Buffer.from("glTFmock").toString("base64"),
          dataUrl: `data:model/gltf-binary;base64,${Buffer.from("glTFmock").toString("base64")}`,
          vertices: 3,
          faces: 1,
        }),
      },
    });
    const started = await server.start();
    cleanups.push(async () => {
      clearVooEngineAuthToken(started.endpoint);
      await server.stop();
    });

    const discovered = await discoverVooLocalEngine({ endpoint: started.endpoint });
    expect(discovered.connected).toBe(true);
    expect(discovered.health.service).toBe("voo-local-engine");

    const ping = await pingVooEngine(started.endpoint);
    expect(ping.ok).toBe(true);
    expect(ping.engine).toBe("voo-local-engine");

    const submitted = await submitVooEngine3dJob({
      endpoint: started.endpoint,
      image: "data:image/png;base64,AAAA",
      request: { model: "shape-small" },
    });
    expect(submitted.uid).toMatch(/^job_/);

    let polled;
    for (let i = 0; i < 30; i += 1) {
      polled = await pollVooEngine3dJob({ endpoint: started.endpoint, uid: submitted.uid });
      if (polled.status === "completed") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(polled.status).toBe("completed");
    expect(polled.urls[0]).toContain("data:model/gltf-binary;base64,");

    // model_asset_loader prioritizes connected VOO Local Engine `/assets/:filename`
    const bytes = await loadModelAssetBytes({
      filename: "realesr-general-x4v3.onnx",
      fallbackUrl: "https://voo.run/editor/models/realesr-general-x4v3.onnx",
    });
    expect(bytes.byteLength).toBe(4_866_428);
  });

  it("maintains EN/ZH key parity and renders SettingsLocalEngine without hardcoded CJK", async () => {
    expect(Object.keys(localEngineEn).sort()).toEqual(Object.keys(localEngineZh).sort());
    const source = fs.readFileSync(
      new URL("../../src/canvas/components/settings_local_engine.jsx", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/[\u4e00-\u9fff]/);

    await loadLocale("en");
    const enHtml = renderToStaticMarkup(<SettingsLocalEngine />);
    expect(enHtml).toContain('data-testid="voo-local-engine-settings"');
    expect(enHtml).toContain("No local models installed yet");
    expect(enHtml).toContain('data-testid="local-engine-storage-input"');
    expect(enHtml).toContain('data-testid="local-engine-model-shape-small"');
    expect(enHtml).toContain('data-testid="local-engine-model-realesr-general-x4v3"');
    expect(enHtml).toContain("VOO Local Engine");

    await loadLocale("zh");
    const zhHtml = renderToStaticMarkup(<SettingsLocalEngine />);
    expect(zhHtml).toContain("统一本地服务");
    expect(zhHtml).toContain("尚未安装本地模型");
    expect(zhHtml).toContain("模型存储目录");
  });

  it("satisfies Line 1 model_route_resolver contract for getProviderConfig, listProviderModels, and statusAllowsStart", async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-l1-contract-"));
    const modelsRoot = path.join(stateDir, "models");
    const sdModelDir = path.join(modelsRoot, "sd-server", "qwen-image-2.1-q4");
    fs.mkdirSync(sdModelDir, { recursive: true });
    // Sparse file at the catalog size: the engine only reports a model as
    // installed when the directory is not clearly truncated.
    const mockModel = path.join(sdModelDir, "qwen_image_2.1-Q4_K.gguf");
    fs.writeFileSync(mockModel, "GGUF");
    fs.truncateSync(mockModel, getCatalogModelById("qwen-image-2.1-q4").expectedBytes);
    cleanups.push(async () => fs.rmSync(stateDir, { recursive: true, force: true }));

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      modelsRoot,
      env: { ...process.env, VOO_SD_SERVER_ENDPOINT: "http://127.0.0.1:9999" },
    });
    server.setStorageConfig({
      modelsRoot,
      sdServerEndpoint: "http://127.0.0.1:9999",
    });
    const started = await server.start();
    cleanups.push(() => server.stop());

    setConnectedVooEngineEndpoint(started.endpoint);

    // 1) getProviderConfig({ providerId: "local", mediaType })
    const cfg = await getProviderConfig({
      providerId: "local",
      mediaType: "image",
      fetch: globalThis.fetch,
    });
    expect(cfg.providerId).toBe("local");
    expect(cfg.configured).toBe(true);

    // 2) listProviderModels({ providerId: "local", mediaType }) carries capabilities: ["image-edit", ...]
    const listed = await listProviderModels({
      providerId: "local",
      mediaType: "image",
      fetch: globalThis.fetch,
    });
    expect(listed.models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "qwen-image-2.1-q4",
          capabilities: expect.arrayContaining(["image-edit", "image-generation"]),
        }),
      ]),
    );
    expect(listed.models.some((m) => m.id === "realesr-general-x4v3")).toBe(false);
    expect(getCatalogModelById("sd-server-qwen-image")?.id).toBe("qwen-image-2.1-q4");

    // 3) localEngine.status() exposes { runtime: { installed }, models: [{ id, installed, capabilities }] }
    const manager = createLocalEngineManager({
      endpoint: started.endpoint,
      stateDir,
    });
    const rawStatus = await manager.getStatus();
    const val = statusValue(rawStatus);
    expect(val.installed).toBeUndefined();
    expect(val.runtime).toMatchObject({ installed: true });
    expect(Array.isArray(val.models)).toBe(true);
    expect(statusAllowsStart(val, "qwen-image-2.1-q4")).toBe(true);
    expect(statusAllowsStart(val, "paint-large")).toBe(false);

    // 4) Stopped-state status().models also carries canonical capabilities arrays for route matching
    const stoppedManager = createLocalEngineManager({
      endpoint: "http://127.0.0.1:19998",
      stateDir,
      env: { ...process.env, VOO_LOCAL_ENGINE_MODELS_DIR: modelsRoot },
      fetchImpl: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    });
    const stoppedStatus = await stoppedManager.getStatus();
    expect(stoppedStatus.serving).toBe(false);
    const qwenModel = stoppedStatus.models.find((m) => m.id === "qwen-image-2.1-q4");
    const realesrModel = stoppedStatus.models.find((m) => m.id === "realesr-general-x4v3");
    const hy3dModel = stoppedStatus.models.find((m) => m.id === "shape-small");
    expect(qwenModel?.installed).toBe(true);
    expect(qwenModel?.capabilities).toEqual(["image-generation", "image-edit"]);
    expect(realesrModel?.capabilities).toEqual(["upscale"]);
    expect(hy3dModel?.capabilities).toEqual(["3d", "model3d-generation"]);
    expect(modelSupportsRoute("image-generation", "local", qwenModel)).toBe(true);
    expect(modelSupportsRoute("repaint", "local", qwenModel)).toBe(true);
    expect(modelSupportsRoute("outpaint", "local", qwenModel)).toBe(true);
    expect(modelSupportsRoute("image-generation", "local", realesrModel)).toBe(false);
    expect(modelSupportsRoute("repaint", "local", realesrModel)).toBe(false);
    expect(modelSupportsRoute("outpaint", "local", realesrModel)).toBe(false);
    // WSL/Linux serves this contract in ~5.2s (six real HTTP round-trips against
    // the local engine), over the 5s default; macOS runs the whole file in <1s.
  }, 20000);

  it("exposes Qwen 4 35B A3B multimodal LLM models and resolves direct Hugging Face Hub and HF-Mirror public download links", () => {
    const qwen4 = getCatalogModelById("qwen4-35b-a3b-iq4xs");
    const ltxVideo = getCatalogModelById("ltx-video-2b");
    const minimaxH3 = getCatalogModelById("minimax-h3-pruned-q4");
    const qwenImg = getCatalogModelById("qwen-image-2.1-q4");
    const flux2 = getCatalogModelById("flux2-klein-4b-q4");
    const svg = getCatalogModelById("unlimited-svg");

    expect(qwen4?.capability).toBe("llm");
    expect(qwen4?.capabilities).toContain("vision");
    expect(qwen4?.capabilities).toContain("video-understanding");
    expect(qwen4?.companionFiles?.some((f) => f.filename === "mmproj-F16.gguf")).toBe(true);
    expect(ltxVideo?.capability).toBe("video");
    expect(minimaxH3?.capability).toBe("video");
    expect(resolveModelPublicDownloadUrl(ltxVideo, VOO_HF_MIRROR_ORIGIN)).toBe(
      "https://hf-mirror.com/city96/LTX-Video-gguf/resolve/main/ltx-video-2b-v0.9-Q4_0.gguf",
    );
    expect(resolveModelPublicDownloadUrl(minimaxH3, VOO_HF_MIRROR_ORIGIN)).toBe(
      "https://hf-mirror.com/nihui-szyl/h3-ncnn",
    );
    expect(minimaxH3?.runtime).toBe("h3-ncnn-vulkan");
    expect(minimaxH3?.files?.includes("h3/transformer/fl2va/transformer-core.ncnn.bin")).toBe(true);
    expect(resolveModelPublicDownloadUrl(qwen4, VOO_HF_HUB_ORIGIN)).toBe(
      "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",
    );
    expect(resolveModelPublicDownloadUrl(qwen4, VOO_HF_MIRROR_ORIGIN)).toBe(
      "https://hf-mirror.com/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",
    );
    expect(resolveModelPublicDownloadUrl(qwenImg, VOO_HF_MIRROR_ORIGIN)).toBe(
      "https://hf-mirror.com/leejet/Qwen-Image-2.1-GGUF/resolve/main/qwen_image_2.1-Q4_K.gguf",
    );
    expect(resolveModelPublicDownloadUrl(flux2, VOO_HF_MIRROR_ORIGIN)).toBe(
      "https://hf-mirror.com/unsloth/FLUX.2-klein-4B-GGUF/resolve/main/flux-2-klein-4b-Q4_K_M.gguf",
    );
    expect(resolveModelPublicDownloadUrl(svg, VOO_HF_MIRROR_ORIGIN)).toBe(
      "https://hf-mirror.com/markldn/Unlimited-SVG-GGUF",
    );

    const html = renderToStaticMarkup(<SettingsLocalEngine />);
    expect(html).toContain('data-testid="local-engine-hf-hub"');
    expect(html).toContain('data-testid="local-engine-hf-mirror"');
    expect(html).toContain('data-testid="local-engine-model-qwen4-35b-a3b-iq4xs"');
    expect(html).toContain('data-testid="local-engine-link-qwen4-35b-a3b-iq4xs"');
    expect(html).toContain('data-testid="local-engine-download-qwen4-35b-a3b-iq4xs"');
    expect(html).toContain(
      'href="https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"',
    );
    expect(html).toContain('data-testid="local-engine-hardware-banner"');
  });

  it("classifies hardware into low / standard / pro tiers and avoids recommending heavy local models on low-spec devices", () => {
    const qwen4 = getCatalogModelById("qwen4-35b-a3b-iq4xs");
    const flux2 = getCatalogModelById("flux2-klein-4b-q4");
    const u2netp = getCatalogModelById("u2netp");

    // Low-spec laptop (8GB RAM, no discrete GPU): basic tools only, prefer cloud
    const low = classifyHardwareForLocalModels({ totalMemoryGb: 8, gpuVramGb: 0 });
    expect(low.tier).toBe("low");
    expect(low.preferCloud).toBe(true);
    expect(low.basicOnly).toBe(true);
    expect(isModelRecommendedForHardware(u2netp, low)).toBe(true);
    expect(isModelRecommendedForHardware(flux2, low)).toBe(false);
    expect(isModelRecommendedForHardware(qwen4, low)).toBe(false);

    // Mid-tier (16GB RAM / 8GB VRAM): basic + fast local image, NOT 35B LLM
    const std = classifyHardwareForLocalModels({ totalMemoryGb: 16, gpuVramGb: 8 });
    expect(std.tier).toBe("standard");
    expect(isModelRecommendedForHardware(u2netp, std)).toBe(true);
    expect(isModelRecommendedForHardware(flux2, std)).toBe(true);
    expect(isModelRecommendedForHardware(qwen4, std)).toBe(false);

    // High-end (RTX 3090 24GB VRAM): full local suite including Qwen 4 35B A3B
    const pro = classifyHardwareForLocalModels({
      totalMemoryGb: 96,
      gpuVramGb: 24,
      gpuName: "NVIDIA GeForce RTX 3090",
      platform: "win32",
      arch: "x64",
    });
    expect(pro.tier).toBe("pro");
    expect(pro.preferCloud).toBe(false);
    expect(isModelRecommendedForHardware(qwen4, pro)).toBe(true);
    expect(isModelRecommendedForHardware(flux2, pro)).toBe(true);
  });
});
