/**
 * Draft asset externalisation: autosaved drafts keep image bytes once under
 * their content hash, load back into the original .voo document, and old rows
 * without references stay decodable.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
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

  it("keeps the asset store bounded across 100 autosave cycles and recovers the same document", async () => {
    globalThis.window = globalThis;
    const memory = new Map();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        get length() { return memory.size; },
        key: (index) => [...memory.keys()][index] ?? null,
        getItem: (key) => memory.get(String(key)) ?? null,
        setItem: (key, value) => memory.set(String(key), String(value)),
        removeItem: (key) => memory.delete(String(key)),
        clear: () => memory.clear(),
      },
      configurable: true,
      writable: true,
    });

    const IMAGES = 100;
    const imageBytes = (index) => {
      const bytes = Buffer.alloc(200 * 1024);
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 31 + index * 17) % 256;
      return `data:image/png;base64,${bytes.toString("base64")}`;
    };
    const images = Object.fromEntries(
      Array.from({ length: IMAGES }, (_, index) => [`img-${index}`, imageBytes(index)]),
    );
    const pageDoc = {
      version: 1,
      width: 2000,
      height: 2000,
      backgroundColor: "#ffffff",
      nodes: Array.from({ length: IMAGES }, (_, index) => ({
        id: `image-${index}`,
        kind: "image",
        imageId: `img-${index}`,
        x: index * 10,
        y: index * 10,
        width: 512,
        height: 512,
        visible: true,
        adjustments: NEUTRAL_ADJUSTMENTS,
        fill: "#000000",
        stroke: "transparent",
        strokeWidth: 0,
      })),
    };
    const { useDesignStore } = await import("../../src/store/design_store.js");
    const { writeDraftSnapshot } = await import("../../src/canvas/store/draft_autosave.js");
    const draftStore = await import("../../src/canvas/store/draft_store.js");
    useDesignStore.setState({
      editingNodeId: "page-1",
      editingNodeIds: ["page-1"],
      nodes: [{
        id: "page-1",
        type: "imageEditor",
        position: { x: 0, y: 0 },
        data: { label: "Images", canvasType: "design", editorDoc: pageDoc },
      }],
      editorArtboardLayouts: {},
      editorCamera: { panX: 0, panY: 0, zoom: 1 },
      filePath: null,
      fileHandle: null,
      fileName: "Images.voo",
      isDirty: true,
      images,
    });

    const draftIdOf = () =>
      [...draftRowsOf(fake).keys()].find((key) => !key.startsWith("asset:"));
    const totals = () => {
      const rows = [...draftRowsOf(fake).values()];
      const assetBytes = rows
        .filter((row) => row.id.startsWith("asset:"))
        .reduce((total, row) => total + row.dataUrl.length, 0);
      const draftBytes = rows
        .filter((row) => !row.id.startsWith("asset:"))
        .reduce((total, row) => total + row.bytes.length, 0);
      return { assetBytes, draftBytes, assetCount: assetKeysOf(fake).length };
    };

    const curve = [];
    for (let cycle = 1; cycle <= 100; cycle += 1) {
      const written = await writeDraftSnapshot({
        store: useDesignStore.getState(),
        enginesRef: { current: new Map() },
        snapshotsRef: { current: new Map() },
        skipCover: true,
      });
      expect(written).toBe(true);
      const { assetBytes, draftBytes, assetCount } = totals();
      if ([1, 2, 10, 25, 50, 100].includes(cycle)) {
        curve.push({ cycle, assetCount, assetBytes, draftBytes, totalBytes: assetBytes + draftBytes });
      }
      if (cycle > 1) {
        // Dedupe holds: no new asset bytes and the skeleton does not grow.
        expect(assetBytes).toBe(curve[0].assetBytes);
        expect(assetCount).toBe(IMAGES);
        expect(draftBytes).toBe(curve[0].draftBytes);
        expect(draftBytes).toBeLessThan(200_000);
      }
    }
    console.log("draft-asset curve:", JSON.stringify(curve));

    const loaded = await draftStore.loadDraftBytes(draftIdOf());
    const recovered = decodeVooBinary(loaded.bytes);
    const canonical = (value) =>
      Array.isArray(value)
        ? value.map(canonical)
        : value && typeof value === "object"
          ? Object.fromEntries(
              Object.keys(value).sort().map((key) => [key, canonical(value[key])]),
            )
          : value;
    const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
    expect(recovered.document.nodes).toEqual(pageDoc.nodes);
    expect(recovered.document.pages[0].sceneDoc.nodes).toEqual(pageDoc.nodes);
    expect(hash(canonical(recovered.document.nodes))).toBe(hash(canonical(pageDoc.nodes)));
    expect(hash(canonical(recovered.document.pages[0].sceneDoc.nodes))).toBe(
      hash(canonical(pageDoc.nodes)),
    );

    await draftStore.deleteDraft(draftIdOf());
    expect(assetKeysOf(fake)).toHaveLength(0);
  }, 120000);
});
