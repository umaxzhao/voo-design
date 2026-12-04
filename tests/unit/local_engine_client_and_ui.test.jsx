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
import {
  clearVooEngineAuthToken,
  discoverVooLocalEngine,
  pingVooEngine,
  setConnectedVooEngineEndpoint,
  submitVooEngine3dJob,
  pollVooEngine3dJob,
} from "../../src/shared/voo_engine_client.js";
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
    expect(enHtml).toContain('data-testid="local-engine-storage-input"');
    expect(enHtml).toContain('data-testid="local-engine-model-shape-small"');
    expect(enHtml).toContain('data-testid="local-engine-model-realesr-general-x4v3"');
    expect(enHtml).toContain("VOO Local Engine");

    await loadLocale("zh");
    const zhHtml = renderToStaticMarkup(<SettingsLocalEngine />);
    expect(zhHtml).toContain("统一本地服务");
    expect(zhHtml).toContain("模型存储目录");
  });
});
