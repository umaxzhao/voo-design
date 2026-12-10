import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalEngineServer } from "../../electron/local_engine_server.js";
import {
  VOO_ALL_CATALOG_MODELS,
  VOO_HF_HUB_ORIGIN,
  VOO_LOCAL_CAPABILITY_ID,
  resolveModelPublicDownloadUrl,
} from "../../src/shared/local_engine_contract.js";
import {
  clearVooEngineAuthToken,
  listVooEngine3dModels,
  listVooEngineModels,
  resolveLocalEngineChatConfig,
  resolveLocalEngineImageConfig,
  resolveLocalEngineUnlimitedSvgEndpoint,
  setConnectedVooEngineEndpoint,
  setVooEngineAuthToken,
} from "../../src/shared/voo_engine_client.js";
import { LOCAL_CAPABILITY } from "../../src/shared/local_capabilities.js";
import { generateVector } from "../../src/canvas/agent/canvas-tools-vector-assets.js";

const cleanups = [];
const CAPABILITY_IDS = new Set(Object.values(VOO_LOCAL_CAPABILITY_ID));

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-model-audit-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function startEmptyEngine() {
  const stateDir = makeTempDir();
  const modelsRoot = path.join(stateDir, "models");
  const server = createLocalEngineServer({ port: 0, stateDir, modelsRoot });
  const started = await server.start();
  cleanups.push(() => server.stop());
  const snapshot = await (await fetch(`${started.endpoint}/models`)).json();
  return { endpoint: started.endpoint, token: started.token, snapshot };
}

function hasInstallPlan(model) {
  return Boolean(
    model?.configurableSource ||
      (model?.filename && model?.sourceUrl) ||
      (model?.repo && Array.isArray(model?.files) && model.files.length > 0),
  );
}

afterEach(async () => {
  setConnectedVooEngineEndpoint(null);
  vi.unstubAllGlobals();
  delete globalThis.window;
  while (cleanups.length > 0) await cleanups.pop()();
});

describe("local model entry audit", () => {
  it("lists every entry with an id, capability, capabilities and public source", () => {
    const ids = VOO_ALL_CATALOG_MODELS.map((model) => model.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const model of VOO_ALL_CATALOG_MODELS) {
      expect(model.id, "id").toBeTruthy();
      expect(model.name, model.id).toBeTruthy();
      expect(CAPABILITY_IDS.has(model.capability), model.id).toBe(true);
      expect(Array.isArray(model.capabilities), model.id).toBe(true);
      expect(resolveModelPublicDownloadUrl(model, VOO_HF_HUB_ORIGIN), model.id).toBeTruthy();
    }
  });

  it("has a retry/download plan for every entry except the paint slots", () => {
    // Paint slots point at diffusers-style MLX repos but declare no files, so
    // POST /models/:id/install answers source_url_not_configured. That is an
    // explicit error, not a silent failure, but the retry path is still a gap.
    const gaps = VOO_ALL_CATALOG_MODELS.filter((model) => !hasInstallPlan(model)).map((model) => model.id);
    expect(gaps).toEqual(["paint-small", "paint-large"]);
  });

  it("reports every catalog entry as not-ready when the models root is empty", async () => {
    const { snapshot } = await startEmptyEngine();
    expect(snapshot.models).toHaveLength(VOO_ALL_CATALOG_MODELS.length);
    for (const model of VOO_ALL_CATALOG_MODELS) {
      const row = snapshot.models.find((entry) => entry.id === model.id);
      expect(row, model.id).toBeTruthy();
      if (model.tier === "managed") expect(row.installed, model.id).toBe(false);
      expect(["ready", "downloadable"], model.id).toContain(row.status);
    }
  });

  it("answers an explicit install error for the paint slots without a plan", async () => {
    const { endpoint, token } = await startEmptyEngine();
    const response = await fetch(`${endpoint}/models/paint-small/install`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toMatchObject({ ok: false, error: "source_url_not_configured" });
    expect(body.detail).toContain("paint-small");
  });

  it("never claims a local model is ready when the engine lists it as uninstalled", async () => {
    const { endpoint, snapshot } = await startEmptyEngine();
    const capabilities = {
      image: { ready: false, readyModels: [] },
      video: { ready: false, readyModels: [] },
      "3d": { ready: false, readyModels: [] },
    };
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      const target = String(url);
      if (target.endsWith("/models")) return Response.json(snapshot);
      if (target.endsWith("/capabilities")) {
        return Response.json({ ok: true, service: "voo-local-engine", capabilities });
      }
      throw new Error(`unexpected request ${target}`);
    }));
    setConnectedVooEngineEndpoint(endpoint);
    setVooEngineAuthToken(endpoint, "audit-token");
    cleanups.push(() => clearVooEngineAuthToken(endpoint));

    await expect(resolveLocalEngineUnlimitedSvgEndpoint()).resolves.toBeNull();
    await expect(resolveLocalEngineImageConfig()).resolves.toBeNull();
    await expect(listVooEngineModels(endpoint, LOCAL_CAPABILITY.IMAGE_GENERATION)).resolves.toEqual([]);
    await expect(listVooEngineModels(endpoint, LOCAL_CAPABILITY.VIDEO_GENERATION)).resolves.toEqual([]);
    await expect(listVooEngine3dModels(endpoint)).resolves.toEqual([]);
    await expect(resolveLocalEngineChatConfig("qwen4-35b-a3b-iq4xs")).rejects.toMatchObject({
      code: "localModelUnavailable",
      modelId: "qwen4-35b-a3b-iq4xs",
    });
  });

  it("does not fall back to LLM SVG when Unlimited-SVG was ready but failed", async () => {
    const editor = {
      getDoc: () => ({ width: 800, height: 600, nodes: [] }),
      getDocument: () => ({ width: 800, height: 600, nodes: [] }),
      insertPreparedSvg: vi.fn(),
      selectExactly: vi.fn(),
    };
    globalThis.window = { __vooEditor: editor };
    const llm = { complete: vi.fn() };
    await expect(
      generateVector(
        { prompt: "a mark", method: "auto" },
        {
          unlimitedSvgReady: true,
          imageGenerator: async () => { throw new Error("local raster failed"); },
          llm,
        },
      ),
    ).rejects.toThrow("local raster failed");
    expect(llm.complete).not.toHaveBeenCalled();
  });
});
