/**
 * Draft-format recovery QA: the real autosave path writes a binary draft with
 * neutral adjustments omitted, the process state is dropped (crash), and the
 * draft is reopened through the real open path. The recovered document must be
 * the original one, and an older draft that stored adjustments explicitly must
 * still decode unchanged.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { NEUTRAL_ADJUSTMENTS } from "../../src/canvas/editor/scene_doc_factory.js";

if (!globalThis.window) globalThis.window = globalThis;
if (!globalThis.document) {
  globalThis.document = {
    createElement: vi.fn(),
    body: { appendChild: vi.fn(), removeChild: vi.fn() },
  };
}

class MemoryStorage {
  #entries = new Map();
  get length() {
    return this.#entries.size;
  }
  key(index) {
    return [...this.#entries.keys()][index] ?? null;
  }
  getItem(key) {
    return this.#entries.get(String(key)) ?? null;
  }
  setItem(key, value) {
    this.#entries.set(String(key), String(value));
  }
  removeItem(key) {
    this.#entries.delete(String(key));
  }
  clear() {
    this.#entries.clear();
  }
}

/** Stand-in for the IndexedDB draft store: rows and content-addressed assets. */
const draftRows = new Map();
const draftAssets = new Map();
vi.mock("../../src/canvas/store/draft_store.js", async () => {
  const { hydrateDraftPayload } = await import(
    "../../src/canvas/store/draft_payload.js"
  );
  return {
    saveDraftBytes: vi.fn(async (id, bytes, name) => {
      draftRows.set(String(id), { bytes, name });
      return true;
    }),
    saveDraftPayload: vi.fn(async (id, payload, name) => {
      for (const [hash, dataUrl] of Object.entries(payload.assets ?? {})) {
        draftAssets.set(hash, dataUrl);
      }
      draftRows.set(String(id), {
        bytes: payload.bytes,
        assetRefs: payload.assetRefs,
        name,
      });
      return true;
    }),
    loadDraftBytes: vi.fn(async (id) => {
      const row = draftRows.get(String(id));
      return row ? hydrateDraftPayload(row, (hash) => draftAssets.get(hash)) : null;
    }),
    loadDraftByName: vi.fn(async () => null),
    deleteDraft: vi.fn(async (id) => {
      draftRows.delete(String(id));
      return true;
    }),
  };
});

const digest = (value) => createHash("sha256").update(value).digest("hex");
const documentHash = (document) => digest(JSON.stringify(document));

let storage;

beforeEach(() => {
  storage = new MemoryStorage();
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  draftRows.clear();
  vi.resetModules();
});

async function loadedPage() {
  const { useDesignStore } = await import("../../src/store/design_store.js");
  useDesignStore.getState().newVooProject({ label: "Draft QA" });
  const pageId = useDesignStore.getState().editingNodeId;
  const page = useDesignStore.getState().nodes.find((node) => node.id === pageId);
  return { useDesignStore, pageId, original: page.data.editorDoc };
}

// Spawns and inspects real draft files: ~1.6 s alone, past the 5 s default when
// the full suite runs in parallel.
describe("draft-format crash recovery", { timeout: 30_000 }, () => {
  it("recovers the edited document after a crash and decodes an older draft", async () => {
    const { useDesignStore, pageId, original } = await loadedPage();
    const edited = JSON.parse(JSON.stringify(original));
    edited.nodes.push({
      id: "qa-draft-rect",
      kind: "rect",
      x: 12,
      y: 24,
      width: 36,
      height: 48,
      fill: "#ff3355",
      adjustments: NEUTRAL_ADJUSTMENTS,
    });
    // A node that never had adjustments must stay that way after recovery.
    edited.nodes.push({ id: "qa-plain-rect", kind: "rect", x: 1, y: 2, width: 3, height: 4 });
    useDesignStore.setState((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === pageId
          ? { ...node, data: { ...node.data, editorDoc: edited } }
          : node,
      ),
      isDirty: true,
    }));

    const { writeDraftSnapshot } = await import("../../src/canvas/store/draft_autosave.js");
    const written = await writeDraftSnapshot({
      store: useDesignStore.getState(),
      enginesRef: { current: new Map() },
      snapshotsRef: { current: new Map() },
      skipCover: true,
    });
    expect(written).toBe(true);
    expect(draftRows.size).toBe(1);
    const [draftId, row] = [...draftRows.entries()][0];

    // The draft really is the omitting format: the page copy has no
    // adjustments in its header, but decode restores it.
    const { decodeVooBinary } = await import("../../src/canvas/store/voo_binary.js");
    const headerLength = new DataView(
      row.bytes.buffer,
      row.bytes.byteOffset,
      row.bytes.byteLength,
    ).getUint32(8, true);
    const header = JSON.parse(
      new TextDecoder().decode(row.bytes.subarray(12, 12 + headerLength)),
    );
    expect(header.document.adjustmentsOmitted).toEqual([1]);
    // The focused page shares the root node array, so it carries no separate
    // marker or node list in the header; decode restores both.
    expect(header.document.pages[0].sceneDoc.nodes).toBeUndefined();
    const decodedDraft = decodeVooBinary(row.bytes).document.pages[0].sceneDoc.nodes;
    expect(decodedDraft[0].adjustments).toBeDefined();
    expect(decodedDraft.find((node) => node.id === "qa-draft-rect").adjustments).toBeDefined();
    expect(decodedDraft.find((node) => node.id === "qa-plain-rect").adjustments).toBeUndefined();

    // Crash: drop every module-level cache, keeping only the persisted draft.
    vi.resetModules();
    const freshStore = (await import("../../src/store/design_store.js")).useDesignStore;
    const { openVooProject } = await import("../../src/canvas/store/project_io.js");
    const reopened = await openVooProject({
      store: freshStore.getState(),
      fileOrPath: {
        name: row.name,
        arrayBuffer: async () =>
          row.bytes.buffer.slice(row.bytes.byteOffset, row.bytes.byteOffset + row.bytes.byteLength),
      },
    });
    expect(reopened.success).toBe(true);
    const recovered = freshStore
      .getState()
      .nodes.find((node) => node.id === pageId)?.data.editorDoc;
    expect(recovered).toBeDefined();
    // Reopening normalises the page to a canvas root (root paint fields and
    // isCanvasRoot); the recovered layer list is what the draft must keep.
    const pageContent = ({ isCanvasRoot, stroke, strokeWidth, strokeHidden, strokes, ...rest }) => rest;
    expect(documentHash(pageContent(recovered))).toBe(documentHash(pageContent(edited)));

    // An older build's draft stored the adjustment tree explicitly.
    const explicit = JSON.parse(JSON.stringify(edited));
    const oldHeader = new TextEncoder().encode(
      JSON.stringify({
        format: "voo-editor",
        version: 2,
        kind: "design",
        document: explicit,
        assetIndex: {},
      }),
    );
    const oldBytes = new Uint8Array(12 + oldHeader.length);
    oldBytes.set(new TextEncoder().encode("VOOBIN01"), 0);
    new DataView(oldBytes.buffer).setUint32(8, oldHeader.length, true);
    oldBytes.set(oldHeader, 12);
    const oldDecoded = decodeVooBinary(oldBytes);
    expect(documentHash(oldDecoded.document)).toBe(documentHash(explicit));
    expect(oldDecoded.document.nodes[0].adjustments).toBeDefined();
  });
});
