/**
 * Draft payloads: a `.voo` document skeleton plus content-addressed assets.
 *
 * Autosave runs on every edit, and re-embedding the same image bytes into each
 * draft copy is what makes an image-heavy document expensive. The draft store
 * keeps each asset once under its content hash, and the draft row keeps the
 * document plus an `assetRefs` map (asset id -> hash). Loading a draft rebuilds
 * the original envelope, so recovery sees exactly the file a normal save wrote.
 */
import { decodeVooBinary, encodeVooBinary } from "./voo_binary.js";

const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));

/** Content hash of an asset data URL, as hex SHA-256. */
export async function hashDataUrl(dataUrl) {
  const bytes = new TextEncoder().encode(dataUrl);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digest);
  let hex = "";
  for (const byte of view) hex += HEX[byte];
  return hex;
}

/**
 * A hash function that remembers the last data URL per asset id. The image
 * store keeps those strings alive anyway, and an unchanged asset compares by
 * identity instead of re-hashing megabytes on every autosave.
 */
export function createAssetHasher() {
  const cache = new Map();
  return async (id, dataUrl) => {
    const cached = cache.get(id);
    if (cached?.dataUrl === dataUrl) return cached.hash;
    const hash = await hashDataUrl(dataUrl);
    cache.set(id, { dataUrl, hash });
    return hash;
  };
}

/**
 * Splits an envelope into the document skeleton, the asset reference map and
 * the asset contents to store. Returns no refs when the envelope has no assets.
 */
export async function prepareDraftPayload(vooFile, hashAsset) {
  const assetMap = { ...(vooFile.images ?? {}), ...(vooFile.assets ?? {}) };
  const entries = Object.entries(assetMap).filter(([, value]) => value != null);
  if (entries.length === 0) {
    return { bytes: encodeVooBinary(vooFile), assetRefs: null, assets: null };
  }
  const assetRefs = {};
  const assets = {};
  for (const [id, dataUrl] of entries) {
    const hash = await hashAsset(id, dataUrl);
    assetRefs[id] = hash;
    assets[hash] = dataUrl;
  }
  const bytes = encodeVooBinary({ ...vooFile, assets: {}, images: {} });
  return { bytes, assetRefs, assets };
}

/**
 * Rebuilds { bytes, name, savedAt } from a stored row. Old rows have no
 * `assetRefs` and are returned untouched; `assetOf(hash)` resolves the stored
 * asset contents for new rows.
 */
export function hydrateDraftPayload(row, assetOf) {
  if (!row?.bytes) return null;
  if (!row.assetRefs) {
    return { bytes: row.bytes, name: row.name || "", savedAt: row.savedAt };
  }
  const assets = {};
  for (const [id, hash] of Object.entries(row.assetRefs)) {
    const dataUrl = assetOf(hash);
    if (!dataUrl) return null;
    assets[id] = dataUrl;
  }
  const envelope = decodeVooBinary(row.bytes);
  envelope.assets = assets;
  envelope.images = assets;
  return { bytes: encodeVooBinary(envelope), name: row.name || "", savedAt: row.savedAt };
}
