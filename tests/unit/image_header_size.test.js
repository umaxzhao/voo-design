import { describe, expect, it } from "vitest";
import { imageHeaderSize } from "../../src/canvas/editor/image_header_size.js";

const bytes = (...parts) => Uint8Array.from(parts.flat());

describe("image header sizes", () => {
  it("reads an ICO directory entry", () => {
    // ICONDIR (type 1, one entry) + a 32x16 entry; 0 means 256.
    const ico = bytes([0, 0, 1, 0, 1, 0], [32, 16, 0, 0, 1, 0, 32, 0], new Uint8Array(16));
    expect(imageHeaderSize(ico)).toEqual({ width: 32, height: 16 });
    const large = bytes([0, 0, 1, 0, 1, 0], [0, 0, 0, 0, 1, 0, 32, 0], new Uint8Array(16));
    expect(imageHeaderSize(large)).toEqual({ width: 256, height: 256 });
  });

  it("picks the largest ICO entry", () => {
    const entry = (width, height) => [width, height, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const ico = bytes([0, 0, 1, 0, 3, 0], entry(16, 16), entry(0, 0), entry(32, 32));
    expect(imageHeaderSize(ico)).toEqual({ width: 256, height: 256 });
  });

  it("reads an AVIF ispe box", () => {
    const avif = bytes(
      [0, 0, 0, 24], [0x66, 0x74, 0x79, 0x70], [0x61, 0x76, 0x69, 0x66],
      [0, 0, 0, 20], [0x69, 0x73, 0x70, 0x65], [0, 0, 0, 0],
      [0, 0, 0, 64], [0, 0, 0, 48],
    );
    expect(imageHeaderSize(avif)).toEqual({ width: 64, height: 48 });
  });

  it("returns null for an unknown format instead of guessing", () => {
    expect(imageHeaderSize(bytes([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
  });
});
