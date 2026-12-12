/**
 * Local crash-recovery drafts for open documents.
 *
 * Stores a compact JSON snapshot under IndexedDB (preferred) or localStorage
 * so a reload after an unexpected exit can offer restore. Never stores image
 * bytes — callers should pass structure-only document JSON.
 */

const DB_NAME = "voo-crash-recovery";
const STORE = "drafts";
const DB_VERSION = 1;
const LS_PREFIX = "voo.crashDraft.";
const MAX_DRAFT_CHARS = 2_000_000;
/** Keeps the crash-draft store bounded; the newest entries win. */
export const MAX_CRASH_DRAFTS = 20;

/** @type {Map<string, object>} */
const memoryDrafts = new Map();
/** Revisions already durably saved, so a late draft write cannot re-add them. */
const retiredRevisions = new Map();
const revisionCache = new WeakMap();

function retirementKey(documentId, pageId) {
  return `${documentId}\u0000${pageId}`;
}

function isRetired(documentId, pageId, revision) {
  if (!documentId || !pageId || !revision) return false;
  return retiredRevisions.get(retirementKey(documentId, pageId))?.has(revision) ?? false;
}

/** Stable JSON so equal documents hash equally regardless of key insertion order. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** 64-bit FNV-1a fingerprint; a revision token, not a security hash. */
function fingerprint(text) {
  let high = 0x811c9dc5;
  let low = 0x01000193;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 0x01000193);
    low = Math.imul(low ^ code, 0x85ebca6b);
  }
  return `${(high >>> 0).toString(16).padStart(8, "0")}${(low >>> 0).toString(16).padStart(8, "0")}`;
}

/** Content revision used to match a draft with the page revision saved to disk. */
export function draftRevision(document) {
  if (document && typeof document === "object") {
    const cached = revisionCache.get(document);
    if (cached) return cached;
  }
  const text = canonicalJson(document);
  const revision = `v1:${text.length}:${fingerprint(text)}`;
  if (document && typeof document === "object") revisionCache.set(document, revision);
  return revision;
}

/** @type {IDBDatabase | null} */
let dbPromise = null;

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function serialize(payload) {
  const text = JSON.stringify(payload);
  if (text.length > MAX_DRAFT_CHARS) {
    throw new Error("Crash draft exceeds size budget");
  }
  return text;
}

/**
 * @param {string} pageId
 * @param {object} document
 * @param {{ savedAt?: number, label?: string, documentId?: string, revision?: string }} [meta]
 */
export async function saveCrashDraft(pageId, document, meta = {}) {
  if (!pageId || !document) return false;
  const page = String(pageId);
  const documentId = meta.documentId ? String(meta.documentId) : null;
  const revision = meta.revision ?? draftRevision(document);
  if (isRetired(documentId, page, revision)) return false;
  const entry = {
    // A page id is only unique inside one document; legacy rows keep their
    // bare page id so existing recoverable drafts stay readable.
    id: documentId ? `${documentId}::${page}` : page,
    pageId: page,
    ...(documentId ? { documentId } : {}),
    revision,
    savedAt: meta.savedAt ?? Date.now(),
    label: meta.label ?? "",
    document,
  };
  try {
    const text = serialize(entry);
    const db = await openDb();
    if (db) {
      // Re-check after the async open: a save may have retired this exact
      // revision while the draft write was waiting.
      if (isRetired(documentId, page, revision)) return false;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      await pruneCrashDrafts({ keepId: entry.id });
      return true;
    }
    if (typeof localStorage !== "undefined") {
      if (isRetired(documentId, page, revision)) return false;
      localStorage.setItem(LS_PREFIX + entry.id, text);
      await pruneCrashDrafts({ keepId: entry.id });
      return true;
    }
  } catch {
    /* fall through to memory */
  }
  if (isRetired(documentId, page, revision)) return false;
  memoryDrafts.set(entry.id, entry);
  await pruneCrashDrafts({ keepId: entry.id });
  return true;
}

/**
 * Retires drafts that provably match pages just written to disk. Only exact
 * document/page/revision matches are removed; legacy rows, other documents
 * that reuse a page id, and newer concurrent edits are preserved.
 * @param {{ documentId: string, pages: Array<{ pageId: string, revision: string }> }} options
 */
export async function retireCrashDrafts({ documentId, pages = [] } = {}) {
  if (!documentId) return [];
  const expected = new Map();
  for (const page of pages) {
    if (!page?.pageId || !page?.revision) continue;
    expected.set(String(page.pageId), String(page.revision));
    const key = retirementKey(documentId, page.pageId);
    const revisions = retiredRevisions.get(key) ?? new Set();
    revisions.add(String(page.revision));
    retiredRevisions.set(key, revisions);
  }
  if (expected.size === 0) return [];
  const retired = [];
  for (const draft of await listCrashDrafts()) {
    if (draft.documentId !== documentId) continue;
    const revision = expected.get(draft.pageId);
    if (!revision || draft.revision !== revision) continue;
    await clearCrashDraft(draft.id);
    retired.push(draft.id);
  }
  return retired;
}

/** @param {string} documentId */
export async function loadCrashDraft(documentId) {
  if (!documentId) return null;
  const id = String(documentId);
  try {
    const db = await openDb();
    if (db) {
      const row = await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      });
      if (row?.document) return row;
    }
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(LS_PREFIX + id);
      if (!raw) return null;
      return JSON.parse(raw);
    }
  } catch {
    /* fall through */
  }
  return memoryDrafts.get(id) ?? null;
}

/** @param {string} documentId */
export async function clearCrashDraft(documentId) {
  if (!documentId) return;
  const id = String(documentId);
  try {
    const db = await openDb();
    if (db) {
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(LS_PREFIX + id);
    }
    memoryDrafts.delete(id);
  } catch {
    memoryDrafts.delete(id);
  }
}

/**
 * True when a draft exists and is newer than `baselineMs` (last known save).
 * @param {string} documentId
 * @param {number} [baselineMs]
 */
export async function hasNewerCrashDraft(documentId, baselineMs = 0) {
  const draft = await loadCrashDraft(documentId);
  if (!draft?.document) return false;
  return Number(draft.savedAt || 0) > Number(baselineMs || 0);
}

/**
 * Every recoverable draft, newest first, de-duplicated by page id (one slot
 * per page even if a store holds several stale copies).
 */
export async function listCrashDrafts() {
  const entries = [...memoryDrafts.values()];
  try {
    const db = await openDb();
    if (db) {
      const rows = await new Promise((resolve) => {
        const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      entries.push(...rows);
    }
    if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(LS_PREFIX)) continue;
        try { entries.push(JSON.parse(localStorage.getItem(key))); } catch { /* skip corrupt drafts */ }
      }
    }
  } catch { /* memory fallback */ }

  const byId = new Map();
  for (const entry of entries) {
    if (!entry?.id || !entry?.document) continue;
    const previous = byId.get(entry.id);
    if (!previous || Number(entry.savedAt || 0) >= Number(previous.savedAt || 0)) {
      byId.set(entry.id, entry);
    }
  }
  return [...byId.values()].sort(
    (a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0),
  );
}

/** Drops the oldest drafts once the store exceeds `max`; never throws. */
async function pruneCrashDrafts({ keepId = null, max = MAX_CRASH_DRAFTS } = {}) {
  try {
    const drafts = await listCrashDrafts();
    if (drafts.length <= max) return [];
    const keep = drafts.slice(0, max);
    if (keepId && !keep.some((draft) => draft.id === keepId)) {
      const current = drafts.find((draft) => draft.id === keepId);
      if (current) {
        keep.pop();
        keep.push(current);
      }
    }
    const keepIds = new Set(keep.map((draft) => draft.id));
    const removed = drafts.filter((draft) => !keepIds.has(draft.id));
    for (const draft of removed) await clearCrashDraft(draft.id);
    return removed.map((draft) => draft.id);
  } catch {
    // Pruning is best effort; a full store must not break autosave.
    return [];
  }
}

/** Find the most recent recoverable draft, including dynamically generated page IDs. */
export async function loadLatestCrashDraft() {
  return (await listCrashDrafts())[0] ?? null;
}
