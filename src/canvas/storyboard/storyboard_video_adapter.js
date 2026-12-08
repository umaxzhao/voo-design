/**
 * Bridges a generated video layer on the canvas back to its storyboard shot.
 * The shot owns the review state; this module only identifies and resolves the
 * new video node, so a stale or unrelated clip can never be attached by id.
 */

/** Video node ids present in a document. */
export function videoNodeIds(doc) {
  return new Set(
    (doc?.nodes ?? [])
      .filter((node) => node.kind === "video" && node.visible !== false)
      .map((node) => node.id),
  );
}

/** The newest video node that did not exist when generation started. */
export function findNewVideoNode(doc, knownIds = new Set()) {
  const nodes = (doc?.nodes ?? []).filter(
    (node) => node.kind === "video" && node.visible !== false && !knownIds.has(node.id),
  );
  return nodes.at(-1) ?? null;
}

/** Hex SHA-256 for deduplicating and recording generated media. */
export async function sha256Hex(blob) {
  if (!blob || typeof globalThis.crypto?.subtle?.digest !== "function") return null;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Resolve a video node into a URL plus playable metadata. */
export async function videoAssetFromNode(
  node,
  { loadBlob = null, loadMetadata = null } = {},
) {
  if (!node) return null;
  let url = typeof node.src === "string" && node.src ? node.src : null;
  let ownedUrl = false;
  let blob = null;
  if (!url && node.assetId && loadBlob) {
    blob = await loadBlob(node.assetId).catch(() => null);
    if (blob) {
      url = URL.createObjectURL(blob);
      ownedUrl = true;
    }
  }
  if (!url) return null;
  const metadata = (await loadMetadata?.(url).catch(() => null)) ?? {};
  let assetHash = null;
  try {
    blob ??= await (await fetch(url)).blob();
    assetHash = await sha256Hex(blob);
  } catch {
    // Hashing is best-effort; the URL remains a valid identity.
  }
  return {
    url,
    ownedUrl,
    name: node.name ?? "Generated clip",
    assetId: node.assetId ?? null,
    nodeId: node.id,
    model: node.model ?? node.providerId ?? node.data?.model ?? "unknown",
    generatedAt: Date.now(),
    assetHash,
    ...metadata,
  };
}

/**
 * Poll the live document until the next video node appears, then resolve it.
 * Returns a cancel function; a timeout reports through onFailed.
 */
export function watchForShotVideo({
  getDocument,
  knownIds,
  resolveAsset,
  onReady,
  onFailed,
  timeoutMs = 120_000,
  pollMs = 500,
  now = () => Date.now(),
}) {
  const started = now();
  let cancelled = false;
  let timer = null;
  const check = async () => {
    if (cancelled) return;
    const node = findNewVideoNode(getDocument?.(), knownIds);
    if (node) {
      cancelled = true;
      try {
        const asset = await resolveAsset?.(node);
        if (asset) onReady?.(asset);
        else onFailed?.(new Error("VIDEO_ASSET_UNRESOLVED"));
      } catch (error) {
        onFailed?.(error);
      }
      return;
    }
    if (now() - started >= timeoutMs) {
      cancelled = true;
      onFailed?.(new Error("VIDEO_GENERATION_TIMEOUT"));
      return;
    }
    timer = setTimeout(check, pollMs);
  };
  timer = setTimeout(check, pollMs);
  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
  };
}
