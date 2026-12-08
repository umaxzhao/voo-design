import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearStoryboardProject,
  persistStoryboardVideo,
  readStoryboardProject,
  restoreStoryboardProject,
  saveStoryboardProject,
  storyboardStorageKey,
} from "../../src/canvas/storyboard/storyboard_project_store.js";

const storage = new Map();
vi.stubGlobal("localStorage", {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
});
vi.stubGlobal("URL", {
  createObjectURL: (blob) => `blob:restored-${blob.size}`,
});

afterEach(() => storage.clear());

describe("storyboard project store", () => {
  it("round-trips shot metadata without a dead object URL", () => {
    saveStoryboardProject("canvas-1", [
      {
        id: "shot-1",
        action: "Wide shot",
        state: "generated",
        retryCount: 2,
        videoAsset: { url: "blob:old", assetId: "asset-1", duration: 2, width: 320, height: 180 },
      },
    ]);
    const saved = readStoryboardProject("canvas-1");
    expect(saved.shots[0]).toMatchObject({ id: "shot-1", retryCount: 2, state: "generated" });
    expect(saved.shots[0].videoAsset.url).toBeNull();
    expect(storage.has(storyboardStorageKey("canvas-1"))).toBe(true);
  });

  it("rebuilds the object URL from the stored blob", async () => {
    saveStoryboardProject("canvas-1", [
      { id: "shot-1", videoAsset: { url: null, assetId: "asset-1" } },
    ]);
    const shots = await restoreStoryboardProject("canvas-1", {
      getBlob: async () => new Blob(["video"]),
    });
    expect(shots[0].videoAsset.url).toBe("blob:restored-5");
  });

  it("persists a generated clip under a durable shot key", async () => {
    const put = vi.fn(async () => true);
    const id = await persistStoryboardVideo("canvas-1", "shot-1", new Blob(["x"]), { put });
    expect(id).toBe("storyboard:canvas-1:shot-1");
    expect(put).toHaveBeenCalledWith(id, expect.any(Blob));
  });

  it("clears the project row and its assets", async () => {
    saveStoryboardProject("canvas-1", [{ id: "shot-1", videoAsset: { assetId: "asset-1" } }]);
    const remove = vi.fn(async () => true);
    await clearStoryboardProject("canvas-1", [{ videoAsset: { assetId: "asset-1" } }], { remove });
    expect(storage.has(storyboardStorageKey("canvas-1"))).toBe(false);
    expect(remove).toHaveBeenCalledWith("asset-1");
  });
});
