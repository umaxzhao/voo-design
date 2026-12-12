import { downscaleForDisplay } from "./display-bitmap.js";
export { DISPLAY_MAX_SIDE, downscaleForDisplay } from "./display-bitmap.js";
import { createMipCache, getMip } from "./image_mipmaps.js";
import {
  createBitmapByteBudget,
  getSharedBitmapBudget,
} from "./bitmap_byte_budget.js";
export {
  BITMAP_BYTE_BUDGET_MAX,
  createBitmapByteBudget,
  getSharedBitmapBudget,
  readDecodedBitmapBytes,
} from "./bitmap_byte_budget.js";
/**
 * Decoded bitmaps for the editor's image nodes.
 *
 * Image nodes persist only an `imageId`; the bytes live in IndexedDB and the
 * object URL that fed the decoder dies with the panel. The cache therefore
 * owns the whole lifecycle — fetch the blob, decode it once, hand the same
 * bitmap to every frame, and revoke the URLs on dispose.
 */

import { getImageBlobMap } from "../store/db.js";
import { emitPersistenceAlert } from "./editor_persist_events.js";
import {
  createAssetPlaceholder,
  isAssetPlaceholder,
  registerUnavailableCache,
} from "./asset_unavailable.js";

import { assertImageDimensions, checkImageDimensions } from "../../shared/image_size_guard.js";

export { isAssetFailed, retryAssetLoad } from "./asset_unavailable.js";

export const BITMAP_CACHE_MAX = 128;

export function estimateImageBytes(image) {
  if (!image) return 0;
  const w = image.naturalWidth || image.width || 0;
  const h = image.naturalHeight || image.height || 0;
  return w * h * 4;
}

/** Contract alias used by PROJECT.md / performance tests. */
export const calculateBitmapBytes = estimateImageBytes;

export function createBitmapCache({
  onLoad,
  onEvict,
  host = null,
  resolveImage = null,
  maxEntries = BITMAP_CACHE_MAX,
  maxBytes = null,
  budget = null,
} = {}) {
  // Live editor pages share one byte budget by default. An explicit maxBytes
  // keeps the legacy isolated cap for a standalone cache or a test.
  const byteBudget =
    budget ??
    (maxBytes == null
      ? getSharedBitmapBudget()
      : createBitmapByteBudget({ maxBytes }));
  /** id or src → HTMLImageElement, once decoded. */
  const bitmaps = new Map();
  /** key → record registered with the (possibly shared) byte budget. */
  const budgetRecords = new Map();
  const mipCache = createMipCache();
  /** Keys currently being decoded, so a redraw does not queue a second load. */
  const pending = new Set();
  /** Failed asset key -> node: the placeholder stands in until a reload. */
  const failed = new Map();
  const urlByKey = new Map();
  let disposed = false;
  let pinnedKeys = new Set();
  let totalBytes = 0;

  function revokeKeyUrl(key) {
    const url = urlByKey.get(key);
    if (url) {
      URL.revokeObjectURL(url);
      urlByKey.delete(key);
    }
  }

  const instanceRecord = {
    hasFailed: (key) => failed.has(key),
    retry: (key) => retryAsset(key),
  };
  const unregisterUnavailable = registerUnavailableCache(instanceRecord);

  const keyOf = (node) => node.imageId ?? node.src ?? null;

  const budgetHandle = {
    evictBudgetRecord: (record) => evictBudgetRecord(record),
  };

  function touch(key, image) {
    const prev = bitmaps.get(key);
    // Pinned entries can never be evicted, so their LRU position is irrelevant.
    // Re-ordering them (and re-estimating their bytes) on every frame was pure
    // overhead for the layers of the open page.
    if (prev === image && pinnedKeys.has(key)) return;
    const bytes = estimateImageBytes(image);
    let record = budgetRecords.get(key);
    if (prev) {
      if (prev !== image) mipCache.invalidate(prev);
      totalBytes = Math.max(0, totalBytes - estimateImageBytes(prev));
    }
    bitmaps.delete(key);
    bitmaps.set(key, image);
    totalBytes += bytes;
    if (record) {
      record.image = image;
      byteBudget.resize(record, bytes);
      byteBudget.touch(record);
    } else {
      record = {
        cache: budgetHandle,
        key,
        image,
        bytes,
        pinned: pinnedKeys.has(key),
      };
      budgetRecords.set(key, record);
      byteBudget.register(record);
    }
  }

  function evictBudgetRecord(record) {
    const key = record.key;
    if (budgetRecords.get(key) !== record) {
      byteBudget.unregister(record);
      return;
    }
    budgetRecords.delete(key);
    bitmaps.delete(key);
    totalBytes = Math.max(0, totalBytes - record.bytes);
    byteBudget.unregister(record);
    revokeKeyUrl(key);
    mipCache.invalidate(record.image);
    onEvict?.(record.image);
  }

  function evict() {
    // Per-cache entry caps stay local, exactly as before.
    while (bitmaps.size > maxEntries) {
      let key = null;
      for (const candidate of bitmaps.keys()) {
        if (!pinnedKeys.has(candidate)) {
          key = candidate;
          break;
        }
      }
      if (!key) break;
      evictBudgetRecord(budgetRecords.get(key));
    }
    // The shared byte budget may be over even when this cache is not; its
    // global LRU order picks the oldest reclaimable entry from any cache.
    byteBudget.evictToBudget();
  }

  async function decode(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      if (!url.startsWith("data:") && !url.startsWith("blob:")) {
        image.crossOrigin = "anonymous";
      }
      image.onload = () => resolve(image);
      image.onerror = (e) =>
        reject(new Error("Image decode failed: " + e.message));
      image.src = url;
      if (image.complete && image.naturalWidth > 0) {
        resolve(image);
      }
    });
  }

  async function load(key, node) {
    pending.add(key);
    try {
      let url = node.src;
      if (!url && node.imageId) {
        const blobs = await getImageBlobMap([node.imageId]);
        const blob = blobs.get(node.imageId);
        if (blob) {
          url = URL.createObjectURL(blob);
          const prev = urlByKey.get(key);
          if (prev && prev !== url) {
            URL.revokeObjectURL(prev);
          }
          urlByKey.set(key, url);
        }
      }
      if (!url && node.imageId) {
        const resolver =
          typeof resolveImage === "function"
            ? resolveImage
            : typeof host?.resolveImage === "function"
              ? (id) => host.resolveImage(id)
              : null;
        if (resolver) {
          url = resolver(node.imageId) ?? null;
        }
      }
      if (!url) {
        markAssetFailed(key, node);
        return;
      }
      const image = downscaleForDisplay(guardDecodedImage(await decode(url)));
      if (disposed) {
        revokeKeyUrl(key);
        return;
      }
      touch(key, image);
      if (failed.has(key)) {
        failed.delete(key);
        emitPersistenceAlert({ type: "asset-restored", assetKey: key });
      }
      evict();
      onLoad?.();
    } catch {
      revokeKeyUrl(key);
      // A single unreadable image must not take the document down: the node
      // falls back to a centred placeholder and the layer offers a reload.
      markAssetFailed(key, node);
    } finally {
      pending.delete(key);
    }
  }

  /**
   * Records a failed load, stands a placeholder in for picture nodes (a matte
   * stand-in without a document box stays invisible — compositing a glyph as
   * alpha would corrupt every mask that shares the asset), and alerts the UI
   * exactly once per failure, not once per redraw.
   */
  function markAssetFailed(key, node) {
    if (disposed) return;
    const wasFailed = failed.has(key);
    failed.set(key, node);
    if (!bitmaps.has(key) && Number(node?.width) > 0 && Number(node?.height) > 0) {
      touch(key, createAssetPlaceholder(node));
    }
    onLoad?.();
    if (!wasFailed) {
      emitPersistenceAlert({ type: "asset-unavailable", assetKey: key });
    }
  }

  /** Drops the placeholder and re-runs the load; resolves true when restored. */
  function retryAsset(key) {
    if (disposed || !failed.has(key)) return Promise.resolve(false);
    const node = failed.get(key);
    const current = bitmaps.get(key);
    if (current) {
      const record = budgetRecords.get(key);
      bitmaps.delete(key);
      budgetRecords.delete(key);
      mipCache.invalidate(current);
      totalBytes = Math.max(0, totalBytes - estimateImageBytes(current));
      if (record) byteBudget.unregister(record);
      // Only a real bitmap owns a GPU texture; the placeholder does not.
      if (!isAssetPlaceholder(current)) onEvict?.(current);
    }
    revokeKeyUrl(key);
    return load(key, node).then(() => !failed.has(key));
  }

  return {
    /** The bitmap for a node, kicking off a load the first time it is asked for. */
    getDisplayBitmap(image, scale) {
      return getMip(mipCache, image, scale) ?? image;
    },

    get(node) {
      const key = keyOf(node);
      if (!key) return undefined;
      const cached = bitmaps.get(key);
      if (cached) {
        touch(key, cached);
        return cached;
      }
      if (!pending.has(key)) void load(key, node);
      return undefined;
    },

    /**
     * The decoded alpha matte for an image node, loaded the same lazy way.
     * Mattes share the IndexedDB image store, so a plain `{imageId}` stand-in
     * node drives the existing load path.
     */
    getMask(node) {
      if (!node.maskId) return undefined;
      return this.get({ imageId: node.maskId });
    },

    /** Registers an already-decoded bitmap, e.g. one just inserted by the user. */
    put(node, image) {
      const key = keyOf(node);
      if (key) {
        touch(key, image);
        evict();
      }
    },

    /** Primes the cache with a matte the engine just produced. */
    putMask(maskId, image) {
      touch(maskId, image);
      evict();
    },

    /** Drops an image that was persisted for an aborted edit. */
    delete(key) {
      const image = bitmaps.get(key);
      const record = budgetRecords.get(key);
      bitmaps.delete(key);
      budgetRecords.delete(key);
      pinnedKeys.delete(key);
      revokeKeyUrl(key);
      if (record) byteBudget.unregister(record);
      if (image) {
        totalBytes = Math.max(0, totalBytes - estimateImageBytes(image));
        mipCache.invalidate(image);
        onEvict?.(image);
      }
    },

    /** Protect current-document and history-referenced images from LRU eviction. */
    setPinnedKeys(keys) {
      pinnedKeys = new Set(keys);
      for (const record of budgetRecords.values()) {
        byteBudget.setPinned(record, pinnedKeys.has(record.key));
      }
      evict();
    },

    /** Diagnostics for tests and memory tooling. */
    stats() {
      const budgetStats = byteBudget.stats();
      let pinnedBytes = 0;
      for (const record of budgetRecords.values()) {
        if (record.pinned) pinnedBytes += record.bytes;
      }
      return {
        size: bitmaps.size,
        totalBytes,
        maxEntries,
        maxBytes: byteBudget.maxBytes,
        pinnedCount: pinnedKeys.size,
        pinnedBytes,
        reclaimableBytes: Math.max(0, totalBytes - pinnedBytes),
        budgetTotalBytes: budgetStats.totalBytes,
        budgetMaxBytes: budgetStats.maxBytes,
        budgetEvictions: budgetStats.evictions,
      };
    },

    /** Resolves once every image node in the document has been tried. */
    async preload(nodes) {
      await Promise.all(
        nodes.flatMap((node) => {
          const jobs = [];
          if (keyOf(node) && !bitmaps.has(keyOf(node))) {
            jobs.push(load(keyOf(node), node));
          }
          if (node.maskId && !bitmaps.has(node.maskId)) {
            jobs.push(load(node.maskId, { imageId: node.maskId }));
          }
          return jobs;
        }),
      );
    },

    dispose() {
      disposed = true;
      mipCache.clear();
      failed.clear();
      unregisterUnavailable();
      for (const url of urlByKey.values()) {
        URL.revokeObjectURL(url);
      }
      urlByKey.clear();
      for (const record of budgetRecords.values()) byteBudget.unregister(record);
      budgetRecords.clear();
      for (const image of bitmaps.values()) onEvict?.(image);
      bitmaps.clear();
      // Diagnostics must not report bytes retained by the disposed cache.
      totalBytes = 0;
      pending.clear();
    },
  };
}

function guardDecodedImage(image) {
  const width = image?.naturalWidth ?? image?.width ?? 0;
  const height = image?.naturalHeight ?? image?.height ?? 0;
  const check = checkImageDimensions(width, height);
  if (!check.ok) {
    try {
      if (typeof image.close === "function") image.close();
    } catch {
      /* ImageBitmap.close is best-effort */
    }
    assertImageDimensions(width, height);
  }
  return image;
}

/** Decodes a File/Blob into a bitmap plus the object URL that has to be revoked. */
export async function decodeBlob(blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          resolve(guardDecodedImage(image));
        } catch (err) {
          reject(err);
        }
      };
      image.onerror = (e) =>
        reject(new Error("Blob decode failed: " + e.message));
      image.src = url;
      if (image.complete && image.naturalWidth > 0) {
        try {
          resolve(guardDecodedImage(image));
        } catch (err) {
          reject(err);
        }
      }
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decodes a File/Blob into an ImageBitmap, skipping the `<img>` element and
 * its Blob URL round-trip (plan 1.8). Falls back to decodeBlob where
 * createImageBitmap is unavailable or rejects.
 */
export async function decodeBlobToBitmap(blob) {
  if (typeof createImageBitmap !== "function") return decodeBlob(blob);
  try {
    return guardDecodedImage(await createImageBitmap(blob));
  } catch (err) {
    if (err?.code === "image-too-large" || err?.code === "image-invalid-size") {
      throw err;
    }
    return decodeBlob(blob);
  }
}

/** Decodes a File/Blob, data URL, blob URL, or image URL string safely without fetch. */
export async function decodeImageSource(source) {
  if (!source) throw new Error("No image source provided to decode");
  if (source instanceof Blob || source instanceof File) {
    return decodeBlob(source);
  }
  if (typeof source === "string") {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (!source.startsWith("data:") && !source.startsWith("blob:")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        try {
          resolve(guardDecodedImage(img));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = (e) =>
        reject(new Error("Source decode failed: " + e.message));
      img.src = source;
      if (img.complete && img.naturalWidth > 0) {
        try {
          resolve(guardDecodedImage(img));
        } catch (err) {
          reject(err);
        }
      }
    });
  }
  throw new Error("Invalid image source type");
}

/**
 * A node's own colour at a document point, over the sample-size window.
 * `fill` shapes answer directly; a bitmap node reads its pixels (scaled from
 * the node box to the bitmap). Null for transparent/absent so the source
 * average skips that layer. This is what makes the eyedropper Source picker
 * (current / below / all) sample genuinely different layer sets, instead of
 * always reading the composited canvas.
 */
export function nodeColorAt(node, docPoint, radius, cache) {
  if (typeof node.fill === "string" && node.fill !== "transparent") {
    const match = /^#([0-9a-f]{6})$/i.exec(node.fill);
    if (match) {
      const value = parseInt(match[1], 16);
      return {
        r: (value >> 16) & 255,
        g: (value >> 8) & 255,
        b: value & 255,
      };
    }
  }
  const bitmap = node.imageId ? cache.get(node) : null;
  if (!bitmap) return null;
  const bw = bitmap.naturalWidth ?? bitmap.width;
  const bh = bitmap.naturalHeight ?? bitmap.height;
  if (!(bw > 0) || !(bh > 0) || !(node.width > 0) || !(node.height > 0))
    return null;
  const nx = ((docPoint.x - node.x) / node.width) * bw;
  const ny = ((docPoint.y - node.y) / node.height) * bh;
  const sx = Math.max(0, Math.floor(nx - radius));
  const sy = Math.max(0, Math.floor(ny - radius));
  const w = Math.max(1, Math.min(radius * 2 + 1, bw - sx));
  const h = Math.max(1, Math.min(radius * 2 + 1, bh - sy));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const cx = canvas.getContext("2d");
  if (!cx) return null;
  cx.drawImage(bitmap, sx, sy, w, h, 0, 0, w, h);
  const { data } = cx.getImageData(0, 0, w, h);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    sumR += data[i];
    sumG += data[i + 1];
    sumB += data[i + 2];
    count += 1;
  }
  if (count === 0) return null;
  return { r: sumR / count, g: sumG / count, b: sumB / count };
}
