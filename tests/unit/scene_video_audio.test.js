import { afterEach, describe, expect, it, vi } from "vitest";
import { audioLayerSpan, collectAudibleLayers, deterministicExportEligible, mediaEnvelopeAt, qualityBitrateMultiplier, resolveAudioTrackIndex, sceneVideoBitrate, sceneVideoFormatSupported } from "../../src/canvas/editor/scene-video-export.js";

afterEach(() => vi.unstubAllGlobals());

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

  it("scales the recorder bitrate with output pixels and caps it", () => {
    expect(sceneVideoBitrate(1920, 1080, 30)).toBeGreaterThan(4_000_000);
    expect(sceneVideoBitrate(3840, 2160, 60)).toBe(40_000_000);
    expect(sceneVideoBitrate(320, 200, 30)).toBe(4_000_000);
  });

  it("offers the deterministic MP4 path for any document and leaves audio to the mux step", () => {
    const silent = { nodes: [{ id: "rect", kind: "rect" }] };
    const audible = { nodes: [{ id: "clip", kind: "video", src: "clip.mp4", media: {} }] };
    expect(deterministicExportEligible(silent, "mp4")).toBe(true);
    expect(deterministicExportEligible(audible, "mp4")).toBe(true);
    expect(deterministicExportEligible(silent, "webm")).toBe(false);
  });

  it("maps export quality to explicit bitrate multipliers", () => {
    expect(qualityBitrateMultiplier(0.5)).toBe(0.5);
    expect(qualityBitrateMultiplier(0.75)).toBe(1);
    expect(qualityBitrateMultiplier(0.92)).toBe(1.5);
    const low = sceneVideoBitrate(1920, 1080, 30, 0.5);
    const medium = sceneVideoBitrate(1920, 1080, 30, 0.75);
    const high = sceneVideoBitrate(1920, 1080, 30, 0.92);
    expect(low).toBeLessThan(medium);
    expect(medium).toBeLessThan(high);
  });

  it("keeps track selection on the WebCodecs path and off the fallback", () => {
    expect(resolveAudioTrackIndex({ deterministic: true, requested: 1 })).toBe(1);
    expect(resolveAudioTrackIndex({ deterministic: false, requested: 1 })).toBe(0);
    expect(resolveAudioTrackIndex({ deterministic: true, requested: -2 })).toBe(0);
  });

  it("spans an open-ended audio layer to the document duration", () => {
    expect(audioLayerSpan({ timing: { start: 2 } }, 10)).toBe(8);
    expect(audioLayerSpan({ timing: { start: 2, end: 6 } }, 10)).toBe(4);
    expect(audioLayerSpan({}, 10)).toBe(10);
    // A zero-length or inverted range still leaves a usable envelope span.
    expect(audioLayerSpan({ timing: { start: 5, end: 5 } }, 10)).toBe(0.001);
  });

  it("fades audio in and out over the clip span", () => {
    expect(mediaEnvelopeAt(0, 10, 2, 2)).toBe(0);
    expect(mediaEnvelopeAt(1, 10, 2, 2)).toBe(0.5);
    expect(mediaEnvelopeAt(5, 10, 2, 2)).toBe(1);
    expect(mediaEnvelopeAt(9, 10, 2, 2)).toBe(0.5);
    expect(mediaEnvelopeAt(10, 10, 2, 2)).toBe(0);
    expect(mediaEnvelopeAt(5, 10, 0, 0)).toBe(1);
  });

  it("lets the export button start when WebCodecs can encode MP4", () => {
    vi.stubGlobal("VideoEncoder", function VideoEncoder() {});
    expect(sceneVideoFormatSupported("mp4")).toBe(true);
    expect(sceneVideoFormatSupported("webm")).toBe(false);
  });
});
