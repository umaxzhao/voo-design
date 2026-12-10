import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { audioSpecificConfig, extractMp4AudioTrack, mixPcmTracks } from "../../src/canvas/editor/mp4_audio_decode.js";

const fixture = new Uint8Array(fs.readFileSync("tests/fixtures/media/multi-audio.mp4"));
const sine = (hz, seconds = 1, rate = 48000) => {
  const data = new Float32Array(rate * seconds);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.sin((2 * Math.PI * hz * i) / rate);
  return { sampleRate: rate, channels: [data] };
};
const crossings = (data) => {
  let count = 0;
  for (let i = 1; i < data.length; i += 1) if ((data[i - 1] < 0) !== (data[i] < 0)) count += 1;
  return count;
};

describe("MP4 audio decoding helpers", () => {
  it("builds AAC AudioSpecificConfig from rate and channels", () => {
    expect([...audioSpecificConfig(48000, 2)]).toEqual([0x11, 0x90]);
    expect([...audioSpecificConfig(44100, 1)]).toEqual([0x12, 0x08]);
    expect(() => audioSpecificConfig(12345, 2)).toThrow(/UNSUPPORTED/);
  });

  it("mixes the selected track and drops the unselected one", () => {
    const tracks = [sine(440), sine(880)];
    const onlySecond = mixPcmTracks(tracks, [0, 1]);
    expect(crossings(onlySecond.channels[0])).toBeGreaterThan(1700);
    const onlyFirst = mixPcmTracks(tracks, [1, 0]);
    expect(crossings(onlyFirst.channels[0])).toBeGreaterThan(850);
    expect(crossings(onlyFirst.channels[0])).toBeLessThan(910);
  });

  it("extracts encoded samples from the second track of the real fixture", async () => {
    const { track, samples } = await extractMp4AudioTrack(fixture, 1);
    expect(track.codec).toContain("mp4a");
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.every((sample) => sample.data.length > 0 && sample.timescale > 0)).toBe(true);
  }, 20000);
});
