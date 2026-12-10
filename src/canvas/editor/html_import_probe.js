/**
 * Size preflight for external pictures in imported HTML.
 *
 * The importer is synchronous and cannot fetch, so the async entry point
 * probes external sources first and hands the results to `htmlTreeToDocument`
 * through `imageSizeResolver`.
 *
 * A HEAD response tells whether the resource exists and what it is, but not
 * its pixel size: `headOnly` keeps the neutral 16:9 placeholder while saying
 * the size is unknown rather than guessing silently.
 */
const EXTERNAL = /^https?:/i;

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
    try {
      const response = await fetchImpl(src, { method: "HEAD", signal });
      if (!response?.ok) {
        results.set(src, { error: String(response?.status ?? "network") });
        continue;
      }
      const contentType = response.headers?.get("content-type") ?? "";
      const contentLength = Number(response.headers?.get("content-length")) || null;
      if (!contentType.startsWith("image/")) {
        results.set(src, { error: "not-image" });
        continue;
      }
      results.set(src, { contentType, contentLength });
    } catch {
      results.set(src, { error: "network" });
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
    // HEAD gave no pixel size: keep the placeholder, but say why it is one.
    return { headOnly: true };
  };
}
