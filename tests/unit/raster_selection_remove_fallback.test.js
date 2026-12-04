import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callHost: vi.fn(),
  repaintLayer: vi.fn(),
  inpaintLocalImage: vi.fn(),
  isLocalAiRepairSupported: vi.fn(),
  isAiRepairModelCached: vi.fn(),
  inpaintWithLocalAi: vi.fn(),
}));

vi.mock("../../src/canvas/rpc.js", () => ({
  callHost: mocks.callHost,
}));

vi.mock("../../src/store/design_store.js", () => ({
  useDesignStore: {
    getState: () => ({
      settings: { timeoutMs: 30000, settleMs: 1000, autoScroll: false },
    }),
  },
}));

vi.mock("../../src/canvas/editor/layer_repaint.js", () => ({
  repaintLayer: mocks.repaintLayer,
}));

vi.mock("../../src/canvas/editor/local_inpaint.js", () => ({
  inpaintLocalImage: mocks.inpaintLocalImage,
}));

vi.mock("../../src/canvas/editor/local_ai_repair.js", () => ({
  isLocalAiRepairSupported: mocks.isLocalAiRepairSupported,
  isAiRepairModelCached: mocks.isAiRepairModelCached,
  inpaintWithLocalAi: mocks.inpaintWithLocalAi,
}));

import { createSelectionActions } from "../../src/canvas/components/editor_hooks/raster-selection-actions.js";

function stubCanvasDocument() {
  const createdCanvases = [];
  vi.stubGlobal("document", {
    createElement: (tag) => {
      if (tag !== "canvas") return {};
      const ctx = {
        drawImage: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
      };
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ctx,
        toDataURL: vi.fn(() => "data:image/png;base64,scratch"),
        _ctx: ctx,
      };
      createdCanvases.push(canvas);
      return canvas;
    },
  });
  return createdCanvases;
}

function makeContext() {
  const replaceNodeBitmap = vi.fn(async () => true);
  return {
    engine: {
      replaceNodeBitmap,
      setRegionHint: vi.fn(),
    },
    pendingObjectStroke: {},
    ensureMattingModel: vi.fn(async () => true),
    setMaskError: vi.fn(),
    setMaskProgress: vi.fn(),
    setLassoBusy: vi.fn(),
    isCurrent: () => true,
  };
}

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  stubCanvasDocument();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("raster-selection-actions runRemoveBrush fallback chain", () => {
  it("falls back to local Telea inpainting when callHost returns null and no API/LaMa model is ready", async () => {
    mocks.callHost.mockResolvedValue(null);
    mocks.repaintLayer.mockRejectedValue(
      Object.assign(new Error("providerNotConfigured"), {
        code: "providerNotConfigured",
      }),
    );
    mocks.isLocalAiRepairSupported.mockReturnValue(false);
    mocks.inpaintLocalImage.mockReturnValue("data:image/png;base64,telea");

    const ctx = makeContext();
    const { runRemoveBrush } = createSelectionActions(ctx);

    const ok = await runRemoveBrush(
      "node-1",
      { width: 64, height: 64 },
      [
        { x: 10, y: 12 },
        { x: 24, y: 26 },
      ],
      16,
    );

    expect(ok).toBe(true);
    expect(mocks.callHost).toHaveBeenCalledTimes(1);
    expect(mocks.repaintLayer).toHaveBeenCalledTimes(1);
    expect(mocks.inpaintWithLocalAi).not.toHaveBeenCalled();
    expect(mocks.inpaintLocalImage).toHaveBeenCalledTimes(1);
    expect(ctx.engine.replaceNodeBitmap).toHaveBeenCalledWith(
      "node-1",
      "data:image/png;base64,telea",
      { resetCrop: true },
    );
  });

  it("uses cached local LaMa AI repair before Telea when host and API repaint are unavailable", async () => {
    mocks.callHost.mockResolvedValue(null);
    mocks.repaintLayer.mockRejectedValue(new Error("providerNotConfigured"));
    mocks.isLocalAiRepairSupported.mockReturnValue(true);
    mocks.isAiRepairModelCached.mockResolvedValue(true);
    mocks.inpaintWithLocalAi.mockResolvedValue("data:image/png;base64,lama");

    const ctx = makeContext();
    const { runRemoveBrush } = createSelectionActions(ctx);

    await expect(
      runRemoveBrush("node-1", { width: 64, height: 64 }, [{ x: 16, y: 16 }], 20),
    ).resolves.toBe(true);

    expect(mocks.inpaintWithLocalAi).toHaveBeenCalledTimes(1);
    expect(mocks.inpaintLocalImage).not.toHaveBeenCalled();
    expect(ctx.engine.replaceNodeBitmap).toHaveBeenCalledWith(
      "node-1",
      "data:image/png;base64,lama",
      { resetCrop: true },
    );
  });

  it("falls back to Telea when cached local LaMa throws at runtime", async () => {
    mocks.callHost.mockResolvedValue(null);
    mocks.repaintLayer.mockRejectedValue(new Error("providerNotConfigured"));
    mocks.isLocalAiRepairSupported.mockReturnValue(true);
    mocks.isAiRepairModelCached.mockResolvedValue(true);
    mocks.inpaintWithLocalAi.mockRejectedValue(new Error("ortSessionFailed"));
    mocks.inpaintLocalImage.mockReturnValue("data:image/png;base64,telea-after-lama");

    const ctx = makeContext();
    const { runRemoveBrush } = createSelectionActions(ctx);

    await expect(
      runRemoveBrush("node-1", { width: 64, height: 64 }, [{ x: 20, y: 20 }], 18),
    ).resolves.toBe(true);

    expect(mocks.inpaintWithLocalAi).toHaveBeenCalledTimes(1);
    expect(mocks.inpaintLocalImage).toHaveBeenCalledTimes(1);
    expect(ctx.engine.replaceNodeBitmap).toHaveBeenCalledWith(
      "node-1",
      "data:image/png;base64,telea-after-lama",
      { resetCrop: true },
    );
  });

  it("uses configured API repaint when callHost returns null and skips local fallback", async () => {
    mocks.callHost.mockResolvedValue(null);
    mocks.repaintLayer.mockResolvedValue("data:image/png;base64,api-repaint");

    const ctx = makeContext();
    const { runRemoveBrush } = createSelectionActions(ctx);

    await expect(
      runRemoveBrush("node-1", { width: 64, height: 64 }, [{ x: 8, y: 8 }], 12),
    ).resolves.toBe(true);

    expect(mocks.repaintLayer).toHaveBeenCalledTimes(1);
    expect(mocks.inpaintWithLocalAi).not.toHaveBeenCalled();
    expect(mocks.inpaintLocalImage).not.toHaveBeenCalled();
    expect(ctx.engine.replaceNodeBitmap).toHaveBeenCalledWith(
      "node-1",
      "data:image/png;base64,api-repaint",
      { resetCrop: true },
    );
  });

  it("uses host result directly when host bridge responds with an image", async () => {
    mocks.callHost.mockResolvedValue({
      images: ["data:image/png;base64,host-image"],
    });

    const ctx = makeContext();
    const { runRemoveBrush } = createSelectionActions(ctx);

    await expect(
      runRemoveBrush("node-1", { width: 64, height: 64 }, [{ x: 8, y: 8 }], 12),
    ).resolves.toBe(true);

    expect(mocks.repaintLayer).not.toHaveBeenCalled();
    expect(mocks.inpaintLocalImage).not.toHaveBeenCalled();
    expect(ctx.engine.replaceNodeBitmap).toHaveBeenCalledWith(
      "node-1",
      "data:image/png;base64,host-image",
      { resetCrop: true },
    );
  });
});
