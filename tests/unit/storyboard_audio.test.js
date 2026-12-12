import { describe, expect, it, vi } from "vitest";
import { audioMixKey, renderStoryboardAudio } from "../../src/canvas/storyboard/storyboard_audio.js";

function fakeContext() {
  const gains = [];
  const sources = [];
  const limiter = {
    threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
    attack: { value: 0 }, release: { value: 0 }, connect: vi.fn(),
  };
  const context = {
    destination: {},
    createDynamicsCompressor: () => limiter,
    createGain: () => {
      const node = {
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
      gains.push(node);
      return node;
    },
    createBufferSource: () => {
      const node = { buffer: null, connect: vi.fn(), start: vi.fn() };
      sources.push(node);
      return node;
    },
    startRendering: vi.fn(async () => "mixed"),
  };
  return { context, gains, sources, limiter };
}

describe("storyboard audio mix", () => {
  it("schedules audible clips with user and transition fades through a limiter", async () => {
    const fake = fakeContext();
    const decode = vi.fn(async (_context, source) =>
      source === "blob:good" ? { duration: 5 } : null,
    );
    const entries = [
      { shot: { id: "a", videoAsset: { url: "blob:good" }, volume: 0.5, fadeIn: 0.2, fadeOut: 0.1 }, start: 0, duration: 1, fadeIn: 0, fadeOut: 0.2 },
      { shot: { id: "muted", videoAsset: { url: "blob:good" }, muted: true }, start: 0, duration: 1 },
      { shot: { id: "missing", videoAsset: { url: "blob:missing" } }, start: 0, duration: 1 },
      { shot: { id: "silent", videoAsset: { url: "blob:good" }, volume: 0 }, start: 0, duration: 1 },
    ];
    const result = await renderStoryboardAudio({
      entries,
      decode,
      createContext: () => fake.context,
    });
    expect(result.scheduled).toBe(1);
    expect(result.buffer).toBe("mixed");
    expect(fake.limiter.connect).toHaveBeenCalledWith(fake.context.destination);
    expect(fake.sources).toHaveLength(1);
    expect(fake.sources[0].start).toHaveBeenCalledWith(0, 0, 1);
    // user gain + transition gain, each with at least one envelope write.
    expect(fake.gains).toHaveLength(2);
    expect(fake.gains[0].gain.linearRampToValueAtTime).toHaveBeenCalled();
    expect(fake.gains[1].gain.linearRampToValueAtTime).toHaveBeenCalled();
  });

  it("returns no audio when every entry is muted or silent", async () => {
    const fake = fakeContext();
    const result = await renderStoryboardAudio({
      entries: [{ shot: { id: "a", videoAsset: { url: "blob:good" }, muted: true }, start: 0, duration: 1 }],
      decode: async () => ({ duration: 1 }),
      createContext: () => fake.context,
    });
    expect(result.buffer).toBeNull();
    expect(result.scheduled).toBe(0);
    expect(fake.context.startRendering).not.toHaveBeenCalled();
  });

  it("keys the mix by clip, timing, fades and volume", () => {
    const base = { shot: { id: "a", videoAsset: { url: "u" }, volume: 1 }, start: 0, duration: 1 };
    expect(audioMixKey([base])).toBe(audioMixKey([{ ...base }]));
    expect(audioMixKey([base])).not.toBe(audioMixKey([{ ...base, shot: { ...base.shot, volume: 0.5 } }]));
    expect(audioMixKey([base])).not.toBe(audioMixKey([{ ...base, start: 1 }]));
  });
});
