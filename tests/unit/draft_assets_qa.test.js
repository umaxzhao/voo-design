/**
 * Draft asset externalisation: autosaved drafts keep image bytes once under
 * their content hash, load back into the original .voo document, and old rows
 * without references stay decodable.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAssetHasher,
  hydrateDraftPayload,
  prepareDraftPayload,
} from "../../src/canvas/store/draft_payload.js";
import { decodeVooBinary, encodeVooBinary } from "../../src/canvas/store/voo_binary.js";
import { NEUTRAL_ADJUSTMENTS } from "../../src/canvas/editor/scene_doc_factory.js";

class FakeRequest {
  constructor() {
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
  }
}

class FakeTransaction {
  constructor() {
    this.stores = new Map();
    this.pending = 0;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
  }
  objectStore(name) {
    return this.stores.get(name);
  }
  enqueue(work) {
    this.pending += 1;
    const request = new FakeRequest();
    queueMicrotask(() => {
      try {
        work(request);
      } catch (error) {
        request.error = error;
      }
      this.pending -= 1;
      if (request.error) {
        this.onerror?.();
        return;
      }
      request.onsuccess?.({ target: request });
      if (this.pending === 0) queueMicrotask(() => this.oncomplete?.());
    });
    return request;
  }
}

class FakeObjectStore {
  constructor(data, transaction) {
    this.data = data;
    this.transaction = transaction;
  }
  put(value) {
    return this.transaction.enqueue((request) => {
      this.data.set(value.id, value);
      request.result = value.id;
    });
  }
  get(key) {
    return this.transaction.enqueue((request) => {
      request.result = this.data.get(key);
    });
  }
  getAll() {
    return this.transaction.enqueue((request) => {
      request.result = [...this.data.values()];
    });
  }
  getAllKeys() {
    return this.transaction.enqueue((request) => {
      request.result = [...this.data.keys()];
    });
  }
  delete(key) {
    return this.transaction.enqueue((request) => {
      this.data.delete(key);
    });
  }
}

class FakeDatabase {
  constructor() {
    this.stores = new Map();
    this.objectStoreNames = { contains: (name) => this.stores.has(name) };
  }
  createObjectStore(name) {
    if (!this.stores.has(name)) this.stores.set(name, new Map());
    return { name };
  }
  transaction(names) {
    const transaction = new FakeTransaction();
    for (const name of Array.isArray(names) ? names : [names]) {
      transaction.stores.set(name, new FakeObjectStore(this.stores.get(name), transaction));
    }
    return transaction;
  }
}

class FakeIndexedDB {
  constructor() {
    this.databases = new Map();
  }
  open(name) {
    const request = new FakeRequest();
    queueMicrotask(() => {
      const fresh = !this.databases.has(name);
      if (fresh) this.databases.set(name, new FakeDatabase());
      request.result = this.databases.get(name);
      if (fresh) request.onupgradeneeded?.({ target: request });
      request.onsuccess?.({ target: request });
    });
    return request;
  }
}

const draftRowsOf = (fake) =>
  fake.databases.get("voo-unsaved-drafts")?.stores.get("drafts") ?? new Map();

const assetKeysOf = (fake) =>
  [...draftRowsOf(fake).keys()].filter((key) => key.startsWith("asset:"));

const document = () => ({
  version: 1,
  width: 10,
  height: 10,
  backgroundColor: "transparent",
  nodes: [
    {
      id: "n1",
      kind: "rect",
      x: 1,
      y: 2,
      width: 3,
      height: 4,
      clipTo: null,
      adjustments: NEUTRAL_ADJUSTMENTS,
      fill: "#111111",
    },
  ],
});
const ASSETS = {
  a: "data:image/png;base64,iVBORw0KGgo=",
  b: "data:image/png;base64,iVBORw0KGgoAAA==",
};
const vooFile = () => ({
  format: "voo-editor",
  version: 2,
  kind: "design",
  document: document(),
  assets: { ...ASSETS },
  images: { ...ASSETS },
});

let fake;

beforeEach(() => {
  fake = new FakeIndexedDB();
  vi.stubGlobal("indexedDB", fake);
  vi.resetModules();
});

describe("draft asset references", () => {
  it("splits assets out and rebuilds the original document on load", async () => {
    const draftStore = await import("../../src/canvas/store/draft_store.js");
    const source = vooFile();
    const payload = await prepareDraftPayload(source, createAssetHasher());

    expect(payload.assetRefs).toEqual({
      a: expect.any(String),
      b: expect.any(String),
    });
    expect(Object.keys(payload.assets)).toHaveLength(2);
    expect(await draftStore.saveDraftPayload("d1", payload, "A.voo")).toBe(true);

    const loaded = await draftStore.loadDraftBytes("d1");
    expect(loaded.name).toBe("A.voo");
    const decoded = decodeVooBinary(loaded.bytes);
    expect(decoded.document).toEqual(source.document);
    expect(decoded.assets).toEqual(ASSETS);
    expect(assetKeysOf(fake)).toHaveLength(2);
  });

  it("stores a shared asset once across drafts", async () => {
    const draftStore = await import("../../src/canvas/store/draft_store.js");
    const first = await prepareDraftPayload(vooFile(), createAssetHasher());
    const second = await prepareDraftPayload(
      { ...vooFile(), document: { ...document(), nodes: [...document().nodes, { id: "n2", kind: "rect", adjustments: NEUTRAL_ADJUSTMENTS }] } },
      createAssetHasher(),
    );

    await draftStore.saveDraftPayload("d1", first, "A.voo");
    await draftStore.saveDraftPayload("d2", second, "B.voo");

    expect(assetKeysOf(fake)).toHaveLength(2);
    expect([...draftRowsOf(fake).keys()].filter((key) => !key.startsWith("asset:"))).toHaveLength(2);
  });

  it("prunes assets only when their last draft is deleted", async () => {
    const draftStore = await import("../../src/canvas/store/draft_store.js");
    const shared = await prepareDraftPayload(vooFile(), createAssetHasher());
    const extra = await prepareDraftPayload(
      { ...vooFile(), assets: { c: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==" }, images: {} },
      createAssetHasher(),
    );
    await draftStore.saveDraftPayload("d1", shared, "A.voo");
    await draftStore.saveDraftPayload("d2", extra, "B.voo");
    expect(assetKeysOf(fake)).toHaveLength(3);

    await draftStore.deleteDraft("d2");
    expect(assetKeysOf(fake)).toHaveLength(2);
    await draftStore.deleteDraft("d1");
    expect(assetKeysOf(fake)).toHaveLength(0);
  });

  it("returns an old draft row without references untouched", async () => {
    const draftStore = await import("../../src/canvas/store/draft_store.js");
    const bytes = encodeVooBinary(vooFile());
    await draftStore.saveDraftBytes("old", bytes, "Old.voo");

    const loaded = await draftStore.loadDraftBytes("old");
    expect(loaded.bytes).toBe(bytes);
    expect(hydrateDraftPayload({ bytes, name: "Old.voo" }, () => null)).toMatchObject({
      bytes,
      name: "Old.voo",
    });
  });
});
