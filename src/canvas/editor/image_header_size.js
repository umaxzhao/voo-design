/**
 * Intrinsic pixel size of a base64 image data URL, or null. Only the file
 * header is read (PNG IHDR, GIF logical screen, JPEG SOF, WebP VP8/VP8L/VP8X),
 * so nothing is decoded. Shared by the SVG and HTML importers.
 */
export function dataUrlImageSize(href) {
  const match = /^data:image\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(String(href ?? "").trim());
  if (!match || typeof atob !== "function") return null;
  // 2KB of base64 is far more than any header needs, and stays a whole quantum.
  const binary = atob(match[2].slice(0, Math.floor(2048 / 4) * 4));
  return imageHeaderSize(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
}

/** The same header parse over raw bytes (a ranged GET of a remote picture). */
export function imageHeaderSize(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 10) return null;
  try {
    const ascii = (offset, length) => String.fromCharCode(...bytes.slice(offset, offset + length));
    const be = (offset) => (bytes[offset] << 8) | bytes[offset + 1];
    const le = (offset) => bytes[offset] | (bytes[offset + 1] << 8);
    const le24 = (offset) => bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
    const valid = (width, height) => (width > 0 && height > 0 ? { width, height } : null);
    if (ascii(0, 8) === "\x89PNG\r\n\x1a\n" && ascii(12, 4) === "IHDR") {
      const read = (offset) => ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
      return valid(read(16), read(20));
    }
    if (ascii(0, 4) === "GIF8") return valid(le(6), le(8));
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) { offset += 1; continue; }
        const marker = bytes[offset + 1];
        if (marker === 0xff) { offset += 1; continue; }
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return valid(be(offset + 7), be(offset + 5));
        }
        offset += 2 + be(offset + 2);
      }
      return null;
    }
    if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
      const chunk = ascii(12, 4);
      if (chunk === "VP8X") return valid(le24(24) + 1, le24(27) + 1);
      if (chunk === "VP8L") {
        const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
        return valid((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
      }
      if (chunk === "VP8 ") return valid(le(26) & 0x3fff, le(28) & 0x3fff);
    }
    return null;
  } catch {
    return null;
  }
}
