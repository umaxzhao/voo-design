/**
 * Local copies of unsaved documents ("drafts").
 *
 * A draft is a .voo payload kept in IndexedDB under the id of its recent-files
 * entry, so an unsaved document can be reopened from the Recents list. It is
 * NOT a workspace file: writing the real .voo file stays a manual Save.
 *
 * Every function swallows storage failures after a console warning and reports
 * them through its return value (null / false), so the UI is never interrupted.
 */

import { hydrateDraftPayload } from "./draft_payload.js";

const DB_NAME = "voo-unsaved-drafts";
const STORE = "drafts";
const DB_VERSION = 1;
/** Asset rows live in the same key-value store under this id prefix. */
const ASSET_PREFIX = "asset:";
const assetKey = (hash) => ASSET_PREFIX + hash;

/** @type {Promise<IDBDatabase | null> | null} */
let dbPromise = null;

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn("[VOO] Could not open the draft store:", req.error);
        dbPromise = null;
        resolve(null);
      };
    } catch (err) {
      console.warn("[VOO] Could not open the draft store:", err);
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

/** Runs one request inside a transaction and resolves with its result. */
function run(db, mode, makeRequest) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = makeRequest(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Runs several requests in one transaction and resolves with all results. */
function runRequests(db, mode, makeRequests) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const requests = makeRequests(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(requests.map((request) => request.result));
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function announce(id, name) {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("voo:draft-updated", {
      detail: { id: String(id), name },
    }));
  }
}

/** Stores the encoded .voo bytes of a draft. Returns true when written. */
export async function saveDraftBytes(id, bytes, name) {
  if (!id || !bytes) return false;
  try {
    const db = await openDb();
    if (!db) return false;
    await run(db, "readwrite", (store) =>
      store.put({ id: String(id), bytes, name: name || "", savedAt: Date.now() }),
    );
    announce(id, name);
    return true;
  } catch (err) {
    console.warn("[VOO] Failed to save draft copy:", err);
    return false;
  }
}

/**
 * Stores a draft split into a document skeleton and content-addressed assets.
 * Assets already present in the store are not written again.
 */
export async function saveDraftPayload(id, payload, name) {
  if (!id || !payload?.bytes) return false;
  try {
    const db = await openDb();
    if (!db) return false;
    let assets = payload.assets ?? {};
    if (Object.keys(assets).length > 0) {
      const keys = new Set(await run(db, "readonly", (store) => store.getAllKeys()));
      assets = Object.fromEntries(
        Object.entries(assets).filter(([hash]) => !keys.has(assetKey(hash))),
      );
    }
    await run(db, "readwrite", (store) => {
      for (const [hash, dataUrl] of Object.entries(assets)) {
        store.put({ id: assetKey(hash), dataUrl });
      }
      return store.put({
        id: String(id),
        bytes: payload.bytes,
        name: name || "",
        savedAt: Date.now(),
        ...(payload.assetRefs ? { assetRefs: payload.assetRefs } : {}),
      });
    });
    announce(id, name);
    return true;
  } catch (err) {
    console.warn("[VOO] Failed to save draft copy:", err);
    return false;
  }
}

/** Rebuilds a row's full .voo bytes, resolving content-addressed assets. */
async function hydrateRow(db, row) {
  if (!row?.bytes) return null;
  if (!row.assetRefs) {
    return { bytes: row.bytes, name: row.name || "", savedAt: row.savedAt };
  }
  const hashes = [...new Set(Object.values(row.assetRefs))];
  const assetRows = await runRequests(db, "readonly", (store) =>
    hashes.map((hash) => store.get(assetKey(hash))),
  );
  const byHash = new Map(
    assetRows
      .filter(Boolean)
      .map((asset) => [asset.id.slice(ASSET_PREFIX.length), asset.dataUrl]),
  );
  return hydrateDraftPayload(row, (hash) => byHash.get(hash));
}

/** Returns { bytes, name } for a draft, or null when it is missing or unreadable. */
export async function loadDraftBytes(id) {
  if (!id) return null;
  try {
    const db = await openDb();
    if (!db) return null;
    const row = await run(db, "readonly", (store) => store.get(String(id)));
    return await hydrateRow(db, row);
  } catch (err) {
    console.warn("[VOO] Failed to load draft copy:", err);
    return null;
  }
}

/** Fallback lookup by document name (matches with or without .voo suffix). */
export async function loadDraftByName(name) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  const target = clean.replace(/\.voo$/i, "").toLowerCase();
  try {
    const db = await openDb();
    if (!db) return null;
    const rows = await run(db, "readonly", (store) => store.getAll());
    if (!Array.isArray(rows) || rows.length === 0) return null;
    let best = null;
    for (const row of rows) {
      if (!row?.bytes || !row?.name) continue;
      const rowNorm = String(row.name).trim().replace(/\.voo$/i, "").toLowerCase();
      if (row.name !== clean && rowNorm !== target) continue;
      if (!best || (row.savedAt ?? 0) > (best.savedAt ?? 0)) {
        best = row;
      }
    }
    if (!best) return null;
    const hydrated = await hydrateRow(db, best);
    return hydrated ? { ...hydrated, name: hydrated.name || clean } : null;
  } catch (err) {
    console.warn("[VOO] Failed to load draft copy by name:", err);
    return null;
  }
}

/** Drops asset rows no remaining draft references. */
async function pruneOrphanedAssets(db) {
  const rows = await run(db, "readonly", (store) => store.getAll());
  const referenced = new Set();
  for (const row of rows) {
    for (const hash of Object.values(row?.assetRefs ?? {})) referenced.add(hash);
  }
  const orphans = rows
    .filter(
      (row) =>
        typeof row?.id === "string" &&
        row.id.startsWith(ASSET_PREFIX) &&
        !referenced.has(row.id.slice(ASSET_PREFIX.length)),
    )
    .map((row) => row.id);
  if (orphans.length === 0) return;
  await run(db, "readwrite", (store) => {
    let request = null;
    for (const key of orphans) request = store.delete(key);
    return request;
  });
}

/** Removes a draft copy and any assets no other draft references. */
export async function deleteDraft(id) {
  if (!id) return false;
  try {
    const db = await openDb();
    if (!db) return false;
    await run(db, "readwrite", (store) => store.delete(String(id)));
    await pruneOrphanedAssets(db);
    return true;
  } catch (err) {
    console.warn("[VOO] Failed to delete draft copy:", err);
    return false;
  }
}
