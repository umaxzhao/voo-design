/**
 * Shared decoded-bitmap byte accounting.
 *
 * A bitmap cache owns entries and their local LRU order; this budget owns the
 * bytes those entries retain. Several editor pages can be live at once, so
 * their caches register here instead of each enforcing a private cap. Records
 * keep one global recency order, which lets pressure evict the oldest
 * reclaimable entry from any participating cache.
 *
 * Pinned records are durable current/history assets. They stay accounted for
 * (and visible in `pinnedBytes`) but are never chosen as eviction victims.
 */

export const BITMAP_BYTE_BUDGET_MAX = 256 * 1024 * 1024; // 256MB budget

export function createBitmapByteBudget({
  maxBytes = BITMAP_BYTE_BUDGET_MAX,
} = {}) {
  const cap = Math.max(0, Number(maxBytes) || 0);
  /** record → true, in global LRU order. A record is owned by one cache. */
  const entries = new Map();
  let totalBytes = 0;
  let pinnedBytes = 0;
  let evictions = 0;

  function register(record) {
    if (entries.has(record)) {
      touch(record);
      return;
    }
    entries.set(record, true);
    totalBytes += record.bytes;
    if (record.pinned) pinnedBytes += record.bytes;
  }

  function unregister(record) {
    if (!entries.delete(record)) return;
    totalBytes = Math.max(0, totalBytes - record.bytes);
    if (record.pinned) pinnedBytes = Math.max(0, pinnedBytes - record.bytes);
  }

  function touch(record) {
    if (!entries.has(record)) return;
    entries.delete(record);
    entries.set(record, true);
  }

  function resize(record, bytes) {
    const next = Math.max(0, Number(bytes) || 0);
    if (!entries.has(record)) {
      record.bytes = next;
      return;
    }
    const delta = next - record.bytes;
    record.bytes = next;
    totalBytes = Math.max(0, totalBytes + delta);
    if (record.pinned) pinnedBytes = Math.max(0, pinnedBytes + delta);
  }

  function setPinned(record, pinned) {
    if (record.pinned === pinned) return;
    record.pinned = pinned;
    if (!entries.has(record)) return;
    pinnedBytes = Math.max(0, pinnedBytes + (pinned ? record.bytes : -record.bytes));
  }

  /** Evicts oldest reclaimable records until the shared cap is met again. */
  function evictToBudget() {
    while (totalBytes > cap) {
      let victim = null;
      for (const record of entries.keys()) {
        if (!record.pinned) {
          victim = record;
          break;
        }
      }
      // Pinned assets may intentionally exceed the cap; never force them out.
      if (!victim) return false;
      const before = totalBytes;
      victim.cache.evictBudgetRecord(victim);
      if (totalBytes >= before) {
        // A cache that did not release its record must not spin this loop.
        entries.delete(victim);
        totalBytes = Math.max(0, totalBytes - victim.bytes);
        if (victim.pinned) pinnedBytes = Math.max(0, pinnedBytes - victim.bytes);
      }
      evictions += 1;
    }
    return true;
  }

  function stats() {
    return {
      maxBytes: cap,
      totalBytes,
      pinnedBytes,
      reclaimableBytes: Math.max(0, totalBytes - pinnedBytes),
      entryCount: entries.size,
      evictions,
    };
  }

  return {
    maxBytes: cap,
    register,
    unregister,
    touch,
    resize,
    setPinned,
    evictToBudget,
    stats,
  };
}

let sharedBitmapBudget = null;

/** The editor-wide decoded bitmap budget shared by every live page cache. */
export function getSharedBitmapBudget() {
  if (!sharedBitmapBudget) sharedBitmapBudget = createBitmapByteBudget();
  return sharedBitmapBudget;
}

/** Internal read hook: decoded bytes currently retained by the editor caches. */
export function readDecodedBitmapBytes() {
  return getSharedBitmapBudget().stats().totalBytes;
}
