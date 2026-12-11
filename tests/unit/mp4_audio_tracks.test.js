import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { listMp4AudioTracks } from "../../src/canvas/editor/mp4_audio_tracks.js";

const fixture = new Uint8Array(fs.readFileSync("tests/fixtures/media/multi-audio.mp4"));

describe("MP4 audio track inspection", () => {
  it("lists both audio tracks of the real two-track fixture", () => {
    const tracks = listMp4AudioTracks(fixture);
    expect(tracks).toHaveLength(2);
    for (const track of tracks) {
      expect(track.codec).toBe("mp4a");
      expect(track.channels).toBeGreaterThan(0);
      expect(track.sampleRate).toBeGreaterThan(0);
      expect(track.durationSeconds).toBeGreaterThan(0);
    }
    expect(tracks[0].index).toBe(0);
    expect(tracks[1].index).toBe(1);
  });

  it("returns an empty list for a non-MP4 payload", () => {
    expect(listMp4AudioTracks(new Uint8Array([1, 2, 3]))).toEqual([]);
  });
});
