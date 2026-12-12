import { describe, expect, it, vi } from "vitest";
import {
  findNewVideoNode,
  videoAssetFromNode,
  videoNodeIds,
  watchForShotVideo,
} from "../../src/canvas/storyboard/storyboard_video_adapter.js";

const docWith = (...nodes) => ({ nodes });

describe("storyboard video adapter", () => {
  it("finds only a newly generated visible video node", () => {
    const before = docWith({ id: "old", kind: "video", src: "old.mp4" });
    const known = videoNodeIds(before);
    const next = docWith(
      { id: "old", kind: "video", src: "old.mp4" },
      { id: "image", kind: "image", src: "still.png" },
      { id: "hidden", kind: "video", src: "hidden.mp4", visible: false },
      { id: "new", kind: "video", src: "new.mp4" },
    );
    expect(findNewVideoNode(next, known)?.id).toBe("new");
    expect(findNewVideoNode(before, known)).toBeNull();
  });

  it("resolves the node URL and playable metadata", async () => {
    const asset = await videoAssetFromNode(
      { id: "v", kind: "video", src: "blob:new", name: "Hero" },
      { loadMetadata: async () => ({ duration: 2.5, width: 1280, height: 720 }) },
    );
    expect(asset).toMatchObject({
      url: "blob:new",
      name: "Hero",
      nodeId: "v",
      duration: 2.5,
      width: 1280,
      height: 720,
    });
  });

  it("watches the document and reports the next clip once", async () => {
    const ready = vi.fn();
    const failed = vi.fn();
    let doc = docWith();
    const cancel = watchForShotVideo({
      getDocument: () => doc,
      knownIds: videoNodeIds(doc),
      resolveAsset: async (node) => ({ url: node.src }),
      onReady: ready,
      onFailed: failed,
      pollMs: 5,
      timeoutMs: 100,
    });
    doc = docWith({ id: "v", kind: "video", src: "clip.mp4" });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(ready).toHaveBeenCalledWith({ url: "clip.mp4" });
    expect(failed).not.toHaveBeenCalled();
    cancel();
  });

  it("times out and can be cancelled", async () => {
    const failed = vi.fn();
    const cancel = watchForShotVideo({
      getDocument: () => docWith(),
      knownIds: new Set(),
      resolveAsset: async () => null,
      onReady: vi.fn(),
      onFailed: failed,
      pollMs: 5,
      timeoutMs: 15,
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(failed).toHaveBeenCalled();
    cancel();
  });
});
