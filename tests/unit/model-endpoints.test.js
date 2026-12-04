import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => { vi.resetModules(); vi.stubEnv("VITE_MODEL_BASE_URL", ""); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

describe("local model distribution endpoints", () => {
  it("defaults to the deployed editor model directory", async () => {
    const { MODEL_BASE_URL } = await import("../../src/shared/app_endpoints.js");
    const { MATTING_MODELS } = await import("../../src/canvas/editor/matting_models.js");
    const { UPSCALE_MODELS } = await import("../../src/canvas/editor/upscale_models.js");
    expect(MODEL_BASE_URL).toBe("https://voo.run/editor/models");
    expect(MATTING_MODELS[0].url).toBe(`${MODEL_BASE_URL}/rmbg-1.4-fp16.onnx`);
    expect(UPSCALE_MODELS.every(model => model.url.startsWith(`${MODEL_BASE_URL}/`))).toBe(true);
  });

  it("prefers bundled BEN3 on full desktop builds, falls back to bundled U2-NetP, and preserves RMBG-1.4 elsewhere", async () => {
    const { currentMattingModel } = await import("../../src/canvas/editor/matting_models.js");
    expect((await currentMattingModel()).id).toBe("rmbg-1.4");
    const isModelBundled = vi.fn().mockImplementation(async (name) => name === "ben3-fp16.onnx" || name === "u2netp.onnx");
    vi.stubGlobal("window", { electronAPI: { isModelBundled } });
    expect((await currentMattingModel()).id).toBe("ben3");
    expect(isModelBundled).toHaveBeenCalledWith("ben3-fp16.onnx");
    isModelBundled.mockImplementation(async (name) => name === "u2netp.onnx");
    expect((await currentMattingModel()).id).toBe("u2netp");
    expect(isModelBundled).toHaveBeenCalledWith("u2netp.onnx");
    isModelBundled.mockResolvedValue(false);
    expect((await currentMattingModel()).id).toBe("rmbg-1.4");
  });

  it("retains custom model hosting overrides and removes trailing slashes", async () => {
    vi.stubEnv("VITE_MODEL_BASE_URL", "https://models.example.test/weights///");
    const { MODEL_BASE_URL } = await import("../../src/shared/app_endpoints.js");
    const { MATTING_MODELS } = await import("../../src/canvas/editor/matting_models.js");
    expect(MODEL_BASE_URL).toBe("https://models.example.test/weights");
    expect(MATTING_MODELS[0].url).toBe("https://models.example.test/weights/rmbg-1.4-fp16.onnx");
  });

  it("honors explicitly selected BEN3 in both the bundled and the download edition", async () => {
    const { setSetting } = await import("../../src/shared/settings.js");
    const { currentMattingModel, MATTING_MODEL_KEY } = await import("../../src/canvas/editor/matting_models.js");
    await setSetting(MATTING_MODEL_KEY, "ben3");
    vi.stubGlobal("window", { electronAPI: { isModelBundled: vi.fn().mockResolvedValue(true) } });
    expect(await currentMattingModel()).toMatchObject({ id: "ben3", url: "https://voo.run/editor/models/ben3-fp16.onnx" });
    vi.unstubAllGlobals();
    expect((await currentMattingModel()).id).toBe("ben3");
  });
});
