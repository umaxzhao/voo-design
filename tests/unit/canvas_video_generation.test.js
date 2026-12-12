import { describe, it, expect, vi } from "vitest";
import {
  DEFAULT_VIDEO_SHOT_DURATION,
  VIDEO_GENERATION_ERROR,
  generateVideo,
  insertVideoShot,
  probeVideoMetadata,
  resolveVideoRoute,
} from "../../src/canvas/agent/video_generation.js";
import {
  EXECUTORS,
  CANVAS_TOOL_NAMES,
  CANVAS_TOOL_SCHEMAS,
} from "../../src/canvas/agent/canvas_tools.js";
import { AGENT_SETTING } from "../../src/canvas/agent/agent-settings.js";

const NOW = 1_000_000;
const route = { providerId: "vooCloud", modelId: "doubao-seedance-2-5-260628" };
const catalog = {
  items: [{ id: route.modelId, kind: "video", priceUnit: "second", priceCredits: 2 }],
  cachedAt: NOW,
};

function shot(overrides = {}) {
  return {
    id: "shot-1",
    index: 0,
    state: "approved",
    duration: 5,
    motionPrompt: "slow push in",
    action: "A door opens",
    thumbnail: "data:image/png;base64,AA",
    versionHash: "version-1",
    approval: {
      valid: true,
      versionHash: "version-1",
      stillHash: "still-1",
      quote: { currency: "credits", estimatedCredits: 10 },
      approvedAt: 123,
    },
    ...overrides,
  };
}

function board(overrides = {}) {
  return {
    id: "board-1",
    mode: "video_model",
    modeChosen: true,
    output: { aspect: "16:9", quality: "standard" },
    pricing: { currency: "credits" },
    shots: [shot()],
    ...overrides,
  };
}

function context(overrides = {}) {
  return {
    board: board(),
    bridge: {
      edit: vi.fn(async () => ({})),
      requestReview: vi.fn(async () => ({ gate: { ok: true, reason: null } })),
    },
    preflightOptions: {
      resolveRoute: vi.fn(async () => route),
      readCatalog: () => catalog,
      now: NOW,
    },
    ...overrides,
  };
}

describe("resolveVideoRoute", () => {
  it("prefers the video provider and model saved in settings", async () => {
    const readSetting = vi.fn((key) =>
      key === AGENT_SETTING.VIDEO_PROVIDER_ID
        ? "vooCloud"
        : key === AGENT_SETTING.VIDEO_MODEL_ID
          ? "wan3.0-video"
          : null,
    );
    const resolve = vi.fn();
    await expect(resolveVideoRoute({ readSetting, resolve })).resolves.toEqual({
      providerId: "vooCloud",
      modelId: "wan3.0-video",
    });
    expect(resolve).not.toHaveBeenCalled();
  });

  it("falls back to the executable video model route", async () => {
    const resolve = vi.fn(async () => ({ providerId: "vooCloud", modelId: "doubao-seedance-2-5-260628" }));
    await expect(resolveVideoRoute({ readSetting: () => null, resolve })).resolves.toEqual({
      providerId: "vooCloud",
      modelId: "doubao-seedance-2-5-260628",
    });
  });

  it("never replaces an explicit local video choice with a remote route", async () => {
    const readSetting = vi.fn((key) =>
      key === AGENT_SETTING.VIDEO_PROVIDER_ID ? "local" : null,
    );
    const resolve = vi.fn(async () => ({
      providerId: "vooCloud",
      modelId: "wan3.0-video",
    }));
    // A local-only choice with no model yet stays local: the preflight then
    // blocks with a clear "no model" error instead of submitting remotely.
    await expect(resolveVideoRoute({ readSetting, resolve })).resolves.toEqual({
      providerId: "local",
      modelId: null,
    });
    expect(resolve).not.toHaveBeenCalled();
  });

  it("reports no capability when no video adapter can run", async () => {
    await expect(
      resolveVideoRoute({ readSetting: () => null, resolve: async () => null }),
    ).resolves.toBeNull();
  });
});

describe("generateVideo", () => {
  it("refuses without an open Storyboard before any provider call", async () => {
    const deps = context({ bridge: null });
    await expect(generateVideo({}, deps)).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.NO_STORYBOARD,
    });
  });

  it("requests board review with the shot's request, quote and version", async () => {
    const deps = context();
    const result = await generateVideo({}, deps);
    expect(deps.bridge.requestReview).toHaveBeenCalledTimes(1);
    expect(deps.bridge.requestReview.mock.calls[0][0]).toMatchObject({
      shotId: "shot-1",
      versionHash: "version-1",
      providerId: route.providerId,
      modelId: route.modelId,
      quote: { available: true, amount: 10, currency: "credits" },
    });
    expect(result).toMatchObject({
      status: "reviewRequired",
      shotId: "shot-1",
      versionHash: "version-1",
      providerId: route.providerId,
      modelId: route.modelId,
      quote: { available: true, amount: 10 },
      request: {
        model: route.modelId,
        prompt: "slow push in\nA door opens",
        duration: 5,
        image: "data:image/png;base64,AA",
        aspect: "16:9",
        quality: "standard",
      },
    });
  });

  it("never takes authority from tool arguments", async () => {
    const deps = context();
    const result = await generateVideo({
      shotId: "shot-1",
      prompt: "caller prompt",
      duration: 99,
      image: "data:image/png;base64,EVIL",
      shotVersion: "forged",
      assetHash: "forged",
      quote: { scope: "forged", estimatedCredits: 0 },
      generationMode: "llm_animation",
    }, deps);
    expect(result.request).toMatchObject({
      prompt: "slow push in\nA door opens",
      duration: 5,
      image: "data:image/png;base64,AA",
    });
    expect(result.versionHash).toBe("version-1");
    expect(result.quote.amount).toBe(10);
    expect(deps.bridge.requestReview.mock.calls[0][0].versionHash).toBe("version-1");
  });

  it("refuses a shot without an approved still", async () => {
    const bare = shot({ thumbnail: null, keyframeId: null, assetHash: null, approval: { valid: true, versionHash: "version-1", stillHash: null } });
    const deps = context({ board: board({ shots: [bare] }) });
    await expect(generateVideo({}, deps)).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.STILL_MISSING,
    });
    expect(deps.bridge.requestReview).not.toHaveBeenCalled();
  });

  it("requires an explicit board mode", async () => {
    const deps = context({ board: board({ mode: null, modeChosen: false }) });
    await expect(generateVideo({}, deps)).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.MODE_REQUIRED,
    });
    expect(deps.bridge.requestReview).not.toHaveBeenCalled();
  });

  it("never creates a video job on the LLM animation path", async () => {
    const deps = context({ board: board({ mode: "llm_animation" }) });
    const result = await generateVideo({}, deps);
    expect(result).toMatchObject({
      status: "llmAnimation",
      providerId: null,
      modelId: null,
      request: null,
      videoJobs: 0,
    });
    expect(deps.bridge.requestReview).not.toHaveBeenCalled();
  });

  it("blocks an unknown or expired price instead of reviewing a charge", async () => {
    const unknown = context({
      preflightOptions: { resolveRoute: async () => route, readCatalog: () => ({ items: [], cachedAt: NOW }), now: NOW },
    });
    await expect(generateVideo({}, unknown)).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.QUOTE_UNAVAILABLE,
      quote: { available: false, reason: "modelNotPriced" },
    });
    expect(unknown.bridge.requestReview).not.toHaveBeenCalled();

    const expired = context({
      preflightOptions: { resolveRoute: async () => route, readCatalog: () => catalog, now: NOW + 48 * 60 * 60 * 1000 },
    });
    await expect(generateVideo({}, expired)).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.QUOTE_UNAVAILABLE,
      quote: { available: false, reason: "priceExpired" },
    });
    expect(expired.bridge.requestReview).not.toHaveBeenCalled();
  });

  it("does not treat a token rate as a total", async () => {
    const deps = context({
      preflightOptions: {
        resolveRoute: async () => route,
        readCatalog: () => ({ items: [{ id: route.modelId, kind: "video", priceUnit: "1m_video_tokens", priceCredits: 3 }], cachedAt: NOW }),
        now: NOW,
      },
    });
    await expect(generateVideo({}, deps)).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.QUOTE_UNAVAILABLE,
      quote: { available: false, reason: "perTokenRateIsNotTotal" },
    });
  });

  it("blocks a local-only video choice with no model instead of submitting remotely", async () => {
    const deps = context({
      preflightOptions: {
        resolveRoute: async () => ({ providerId: "local", modelId: null }),
      },
    });
    await expect(generateVideo({}, deps)).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.NO_MODEL,
      message: expect.stringContaining("noModelConfiguredFor:local"),
    });
    expect(deps.bridge.requestReview).not.toHaveBeenCalled();
  });

  it("routes a local video provider through board review too", async () => {
    const deps = context({
      preflightOptions: {
        resolveRoute: async () => ({ providerId: "local", modelId: "local-video" }),
        readCatalog: () => ({ items: [{ id: "local-video", kind: "video", priceUnit: "second", priceCredits: 0 }], cachedAt: NOW }),
        now: NOW,
      },
    });
    const result = await generateVideo({}, deps);
    expect(result).toMatchObject({ status: "reviewRequired", providerId: "local" });
    expect(deps.bridge.requestReview).toHaveBeenCalledTimes(1);
  });

  it("returns reviewRequired for an unapproved retry and never auto-submits", async () => {
    const failed = shot({ state: "failed", approval: { valid: false, versionHash: "old", stillHash: "still-1" } });
    const deps = context({ board: board({ shots: [failed] }) });
    const result = await generateVideo({}, deps);
    expect(result.status).toBe("reviewRequired");
    expect(deps.bridge.requestReview).toHaveBeenCalledTimes(1);
  });

  it("reports a submitted review without claiming the agent submitted", async () => {
    const deps = context();
    deps.bridge.requestReview = vi.fn(async () => ({ submitted: true, submission: { taskId: "task-1" } }));
    await expect(generateVideo({}, deps)).resolves.toMatchObject({
      status: "submitted",
      submission: { taskId: "task-1" },
    });
  });
});

describe("insertVideoShot", () => {
  it("uses the storyboard service and reports undo availability", async () => {
    const bridge = { edit: vi.fn(async () => ({ shots: [], canUndo: true })) };
    await expect(
      insertVideoShot({ url: "https://x/a.mp4", duration: 3, bridge }),
    ).resolves.toMatchObject({ inserted: true, canUndo: true });
    expect(bridge.edit).toHaveBeenCalledWith({ op: "add", videoUrl: "https://x/a.mp4", duration: 3 });
  });

  it("fails clearly when no storyboard is open", async () => {
    await expect(insertVideoShot({ url: "https://x/a.mp4", duration: 3, bridge: null })).rejects.toMatchObject({
      code: VIDEO_GENERATION_ERROR.NO_STORYBOARD,
    });
  });
});

describe("agent tool registry", () => {
  it("exposes generate_video to UI, shortcut and agent entry points", () => {
    expect(CANVAS_TOOL_NAMES).toContain("generate_video");
    expect(CANVAS_TOOL_SCHEMAS.find((tool) => tool.function.name === "generate_video")).toBeTruthy();
    expect(EXECUTORS.generate_video).toBe(generateVideo);
  });

  it("does not expose authority-bearing arguments", () => {
    const schema = CANVAS_TOOL_SCHEMAS.find((tool) => tool.function.name === "generate_video");
    expect(Object.keys(schema.function.parameters.properties)).toEqual(["shotId"]);
  });
});

describe("probeVideoMetadata", () => {
  function fakeVideo() {
    const video = { preload: "", src: "", videoWidth: 640, videoHeight: 360, duration: 2.5,
      removeAttribute: vi.fn(), load: vi.fn() };
    return video;
  }

  it("reads duration and size once metadata loads", async () => {
    const video = fakeVideo();
    const promise = probeVideoMetadata("blob:clip", { createVideo: () => video });
    video.onloadedmetadata();
    await expect(promise).resolves.toEqual({ duration: 2.5, width: 640, height: 360 });
    expect(video.src).toBe("blob:clip");
  });

  it("resolves null when the clip cannot be decoded", async () => {
    const video = fakeVideo();
    const promise = probeVideoMetadata("blob:bad", { createVideo: () => video });
    video.onerror();
    await expect(promise).resolves.toBeNull();
  });

  it("resolves null without a video element factory", async () => {
    await expect(probeVideoMetadata("blob:x")).resolves.toBeNull();
  });

  it("creates the video element from the document when one exists", async () => {
    const video = fakeVideo();
    const createElement = vi.fn(() => video);
    vi.stubGlobal("document", { createElement });
    try {
      const promise = probeVideoMetadata("blob:clip");
      video.onloadedmetadata();
      await expect(promise).resolves.toEqual({ duration: 2.5, width: 640, height: 360 });
      expect(createElement).toHaveBeenCalledWith("video");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("DEFAULT_VIDEO_SHOT_DURATION", () => {
  it("stays the documented fallback", () => {
    expect(DEFAULT_VIDEO_SHOT_DURATION).toBe(5);
  });
});
