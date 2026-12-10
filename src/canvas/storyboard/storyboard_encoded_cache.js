/**
 * Durable encoded-shot cache for interrupted exports. EncodedVideoChunks are
 * serialised to structured-cloneable records in IndexedDB; a resumed export
 * reads the manifest by cache key and skips completed segments.
 */

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array(0);
}

export function serializeEncodedChunks(chunks) {
  return (chunks ?? []).map(({ chunk, meta }) => {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    const config = meta?.decoderConfig ?? null;
    return {
      type: chunk.type,
      timestamp: chunk.timestamp,
      duration: chunk.duration,
      data,
      decoderConfig: config
        ? {
            codec: config.codec,
            codedWidth: config.codedWidth,
            codedHeight: config.codedHeight,
            description: config.description ? toBytes(config.description) : null,
          }
        : null,
    };
  });
}

export function deserializeEncodedChunks(
  entries,
  { EncodedVideoChunkClass = globalThis.EncodedVideoChunk } = {},
) {
  if (typeof EncodedVideoChunkClass !== 'function') {
    throw Object.assign(new Error('ENCODED_CHUNK_UNAVAILABLE'), { code: 'ENCODED_CHUNK_UNAVAILABLE' });
  }
  return (entries ?? []).map((entry) => {
    const description = entry.decoderConfig?.description;
    return {
      chunk: new EncodedVideoChunkClass({
        type: entry.type,
        timestamp: entry.timestamp,
        duration: entry.duration,
        data: entry.data,
      }),
      meta: entry.decoderConfig
        ? {
            decoderConfig: {
              codec: entry.decoderConfig.codec,
              codedWidth: entry.decoderConfig.codedWidth,
              codedHeight: entry.decoderConfig.codedHeight,
              ...(description
                ? { description: description.buffer.slice(description.byteOffset, description.byteOffset + description.byteLength) }
                : {}),
            },
          }
        : undefined,
    };
  });
}

const DB_NAME = 'voo-storyboard-encoded-cache';
const STORE = 'segments';
let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise ??= new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return dbPromise;
}

function transact(db, mode, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const request = run(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Async cache API compatible with assembleStoryboardMp4's encodedCache. */
export function createIndexedDbEncodedCache(scope = 'default') {
  const memory = new Map();
  const keyOf = (key) => `${scope}:${key}`;
  return {
    async get(key) {
      const db = await openDb();
      if (!db) return memory.get(key);
      const record = await transact(db, 'readonly', (store) => store.get(keyOf(key)));
      if (!record) return undefined;
      try { return deserializeEncodedChunks(record.chunks); } catch { return undefined; }
    },
    async set(key, chunks) {
      if (!chunks?.length) return;
      const db = await openDb();
      if (!db) { memory.set(key, chunks); return; }
      await transact(db, 'readwrite', (store) =>
        store.put({ key: keyOf(key), chunks: serializeEncodedChunks(chunks), savedAt: Date.now() }),
      );
    },
    async has(key) {
      const db = await openDb();
      if (!db) return memory.has(key);
      return Boolean(await transact(db, 'readonly', (store) => store.getKey(keyOf(key))));
    },
    async keys() {
      const db = await openDb();
      if (!db) return [...memory.keys()];
      const records = await transact(db, 'readonly', (store) => store.getAllKeys());
      return records.map((key) => String(key).slice(String(scope).length + 1));
    },
    async count() {
      const db = await openDb();
      if (!db) return memory.size;
      const keys = await transact(db, 'readonly', (store) => store.getAllKeys());
      return keys.filter((key) => String(key).startsWith(`${scope}:`)).length;
    },
    async delete(key) {
      const db = await openDb();
      if (!db) { memory.delete(key); return; }
      await transact(db, 'readwrite', (store) => store.delete(keyOf(key)));
    },
    async clear() {
      const db = await openDb();
      if (!db) { memory.clear(); return; }
      const keys = await transact(db, 'readonly', (store) => store.getAllKeys());
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        for (const key of keys) {
          if (String(key).startsWith(`${scope}:`)) store.delete(key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
  };
}
