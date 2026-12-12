import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProviderConfig: vi.fn(),
  listProviderModels: vi.fn(),
  getStoredModelRoutesAsync: vi.fn(),
  getSetting: vi.fn(),
  getPerformanceTier: vi.fn(),
  getStoredCustomProviders: vi.fn(),
}));

vi.mock("../../src/canvas/provider_client.js", () => ({
  getProviderConfig: mocks.getProviderConfig,
  listProviderModels: mocks.listProviderModels,
}));

vi.mock("../../src/shared/settings.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getSetting: mocks.getSetting,
    getSettingAsync: vi.fn(async (key) => mocks.getSetting(key)),
  };
});

vi.mock("../../src/shared/custom_providers.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getStoredCustomProviders: mocks.getStoredCustomProviders,
  };
});

vi.mock("../../src/shared/model-routes.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getStoredModelRoutesAsync: mocks.getStoredModelRoutesAsync,
    getPerformanceTier: mocks.getPerformanceTier,
  };
});

import {
  performanceTierGovernsRoute,
  resolveCanvasModelRoute,
  resolveCanvasModelRouteCandidates,
  resolveCanvasModelRouteFallbackChain,
  resolveModelRoute,
  resolveProviderForRoute,
} from "../../src/canvas/model_route_resolver.js";
import { MODEL_ROUTE_ID } from "../../src/shared/model-routes.js";
import {
  DASHSCOPE_IMAGE_MODEL_ID,
  DEFAULT_API_IMAGE_MODEL_ID,
  LOCAL_ENGINE_DEFAULT_MODEL_ID,
  PROVIDER_ID,
} from "../../src/shared/providers.js";
import { PERFORMANCE_TIER } from "../../src/shared/performance-tier.js";
import { AGENT_SETTING } from "../../src/canvas/agent/agent-settings.js";

let settingsMap = {};

beforeEach(() => {
  settingsMap = {};
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.getSetting.mockImplementation((key) => settingsMap[key] ?? null);
  mocks.getStoredModelRoutesAsync.mockResolvedValue({});
  mocks.getPerformanceTier.mockReturnValue({ tier: PERFORMANCE_TIER.HIGH });
  mocks.getStoredCustomProviders.mockReturnValue([]);
  mocks.getProviderConfig.mockResolvedValue({ configured: false });
  mocks.listProviderModels.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("model_route_resolver", () => {
  it("returns an empty chain when no image-edit provider is configured", async () => {
    const chain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    expect(chain).toEqual([]);
    await expect(
      resolveCanvasModelRoute(MODEL_ROUTE_ID.OUTPAINT, null),
    ).resolves.toBeNull();
  });

  it("resolves configured cloud image-edit providers for repaint and outpaint", async () => {
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured: providerId === PROVIDER_ID.DASHSCOPE,
    }));

    const repaintChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    const outpaintChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.OUTPAINT,
    );

    expect(repaintChain).toEqual([
      {
        providerId: PROVIDER_ID.DASHSCOPE,
        modelId: DASHSCOPE_IMAGE_MODEL_ID,
      },
    ]);
    expect(outpaintChain).toEqual(repaintChain);
  });

  it("prioritizes the user's Settings image model choice and keeps other configured providers as fallback", async () => {
    settingsMap[AGENT_SETTING.IMAGE_PROVIDER_ID] = PROVIDER_ID.AI_302;
    settingsMap[AGENT_SETTING.IMAGE_MODEL_ID] = "gpt-image-1.5";
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured:
        providerId === PROVIDER_ID.AI_302 ||
        providerId === PROVIDER_ID.DASHSCOPE,
    }));

    const chain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );

    expect(chain).toEqual([
      { providerId: PROVIDER_ID.AI_302, modelId: "gpt-image-1.5" },
      { providerId: PROVIDER_ID.DASHSCOPE, modelId: DASHSCOPE_IMAGE_MODEL_ID },
    ]);
  });

  it("prefers running local engine on high tier and switches to cloud-first on low tier", async () => {
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured:
        providerId === PROVIDER_ID.LOCAL || providerId === PROVIDER_ID.AI_302,
    }));
    mocks.listProviderModels.mockResolvedValue([
      {
        id: "qwen-image-2.1-q4",
        capabilities: ["image-generation", "image-edit"],
      },
    ]);

    const highTierChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    expect(highTierChain).toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "qwen-image-2.1-q4" },
      { providerId: PROVIDER_ID.AI_302, modelId: DEFAULT_API_IMAGE_MODEL_ID },
    ]);

    mocks.getPerformanceTier.mockReturnValue({ tier: PERFORMANCE_TIER.LOW });
    const lowTierChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    expect(lowTierChain).toEqual([
      { providerId: PROVIDER_ID.AI_302, modelId: DEFAULT_API_IMAGE_MODEL_ID },
      { providerId: PROVIDER_ID.LOCAL, modelId: "qwen-image-2.1-q4" },
    ]);
  });

  it("skips a running local engine whose loaded model does not support image-edit", async () => {
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured:
        providerId === PROVIDER_ID.LOCAL ||
        providerId === PROVIDER_ID.DASHSCOPE,
    }));
    mocks.listProviderModels.mockResolvedValue([
      {
        id: "flux-schnell-q4",
        capabilities: ["image-generation"],
      },
    ]);

    const chain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.SELECTION_REPAINT,
    );
    expect(chain).toEqual([
      { providerId: PROVIDER_ID.DASHSCOPE, modelId: DASHSCOPE_IMAGE_MODEL_ID },
    ]);
  });

  it("includes a stopped-but-installed desktop local engine when compatible weights are on disk", async () => {
    vi.stubGlobal("window", {
      vooDesktop: {
        localEngine: {
          status: vi.fn(async () => ({
            ok: true,
            value: {
              serving: false,
              runtime: { installed: true },
              models: [{ id: LOCAL_ENGINE_DEFAULT_MODEL_ID, installed: true }],
            },
          })),
          start: vi.fn(),
        },
      },
    });
    mocks.getProviderConfig.mockResolvedValue({ configured: false });

    const chain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    expect(chain).toEqual([
      {
        providerId: PROVIDER_ID.LOCAL,
        modelId: LOCAL_ENGINE_DEFAULT_MODEL_ID,
      },
    ]);
  });

  it("locks to an explicit per-route choice in voo.modelRoutes without silently falling back", async () => {
    mocks.getStoredModelRoutesAsync.mockResolvedValue({
      [MODEL_ROUTE_ID.EDITOR_IMAGE]: {
        providerId: PROVIDER_ID.DASHSCOPE,
        modelId: "qwen-image-edit-plus",
      },
    });
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured:
        providerId === PROVIDER_ID.DASHSCOPE ||
        providerId === PROVIDER_ID.AI_302,
    }));

    const lockedChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    expect(lockedChain).toEqual([
      { providerId: PROVIDER_ID.DASHSCOPE, modelId: "qwen-image-edit-plus" },
    ]);

    // When the explicitly locked provider is unconfigured, do not silently substitute.
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured: providerId === PROVIDER_ID.AI_302,
    }));
    const unconfiguredLocked = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    expect(unconfiguredLocked).toEqual([]);
  });

  it("keeps an explicit Models-tab local image choice local when the local engine is unavailable", async () => {
    settingsMap[AGENT_SETTING.IMAGE_PROVIDER_ID] = PROVIDER_ID.LOCAL;
    settingsMap[AGENT_SETTING.IMAGE_MODEL_ID] = LOCAL_ENGINE_DEFAULT_MODEL_ID;
    // A configured cloud gateway must not replace the user's local-only choice.
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured: providerId === PROVIDER_ID.AI_302,
    }));

    const chain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.IMAGE_GENERATION,
    );
    expect(chain).toEqual([]);
  });

  it("keeps an explicit Models-tab local image choice local after a local failure", async () => {
    settingsMap[AGENT_SETTING.IMAGE_PROVIDER_ID] = PROVIDER_ID.LOCAL;
    settingsMap[AGENT_SETTING.IMAGE_MODEL_ID] = LOCAL_ENGINE_DEFAULT_MODEL_ID;
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured:
        providerId === PROVIDER_ID.LOCAL || providerId === PROVIDER_ID.AI_302,
    }));
    mocks.listProviderModels.mockResolvedValue([
      {
        id: LOCAL_ENGINE_DEFAULT_MODEL_ID,
        capabilities: ["image-generation", "image-edit"],
      },
    ]);

    const chain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.IMAGE_GENERATION,
    );
    // One candidate: a local failure is reported, never silently retried on a paid provider.
    expect(chain).toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: LOCAL_ENGINE_DEFAULT_MODEL_ID },
    ]);
  });

  it("supports configured custom DashScope gateways", async () => {
    mocks.getStoredCustomProviders.mockReturnValue([
      {
        id: "custom:dashscope_gateway",
        name: "My DashScope",
        defaultBaseUrl: "https://dashscope.example.com/v1",
        protocol: "dashscope",
        models: [{ id: "qwen-image-3.0-pro", label: "Qwen Image" }],
      },
    ]);
    mocks.getProviderConfig.mockImplementation(async ({ providerId }) => ({
      providerId,
      configured: providerId === "custom:dashscope_gateway",
    }));

    const candidates = await resolveCanvasModelRouteCandidates(
      MODEL_ROUTE_ID.OUTPAINT,
      {},
    );
    expect(candidates).toEqual([
      {
        providerId: "custom:dashscope_gateway",
        modelId: "qwen-image-3.0-pro",
      },
    ]);
  });

  it("exposes route metadata and performance-tier governance helpers", () => {
    expect(performanceTierGovernsRoute(MODEL_ROUTE_ID.REPAINT)).toBe(true);
    expect(performanceTierGovernsRoute(MODEL_ROUTE_ID.OUTPAINT)).toBe(true);
    expect(performanceTierGovernsRoute(MODEL_ROUTE_ID.IMAGE_GENERATION)).toBe(
      true,
    );
    expect(performanceTierGovernsRoute(MODEL_ROUTE_ID.AUDIO_GENERATION)).toBe(
      false,
    );

    const route = resolveModelRoute("repaint");
    expect(route?.routeId).toBe(MODEL_ROUTE_ID.REPAINT);
    expect(resolveProviderForRoute(route)).toBe(PROVIDER_ID.LOCAL);
    expect(resolveModelRoute("unknown-intent")).toBeNull();
  });

  it("routes stopped-state model3d-generation through unified VOO_ENGINE to installed shape-small", async () => {
    const localEngineStatus = vi.fn(async () => ({
      ok: true,
      value: {
        serving: false,
        runtime: { installed: true },
        models: [
          {
            id: "realesr-general-x4v3",
            capability: "upscale",
            installed: true,
          },
          {
            id: "bria-rmbg",
            capability: "matting",
            installed: true,
          },
          {
            id: "shape-small",
            capability: "3d",
            capabilities: ["3d", "model3d-generation"],
            installed: true,
          },
        ],
      },
    }));
    vi.stubGlobal("window", {
      vooDesktop: {
        localEngine: {
          status: localEngineStatus,
          start: vi.fn(),
        },
      },
    });
    mocks.getProviderConfig.mockResolvedValue({ configured: false });

    const chain3d = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.MODEL_3D_GENERATION,
    );
    expect(localEngineStatus).toHaveBeenCalledTimes(1);
    expect(chain3d).toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "shape-small" },
    ]);
  });

  it("never matches upscale/matting/repair/vectorize/3d models for stopped-state image-generation, repaint, or outpaint", async () => {
    vi.stubGlobal("window", {
      vooDesktop: {
        localEngine: {
          status: vi.fn(async () => ({
            ok: true,
            value: {
              serving: false,
              runtime: { installed: true },
              models: [
                {
                  id: "realesr-general-x4v3",
                  capability: "upscale",
                  installed: true,
                },
                {
                  id: "realesrgan-anime-4x",
                  capabilities: ["upscale"],
                  installed: true,
                },
                {
                  id: "bria-rmbg",
                  capability: "matting",
                  installed: true,
                },
                {
                  id: "lama-512-int8",
                  capability: "repair",
                  installed: true,
                },
                {
                  id: "rustorizer-v1",
                  capability: "vectorize",
                  installed: true,
                },
                {
                  id: "shape-small",
                  capability: "3d",
                  installed: true,
                },
              ],
            },
          })),
          start: vi.fn(),
        },
      },
    });
    mocks.getProviderConfig.mockResolvedValue({ configured: false });

    await expect(
      resolveCanvasModelRouteFallbackChain(MODEL_ROUTE_ID.IMAGE_GENERATION),
    ).resolves.toEqual([]);
    await expect(
      resolveCanvasModelRouteFallbackChain(MODEL_ROUTE_ID.REPAINT),
    ).resolves.toEqual([]);
    await expect(
      resolveCanvasModelRouteFallbackChain(MODEL_ROUTE_ID.OUTPAINT),
    ).resolves.toEqual([]);
    await expect(
      resolveCanvasModelRouteFallbackChain(MODEL_ROUTE_ID.SELECTION_REPAINT),
    ).resolves.toEqual([]);
  });

  it("selects only capability-matching stopped-state models for image-generation, repaint, outpaint, and 3d", async () => {
    vi.stubGlobal("window", {
      vooDesktop: {
        localEngine: {
          status: vi.fn(async () => ({
            ok: true,
            value: {
              serving: false,
              runtime: { installed: true },
              models: [
                {
                  id: "realesr-general-x4v3",
                  capability: "upscale",
                  capabilities: ["upscale"],
                  installed: true,
                },
                {
                  id: "flux-schnell-q4",
                  capabilities: ["image-generation"],
                  installed: true,
                },
                {
                  id: "sd-server-qwen-image",
                  capability: "image",
                  capabilities: ["image-generation", "image-edit"],
                  installed: true,
                },
                {
                  id: "shape-small",
                  capability: "3d",
                  installed: true,
                },
              ],
            },
          })),
          start: vi.fn(),
        },
      },
    });
    mocks.getProviderConfig.mockResolvedValue({ configured: false });

    const imgGenChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.IMAGE_GENERATION,
    );
    expect(imgGenChain).toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "flux-schnell-q4" },
    ]);

    const repaintChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.REPAINT,
    );
    expect(repaintChain).toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "sd-server-qwen-image" },
    ]);

    const outpaintChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.OUTPAINT,
    );
    expect(outpaintChain).toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "sd-server-qwen-image" },
    ]);

    const model3dChain = await resolveCanvasModelRouteFallbackChain(
      MODEL_ROUTE_ID.MODEL_3D_GENERATION,
    );
    expect(model3dChain).toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "shape-small" },
    ]);
  });

  it("supports singular capability:'image' for editable local models while excluding generation-only models from repaint", async () => {
    vi.stubGlobal("window", {
      vooDesktop: {
        localEngine: {
          status: vi.fn(async () => ({
            ok: true,
            value: {
              serving: false,
              runtime: { installed: true },
              models: [
                {
                  id: "realesr-general-x4v3",
                  capability: "upscale",
                  installed: true,
                },
                {
                  id: "sd-server-qwen-image",
                  capability: "image",
                  installed: true,
                },
              ],
            },
          })),
          start: vi.fn(),
        },
      },
    });
    mocks.getProviderConfig.mockResolvedValue({ configured: false });

    await expect(
      resolveCanvasModelRouteFallbackChain(MODEL_ROUTE_ID.IMAGE_GENERATION),
    ).resolves.toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "sd-server-qwen-image" },
    ]);
    await expect(
      resolveCanvasModelRouteFallbackChain(MODEL_ROUTE_ID.REPAINT),
    ).resolves.toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "sd-server-qwen-image" },
    ]);
    await expect(
      resolveCanvasModelRouteFallbackChain(MODEL_ROUTE_ID.OUTPAINT),
    ).resolves.toEqual([
      { providerId: PROVIDER_ID.LOCAL, modelId: "sd-server-qwen-image" },
    ]);
  });
});
