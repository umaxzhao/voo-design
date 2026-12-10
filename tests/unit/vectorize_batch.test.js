import { describe, expect, it, vi } from "vitest";

import {
  applyVectorizeOutcome,
  runVectorizeQueue,
} from "../../src/canvas/components/editor_hooks/use_vectorize_image_command.js";

describe("batch vectorize queue", () => {
  it("runs every selected layer in selection order", async () => {
    const calls = [];
    const outcome = await runVectorizeQueue({
      layerIds: ["img-1", "img-2", "img-3"],
      run: async (layerId) => calls.push(layerId),
    });
    expect(calls).toEqual(["img-1", "img-2", "img-3"]);
    expect(outcome.succeeded).toEqual(["img-1", "img-2", "img-3"]);
    expect(outcome.failed).toEqual([]);
    expect(outcome.summary).toBe("3 succeeded, 0 failed");
  });

  it("reports progress before each layer", async () => {
    const progress = [];
    await runVectorizeQueue({
      layerIds: ["img-1", "img-2"],
      run: async () => {},
      onProgress: (entry) => progress.push(entry),
    });
    expect(progress).toEqual([
      { index: 0, total: 2, layerId: "img-1" },
      { index: 1, total: 2, layerId: "img-2" },
    ]);
  });

  it("continues after a layer fails and summarises the outcome", async () => {
    const failure = new Error("unsupported pixels");
    const calls = [];
    const outcome = await runVectorizeQueue({
      layerIds: ["img-1", "img-2", "img-3"],
      run: async (layerId) => {
        calls.push(layerId);
        if (layerId === "img-2") throw failure;
      },
    });
    expect(calls).toEqual(["img-1", "img-2", "img-3"]);
    expect(outcome.succeeded).toEqual(["img-1", "img-3"]);
    expect(outcome.failed).toEqual([{ layerId: "img-2", error: failure }]);
    expect(outcome.summary).toBe("2 succeeded, 1 failed");
  });

  it("selects the failed layers and reports a partial result", () => {
    const engine = { selectExactly: vi.fn(), setRegionHint: vi.fn() };
    const outcome = {
      succeeded: ["img-1"],
      failed: [{ layerId: "img-2", error: new Error("boom") }, { layerId: "img-3", error: new Error("boom") }],
      summary: "1 succeeded, 2 failed",
    };
    expect(applyVectorizeOutcome(engine, outcome)).toEqual({
      succeeded: 1,
      failed: 2,
      summary: "editor.vectorize.summary",
    });
    expect(engine.selectExactly).toHaveBeenCalledWith(["img-2", "img-3"]);
    expect(engine.setRegionHint).toHaveBeenCalledWith("editor.vectorize.summary", "error");
    const translate = (key, params) => `${key}:${params.succeeded}/${params.failed}`;
    expect(applyVectorizeOutcome(engine, outcome, translate).summary).toBe("editor.vectorize.summary:1/2");
  });

  it("reports success when nothing failed", () => {
    const engine = { selectExactly: vi.fn(), setRegionHint: vi.fn() };
    applyVectorizeOutcome(engine, { succeeded: ["img-1"], failed: [], summary: "1 succeeded, 0 failed" });
    expect(engine.selectExactly).not.toHaveBeenCalled();
    expect(engine.setRegionHint).toHaveBeenCalledWith("editor.vectorize.summary");
  });

  it("stops the queue when cancelled mid-run", async () => {
    const controller = new AbortController();
    const calls = [];
    await expect(
      runVectorizeQueue({
        layerIds: ["img-1", "img-2", "img-3"],
        signal: controller.signal,
        run: async (layerId) => {
          calls.push(layerId);
          if (layerId === "img-1") controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toEqual(["img-1"]);
  });

  it("does not start when the signal is already cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const run = vi.fn();
    await expect(
      runVectorizeQueue({ layerIds: ["img-1"], signal: controller.signal, run }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(run).not.toHaveBeenCalled();
  });
});
