import { describe, expect, it, vi } from "vitest";

import { runVectorizeQueue } from "../../src/canvas/components/editor_hooks/use_vectorize_image_command.js";

describe("batch vectorize queue", () => {
  it("runs every selected layer in selection order", async () => {
    const calls = [];
    const completed = await runVectorizeQueue({
      layerIds: ["img-1", "img-2", "img-3"],
      run: async (layerId) => calls.push(layerId),
    });
    expect(calls).toEqual(["img-1", "img-2", "img-3"]);
    expect(completed).toEqual(["img-1", "img-2", "img-3"]);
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
