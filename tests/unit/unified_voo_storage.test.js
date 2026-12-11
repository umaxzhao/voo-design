import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VOO_DEFAULT_DATA_DIR_DISPLAY,
  VOO_DEFAULT_MODELS_DIR_DISPLAY,
  VOO_DEFAULT_PROJECTS_DIR_DISPLAY,
  deriveSiblingModelsDir,
  deriveSiblingProjectsDir,
} from "../../src/shared/local_engine_contract.js";
import { createLocalEngineServer, sdServerSamplingArgsForModel } from "../../electron/local_engine_server.js";
import { buildEngineGenerationBody } from "../../src/shared/voo_engine_client.js";
import { installTauriDesktopBridge } from "../../src/shared/tauri_desktop_bridge.js";

const tempDirs = [];
function makeTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  }
});

describe("Unified VOO storage directory contract (~/Documents/VOO/{Projects,Models})", () => {
  it("exposes unified display constants and derives sibling Projects/Models paths for POSIX & Windows", () => {
    expect(VOO_DEFAULT_DATA_DIR_DISPLAY).toBe("~/Documents/VOO");
    expect(VOO_DEFAULT_PROJECTS_DIR_DISPLAY).toBe("~/Documents/VOO/Projects");
    expect(VOO_DEFAULT_MODELS_DIR_DISPLAY).toBe("~/Documents/VOO/Models");

    expect(deriveSiblingModelsDir("/Users/alice/Documents/VOO/Projects")).toBe("/Users/alice/Documents/VOO/Models");
    expect(deriveSiblingModelsDir("C:\\Users\\alice\\Documents\\VOO\\Projects\\")).toBe("C:\\Users\\alice\\Documents\\VOO\\Models");
    expect(deriveSiblingModelsDir("D:\\CustomVOO")).toBe("D:\\CustomVOO\\Models");

    expect(deriveSiblingProjectsDir("/Users/alice/Documents/VOO/Models")).toBe("/Users/alice/Documents/VOO/Projects");
    expect(deriveSiblingProjectsDir("C:\\Data\\VOO\\Models")).toBe("C:\\Data\\VOO\\Projects");
  });

  it("defaults local engine modelsRoot to <Documents>/VOO/Models on a fresh install", async () => {
    const docsRoot = makeTmp("voo-docs-");
    const stateDir = makeTmp("voo-state-");
    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      env: {
        VOO_DOCUMENTS_ROOT: docsRoot,
        VOO_LOCAL_ENGINE_LEGACY_EXTERNAL_DIR: "",
      },
    });
    const info = await server.start();
    try {
      const health = await (await fetch(`${info.endpoint}/health`)).json();
      expect(health.modelsRoot).toBe(path.join(docsRoot, "VOO", "Models"));
    } finally {
      await server.stop();
    }
  });

  it("keeps reading legacy stateDir/models if populated and unified Models dir is empty", async () => {
    const docsRoot = makeTmp("voo-docs-legacy-");
    const stateDir = makeTmp("voo-state-legacy-");
    const legacyModels = path.join(stateDir, "models");
    fs.mkdirSync(path.join(legacyModels, "llama-server", "qwen"), { recursive: true });
    fs.writeFileSync(path.join(legacyModels, "llama-server", "qwen", "model.gguf"), "stub");

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      env: {
        VOO_DOCUMENTS_ROOT: docsRoot,
        VOO_LOCAL_ENGINE_LEGACY_EXTERNAL_DIR: "",
      },
    });
    const info = await server.start();
    try {
      const health = await (await fetch(`${info.endpoint}/health`)).json();
      expect(health.modelsRoot).toBe(legacyModels);
    } finally {
      await server.stop();
    }
  });

  it("prefers populated unified <Documents>/VOO/Models over populated legacy directories", async () => {
    const docsRoot = makeTmp("voo-docs-unified-");
    const stateDir = makeTmp("voo-state-unified-");
    const unifiedModels = path.join(docsRoot, "VOO", "Models");
    const legacyModels = path.join(stateDir, "models");
    fs.mkdirSync(path.join(unifiedModels, "sd-server", "flux2"), { recursive: true });
    fs.writeFileSync(path.join(unifiedModels, "sd-server", "flux2", "flux.gguf"), "stub");
    fs.mkdirSync(path.join(legacyModels, "llama-server", "old"), { recursive: true });
    fs.writeFileSync(path.join(legacyModels, "llama-server", "old", "old.gguf"), "stub");

    const server = createLocalEngineServer({
      port: 0,
      stateDir,
      env: {
        VOO_DOCUMENTS_ROOT: docsRoot,
        VOO_LOCAL_ENGINE_LEGACY_EXTERNAL_DIR: "",
      },
    });
    const info = await server.start();
    try {
      const health = await (await fetch(`${info.endpoint}/health`)).json();
      expect(health.modelsRoot).toBe(unifiedModels);
    } finally {
      await server.stop();
    }
  });
});

describe("Tauri desktop bridge native workspace disk adapter", () => {
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.window = {
      __TAURI_INTERNALS__: {
        invoke: vi.fn(),
      },
    };
  });

  afterEach(() => {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
    vi.restoreAllMocks();
  });

  it("exposes workspace bridge on vooDesktop and electronAPI with Uint8Array read/write and change notifications", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    installTauriDesktopBridge();

    expect(globalThis.window.vooDesktop.workspace).toBeDefined();
    expect(globalThis.window.electronAPI.workspace).toBe(globalThis.window.vooDesktop.workspace);

    const events = [];
    const unsub = globalThis.window.vooDesktop.workspace.onChanged((ev) => events.push(ev));

    invoke.mockResolvedValueOnce({
      ok: true,
      file: { id: "C:\\Users\\u\\Documents\\VOO\\Projects\\Poster.voo", path: "C:\\Users\\u\\Documents\\VOO\\Projects\\Poster.voo" },
    });
    const written = await globalThis.window.vooDesktop.workspace.writeFileBytes(
      "Poster.voo",
      new Uint8Array([86, 79, 79]),
      { overwrite: true, folder: "Brand" },
    );
    expect(written.ok).toBe(true);
    // tauriInvoke always forwards Tauri's optional invoke options argument, so
    // the third argument is an explicit undefined here.
    expect(invoke).toHaveBeenCalledWith("workspace_write_file_bytes", {
      name: "Poster.voo",
      bytes: [86, 79, 79],
      options: { overwrite: true, folder: "Brand" },
    }, undefined);
    expect(events.map((e) => e.type)).toEqual(["file-written"]);

    invoke.mockResolvedValueOnce({ ok: true, bytes: [86, 79, 79, 2] });
    const read = await globalThis.window.vooDesktop.workspace.readFileBytes("Poster.voo");
    expect(read.bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(read.bytes)).toEqual([86, 79, 79, 2]);
    unsub();
  });

  it("authenticates localEngine.setStorageDir and auto-syncs sibling Models dir on workspace switch when present", async () => {
    const invoke = globalThis.window.__TAURI_INTERNALS__.invoke;
    const fetchMock = vi.fn(async (url) => {
      if (String(url).endsWith("/auth/handshake")) {
        return { status: 200, json: async () => ({ ok: true, token: "tok-123" }) };
      }
      return { status: 200, json: async () => ({ ok: true, modelsRoot: "D:\\VOO\\Models" }) };
    });
    globalThis.fetch = fetchMock;

    installTauriDesktopBridge();
    invoke.mockResolvedValueOnce({
      ok: true,
      path: "D:\\VOO\\Projects",
      modelsDir: "D:\\VOO\\Models",
      modelsDirExists: true,
    });
    invoke.mockResolvedValueOnce({ serving: true });

    const res = await globalThis.window.vooDesktop.workspace.setDirectory("D:\\VOO\\Projects");
    expect(res.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 10));

    const storageCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/models/storage"));
    expect(storageCall).toBeDefined();
    expect(storageCall[1].headers.Authorization).toBe("Bearer tok-123");
    expect(JSON.parse(storageCall[1].body)).toEqual({ modelsRoot: "D:\\VOO\\Models" });
  });
});

describe("Local sd-server model-specific sampling defaults (prevent dark over-guided FLUX.2)", () => {
  it("configures distilled FLUX.2 Klein 4B & FLUX.1 schnell with cfg_scale 1.0 and 4 euler steps", () => {
    expect(
      sdServerSamplingArgsForModel({
        modelId: "flux2-klein-4b-q4",
        mainPath: "C:\\Users\\u\\Documents\\VOO\\Models\\sd-server\\flux2-klein-4b-q4\\flux-2-klein-4b-Q4_K_M.gguf",
      }),
    ).toEqual(["--cfg-scale", "1.0", "--steps", "4", "--sampling-method", "euler"]);
    expect(
      sdServerSamplingArgsForModel({
        modelId: "flux1-schnell-q4",
        mainPath: "/models/flux1-schnell-Q4_K_S.gguf",
      }),
    ).toEqual(["--cfg-scale", "1.0", "--steps", "4", "--sampling-method", "euler"]);
    expect(
      sdServerSamplingArgsForModel({
        modelId: "flux1-dev-q4",
        mainPath: "/models/flux1-dev-Q4_K_S.gguf",
      }),
    ).toEqual(["--cfg-scale", "1.0", "--guidance", "3.5", "--steps", "20", "--sampling-method", "euler"]);
  });

  it("configures Qwen Image 2.1 standard (cfg 2.5) and turbo variants cleanly", () => {
    expect(
      sdServerSamplingArgsForModel({
        modelId: "qwen-image-2.1-q4",
        mainPath: "/Users/u/Documents/VOO/Models/sd-server/qwen-image-2.1-q4/qwen_image_2.1-Q4_K.gguf",
      }),
    ).toEqual(["--cfg-scale", "2.5", "--steps", "20", "--sampling-method", "euler"]);

    expect(
      sdServerSamplingArgsForModel({
        modelId: "qwen-image-2.1-turbo",
        mainPath: "/Users/u/Documents/VOO/Models/sd-server/qwen-image-2.1-turbo/qwen_image_2.1_turbo.gguf",
      }),
    ).toEqual(["--cfg-scale", "1.0", "--steps", "8", "--sigmas", "qwen-image-2.1-turbo", "--sampling-method", "euler"]);
  });

  it("forwards model id and WxH aspect size through buildEngineGenerationBody so FLUX.2 fast routing and aspect ratios work", () => {
    const body = buildEngineGenerationBody({
      request: {
        model: "flux2-klein-4b-q4",
        prompt: "Sunlit retro soda bottles",
        size: "1024x640",
        n: 1,
      },
    });
    expect(body.model).toBe("flux2-klein-4b-q4");
    expect(body.width).toBe(1024);
    expect(body.height).toBe(640);
    expect(body.size).toBe("1024x640");
    expect(body.batch_count).toBe(1);
  });
});
