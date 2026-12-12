import { describe, expect, it } from "vitest";
import { decodeRadianceHdr, isRadianceHdr, loadEnvironmentSource } from "../../src/canvas/editor/environment_image.js";

const header = (resolution) =>
  new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n${resolution}\n`);

function join(...parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe("Radiance HDR environment", () => {
  it("detects and decodes flat RGBE pixels", () => {
    const pixels = new Uint8Array([128, 64, 32, 130, 10, 20, 30, 128, 1, 2, 3, 127, 255, 128, 0, 129]);
    const bytes = join(header("-Y 2 +X 2"), pixels);
    expect(isRadianceHdr(bytes)).toBe(true);
    const decoded = decodeRadianceHdr(bytes);
    expect([decoded.width, decoded.height, decoded.hdr]).toEqual([2, 2, true]);
    expect([...decoded.data]).toEqual([...pixels]);
  });

  it("decodes per-channel scanline RLE", () => {
    const scanline = new Uint8Array([
      2, 2, 0, 8,
      8, 10, 10, 10, 10, 10, 10, 10, 10,
      8, 20, 20, 20, 20, 20, 20, 20, 20,
      8, 30, 30, 30, 30, 30, 30, 30, 30,
      8, 128, 128, 128, 128, 128, 128, 128, 128,
    ]);
    const decoded = decodeRadianceHdr(join(header("-Y 1 +X 8"), scanline));
    expect([...decoded.data.subarray(0, 4)]).toEqual([10, 20, 30, 128]);
    expect([...decoded.data.subarray(28, 32)]).toEqual([10, 20, 30, 128]);
  });

  it("rejects a non-HDR header", () => {
    expect(isRadianceHdr(new Uint8Array([1, 2, 3]))).toBe(false);
  });

  it("loads an HDR blob without a bitmap decoder", async () => {
    const bytes = join(header("-Y 1 +X 1"), new Uint8Array([100, 80, 60, 129]));
    const source = await loadEnvironmentSource(new Blob([bytes]));
    expect(source).toMatchObject({ width: 1, height: 1, hdr: true });
    expect([...source.data]).toEqual([100, 80, 60, 129]);
  });
});
