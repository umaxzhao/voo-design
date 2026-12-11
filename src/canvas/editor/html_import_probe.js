/**
 * Size preflight for external pictures in imported HTML.
 *
 * The importer is synchronous and cannot fetch, so the async entry point
 * probes external sources first and hands the results to `htmlTreeToDocument`
 * through `imageSizeResolver`.
 *
 * A HEAD response tells whether the resource exists and what it is, but not
 * its pixel size. A small ranged GET then reads the file header for the real
 * dimensions; when that fails, `headOnly` keeps the neutral 16:9 placeholder
 * while saying the size is unknown rather than guessing silently.
 */
import { imageHeaderSize } from "./image_header_size.js";

const EXTERNAL = /^https?:/i;

/** Enough bytes for any image header (PNG, GIF, JPEG SOF, WebP). */
const HEADER_BYTES = 2048;
/** AVIF keeps its ispe box in a meta box that can sit further in the file. */
const AVIF_HEADER_BYTES = 65536;

/** A source's header never changes; one probe per session is enough. */
const cache = new Map();

/** Drops cached probes (tests, or after a source is known to have changed). */
export function clearExternalImageProbeCache() {
  cache.clear();
}

/**
 * Up to HEADER_BYTES of the response. A server that ignores Range answers 200
 * with the whole file, so read only what the header needs and cancel the rest
 * instead of downloading the picture twice.
 */
/** True when the bytes read so far are an AVIF file. */
function isAvif(chunks) {
  const head = new Uint8Array(12);
  let filled = 0;
  for (const chunk of chunks) {
    const part = chunk.slice(0, 12 - filled);
    head.set(part, filled);
    filled += part.length;
    if (filled >= 12) break;
  }
  const ascii = (offset, length) => String.fromCharCode(...head.slice(offset, offset + length));
  return filled >= 12 && ascii(4, 4) === "ftyp" && ["avif", "avis"].includes(ascii(8, 4));
}

async function readHeaderBytes(response) {
  const reader = response.body?.getReader?.();
  if (!reader) {
    return new Uint8Array(await response.arrayBuffer()).slice(0, HEADER_BYTES);
  }
  const chunks = [];
  let length = 0;
  try {
    while (length < AVIF_HEADER_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      // AVIF may need more than the default header window; everything else
      // stops at the first complete header anyway.
      const limit = length >= HEADER_BYTES && !isAvif(chunks) ? length : AVIF_HEADER_BYTES;
      const chunk = value.slice(0, Math.max(0, limit - length));
      chunks.push(chunk);
      length += chunk.length;
      // Stop as soon as the header is complete instead of draining the tail.
      const current = new Uint8Array(length);
      let position = 0;
      for (const part of chunks) {
        current.set(part, position);
        position += part.length;
      }
      if (imageHeaderSize(current)) break;
      if (length >= HEADER_BYTES && !isAvif(chunks)) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** Every external <img src> in the markup, deduplicated. */
export function externalImageSources(html) {
  const sources = new Set();
  for (const match of String(html ?? "").matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    if (EXTERNAL.test(match[1])) sources.add(match[1]);
  }
  return [...sources];
}

/**
 * HEADs each external picture. Returns src -> { contentType, contentLength }
 * or src -> { error } with the HTTP status or "network".
 */
export async function probeExternalImageSizes(html, { fetchImpl = fetch, signal } = {}) {
  const results = new Map();
  for (const src of externalImageSources(html)) {
    if (cache.has(src)) {
      results.set(src, cache.get(src));
      continue;
    }
    try {
      const response = await fetchImpl(src, { method: "HEAD", signal });
      if (!response?.ok) {
        const failed = { error: String(response?.status ?? "network") };
        results.set(src, failed);
        cache.set(src, failed);
        continue;
      }
      const contentType = response.headers?.get("content-type") ?? "";
      const contentLength = Number(response.headers?.get("content-length")) || null;
      if (!contentType.startsWith("image/")) {
        const notImage = { error: "not-image" };
        results.set(src, notImage);
        cache.set(src, notImage);
        continue;
      }
      // HEAD has no pixel size; a small ranged GET carries the file header.
      let size = null;
      try {
        // Own controller: the body is aborted once the header is in, even if
        // the server ignores the reader's cancel.
        const local = new AbortController();
        const requestSignal = signal
          ? (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function"
              ? AbortSignal.any([signal, local.signal])
              : signal)
          : local.signal;
        try {
          const ranged = await fetchImpl(src, {
            signal: requestSignal,
            headers: { Range: `bytes=0-${HEADER_BYTES - 1}` },
          });
          if (ranged?.ok) size = imageHeaderSize(await readHeaderBytes(ranged));
        } finally {
          local.abort();
        }
      } catch {
        size = null;
      }
      const probe = { contentType, contentLength, ...(size ?? {}) };
      results.set(src, probe);
      cache.set(src, probe);
    } catch {
      const failed = { error: "network" };
      results.set(src, failed);
      cache.set(src, failed);
    }
  }
  return results;
}

/** Turns probe results into the resolver `htmlTreeToDocument` accepts. */
export function externalImageSizeResolver(probes) {
  return (src) => {
    const probe = probes?.get?.(src);
    if (!probe) return null;
    if (probe.error) return { error: probe.error };
    if (probe.width > 0 && probe.height > 0) {
      return { width: probe.width, height: probe.height };
    }
    // HEAD gave no pixel size: keep the placeholder, but say why it is one.
    return { headOnly: true };
  };
}
