import { beforeEach, describe, expect, it, vi } from "vitest";

// Minimal IndexedDB double that reproduces the WebKit behaviour we hit:
// Blob/File values are rejected with an UnknownError, while ArrayBuffer and
// other structured-cloneable values succeed. The real WebKit path is also
// exercised by tests/e2e/browser-compat.e2e.mjs.
const assetRecords = new Map();

function containsBlob(value) {
  if (typeof Blob !== "undefined" && value instanceof Blob) return true;
  if (Array.isArray(value)) return value.some(containsBlob);
  if (value && typeof value === "object" && !(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value)) {
    return Object.values(value).some(containsBlob);
  }
  return false;
}

class FakeRequest {
  constructor() {
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
  }
}

class FakeStore {
  constructor(transaction) {
    this.transaction = transaction;
  }

  put(value) {
    const request = new FakeRequest();
    const key = String(value?.id);
    if (containsBlob(value)) {
      // WebKit: "Error preparing Blob/File data to be stored in object store".
      request.error = new DOMException(
        "Error preparing Blob/File data to be stored in object store",
        "UnknownError",
      );
      queueMicrotask(() => request.onerror?.({ target: request }));
      queueMicrotask(() => {
        this.transaction.error = request.error;
        this.transaction.onerror?.({ target: this.transaction });
        this.transaction.onabort?.({ target: this.transaction });
      });
      return request;
    }
    assetRecords.set(key, structuredClone(value));
    request.result = key;
    queueMicrotask(() => request.onsuccess?.({ target: request }));
    queueMicrotask(() => this.transaction.oncomplete?.({ target: this.transaction }));
    return request;
  }

  get(key) {
    const request = new FakeRequest();
    request.result = assetRecords.get(String(key));
    queueMicrotask(() => request.onsuccess?.({ target: request }));
    return request;
  }

  delete(key) {
    const request = new FakeRequest();
    assetRecords.delete(String(key));
    queueMicrotask(() => request.onsuccess?.({ target: request }));
    queueMicrotask(() => this.transaction.oncomplete?.({ target: this.transaction }));
    return request;
  }
}

class FakeTransaction {
  constructor() {
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
  }

  objectStore() {
    return new FakeStore(this);
  }
}

const fakeIndexedDB = {
  open() {
    const request = new FakeRequest();
    const storeNames = { contains: (name) => name === "assets" || name === "documents" };
    const database = {
      objectStoreNames: storeNames,
      createObjectStore: () => undefined,
      transaction: () => new FakeTransaction(),
    };
    request.result = database;
    queueMicrotask(() => {
      request.onupgradeneeded?.({ target: { result: database } });
      request.onsuccess?.({ target: request });
    });
    return request;
  },
};

describe("IndexedDB asset storage on a Blob-rejecting engine", () => {
  beforeEach(() => {
    vi.resetModules();
    assetRecords.clear();
    globalThis.indexedDB = fakeIndexedDB;
  });

  it("stores image bytes as an ArrayBuffer and rebuilds the Blob on read", async () => {
    const { putImage, getImageBlob } = await import("../../src/storage/db.js");
    const source = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/png" });
    await expect(putImage("asset-1", source)).resolves.toBe(true);
    const record = assetRecords.get("asset-1");
    expect(record.blob).toBeUndefined();
    expect(record.bytes).toBeInstanceOf(ArrayBuffer);
    expect(record.type).toBe("image/png");
    const loaded = await getImageBlob("asset-1");
    expect(loaded.type).toBe("image/png");
    expect(new Uint8Array(await loaded.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("still reads legacy records that stored a Blob", async () => {
    const legacy = new Blob(["legacy-bytes"], { type: "text/plain" });
    assetRecords.set("asset-legacy", { id: "asset-legacy", blob: legacy });
    const { getImageBlob } = await import("../../src/storage/db.js");
    const loaded = await getImageBlob("asset-legacy");
    expect(await loaded.text()).toBe("legacy-bytes");
  });

  it("the double really rejects a Blob record, so the first test is meaningful", async () => {
    const transaction = new FakeTransaction();
    const request = transaction.objectStore().put({ id: "raw", blob: new Blob(["x"]) });
    await new Promise((resolve) => queueMicrotask(resolve));
    expect(request.error?.name).toBe("UnknownError");
    expect(assetRecords.has("raw")).toBe(false);
  });
});
