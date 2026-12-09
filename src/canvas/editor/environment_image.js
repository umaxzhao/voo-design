/**
 * Radiance RGBE environment decoding. The encoded RGBE bytes go straight to
 * an RGBA8 texture; the shader expands the shared exponent, so highlights
 * above 1.0 survive without a float texture extension.
 */
export function isRadianceHdr(bytes) {
  const head = new TextDecoder("latin1").decode(
    (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).subarray(0, 16),
  );
  return head.startsWith("#?RADIANCE") || head.startsWith("#?RGBE");
}

function readLine(bytes, start) {
  let end = start;
  while (end < bytes.length && bytes[end] !== 10) end += 1;
  return {
    line: new TextDecoder("latin1").decode(bytes.subarray(start, end)).replace(/\r$/, ""),
    next: end + 1,
  };
}

/** Decode a Radiance .hdr file into { width, height, data (RGBA8 RGBE), hdr }. */
export function decodeRadianceHdr(bytes) {
  const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let offset = 0;
  let line = "";
  while (offset < source.length) {
    ({ line, next: offset } = readLine(source, offset));
    if (!line) break;
  }
  const resolution = readLine(source, offset);
  offset = resolution.next;
  const match = /-[Yy]\s+(\d+)\s+\+[Xx]\s+(\d+)/.exec(resolution.line);
  if (!match) throw new Error("Invalid Radiance HDR resolution");
  const height = Number(match[1]);
  const width = Number(match[2]);
  const data = new Uint8Array(width * height * 4);

  if (width >= 8 && width < 0x8000 && offset + 4 <= source.length && source[offset] === 2 && source[offset + 1] === 2 && (source[offset + 2] << 8 | source[offset + 3]) === width) {
    offset += 4;
    const scanline = new Uint8Array(width * 4);
    for (let y = 0; y < height; y += 1) {
      let channelOffset = 0;
      while (channelOffset < width * 4) {
        const count = source[offset++];
        if (count > 128) {
          const run = count - 128;
          const value = source[offset++];
          for (let i = 0; i < run; i += 1) scanline[channelOffset + i] = value;
          channelOffset += run;
        } else {
          for (let i = 0; i < count; i += 1) scanline[channelOffset + i] = source[offset++];
          channelOffset += count;
        }
      }
      for (let x = 0; x < width; x += 1) {
        for (let channel = 0; channel < 4; channel += 1) {
          data[(y * width + x) * 4 + channel] = scanline[channel * width + x];
        }
      }
    }
  } else {
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      const at = offset + pixel * 4;
      if (at + 4 > source.length) break;
      data.set(source.subarray(at, at + 4), pixel * 4);
    }
  }
  return { width, height, data, hdr: true };
}

/** Decode either a Radiance file or an ordinary equirectangular image blob. */
export async function loadEnvironmentSource(blob) {
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (isRadianceHdr(bytes)) return decodeRadianceHdr(bytes);
  if (typeof createImageBitmap !== "function") return null;
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: blob.type || "image/png" }),
  );
  return { bitmap, width: bitmap.width, height: bitmap.height, hdr: false };
}
