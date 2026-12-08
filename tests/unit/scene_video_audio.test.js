import { describe, expect, it } from "vitest";
import { collectAudibleLayers } from "../../src/canvas/editor/scene-video-export.js";

describe("video export audio", () => {
  it("collects only audible, visible video/audio layers", () => {
    const doc = {
      nodes: [
        { id: "video", kind: "video", src: "clip.mp4", media: {} },
        { id: "audio", kind: "audio", src: "music.mp3", media: { volume: 0.5 } },
        { id: "muted", kind: "video", src: "muted.mp4", media: { muted: true } },
        { id: "silent", kind: "video", src: "silent.mp4", media: { volume: 0 } },
        { id: "hidden", kind: "video", src: "hidden.mp4", visible: false },
        { id: "image", kind: "image", src: "still.png" },
      ],
    };
    expect(collectAudibleLayers(doc).map((node) => node.id)).toEqual(["video", "audio"]);
  });
});
