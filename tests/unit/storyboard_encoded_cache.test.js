import { describe, expect, it } from "vitest";
import {
  createIndexedDbEncodedCache,
  deserializeEncodedChunks,
  serializeEncodedChunks,
} from "../../src/canvas/storyboard/storyboard_encoded_cache.js";

class FakeEncodedVideoChunk {
  constructor({ type, timestamp, duration, data }) {
    this.type = type;
    this.timestamp = timestamp;
    this.duration = duration;
    this.data = new Uint8Array(data);
    this.byteLength = this.data.byteLength;
  }
  copyTo(target) {
    target.set(this.data);
  }
}

const sourceChunk = {
  type: "key",
  timestamp: 0,
  duration: 33333,
  byteLength: 3,
  copyTo(target) {
    target.set([1, 2, 3]);
  },
};

describe("storyboard encoded cache", () => {
  it("round-trips chunks and decoder config without losing bytes", () => {
    const entries = serializeEncodedChunks([
      {
        chunk: sourceChunk,
        meta: {
          decoderConfig: {
            codec: "avc1.42001f",
            codedWidth: 320,
            codedHeight: 180,
            description: new Uint8Array([4, 5, 6]),
          },
        },
      },
    ]);
    expect(entries[0].data).toEqual(new Uint8Array([1, 2, 3]));
    const [restored] = deserializeEncodedChunks(entries, {
      EncodedVideoChunkClass: FakeEncodedVideoChunk,
    });
    expect(restored.chunk).toMatchObject({ type: "key", timestamp: 0, duration: 33333 });
    expect([...restored.chunk.data]).toEqual([1, 2, 3]);
    expect([...new Uint8Array(restored.meta.decoderConfig.description)]).toEqual([4, 5, 6]);
  });

  it("keeps one manifest entry per segment and supports reuse", async () => {
    const cache = createIndexedDbEncodedCache("unit");
    await cache.clear();
    await cache.set("shot-a:0", [{ chunk: sourceChunk, meta: null }]);
    await cache.set("shot-a:0", [{ chunk: sourceChunk, meta: null }]);
    await cache.set("shot-b:0", [{ chunk: sourceChunk, meta: null }]);
    expect(await cache.count()).toBe(2);
    expect((await cache.keys()).sort()).toEqual(["shot-a:0", "shot-b:0"]);
    expect(await cache.has("shot-a:0")).toBe(true);
    expect((await cache.get("shot-a:0")).length).toBe(1);
    await cache.delete("shot-a:0");
    expect(await cache.has("shot-a:0")).toBe(false);
    await cache.clear();
    expect(await cache.count()).toBe(0);
  });
});
