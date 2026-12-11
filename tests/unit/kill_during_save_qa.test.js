/**
 * Durability under a kill: a process dying in the middle of a write must not
 * corrupt what was already on disk.
 *
 * Two write paths are covered:
 *  - the project save: bytes are staged in a temp file and renamed over the
 *    target, so a kill between staging and rename leaves the original intact;
 *  - the editor autosave draft (crash recovery): an interrupted draft write
 *    must leave the previous draft readable and restorable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeVooBinary } from "../../src/canvas/store/voo_binary.js";

const SHARED_PATH = "/shared/durable.voo";
const DRAFT_PREFIX = "voo.crashDraft.";

class MemoryStorage {
  #entries = new Map();
  get length() {
    return this.#entries.size;
  }
  key(index) {
    return [...this.#entries.keys()][index] ?? null;
  }
  getItem(key) {
    const value = this.#entries.get(String(key));
    return value === undefined ? null : value;
  }
  setItem(key, value) {
    this.#entries.set(String(key), String(value));
  }
  removeItem(key) {
    this.#entries.delete(String(key));
  }
}

function seedDocumentBytes(text = "alpha original") {
  return new TextEncoder().encode(
    JSON.stringify({
      format: "voo-editor",
      version: 2,
      kind: "design",
      document: {
        version: 2,
        canvasId: "durability-qa",
        width: 320,
        height: 200,
        backgroundColor: "#ffffff",
        nodes: [
          {
            id: "node-a",
            kind: "text",
            name: "Label A",
            text,
            x: 10,
            y: 10,
            width: 100,
            height: 20,
            fontSize: 12,
            fill: "#111111",
          },
        ],
      },
      assets: {},
    }),
  );
}

let files;
let stats;
let clock;

function putFile(path, bytes, mtimeMs = ++clock) {
  const data = new Uint8Array(bytes);
  files.set(path, data);
  stats.set(path, { mtimeMs, size: data.length });
  return data;
}

async function openIn(instance, bytes, name = "durable.voo") {
  const result = await instance.projectIo.openVooProject({
    store: instance.storeModule.useDesignStore.getState(),
    pickedSource: { bytes, name, path: SHARED_PATH, handle: null },
  });
  expect(result.success).toBe(true);
  const state = instance.storeModule.useDesignStore.getState();
  const pageId = state.editingNodeId;
  return {
    pageId,
    doc: state.nodes.find((node) => node.id === pageId).data.editorDoc,
  };
}

function editText(doc, text) {
  const next = JSON.parse(JSON.stringify(doc));
  next.nodes.find((node) => node.id === "node-a").text = text;
  return next;
}

async function saveFrom(instance, pageId, doc) {
  const engine = {
    serialise: () => doc,
    exportPng: () => null,
    exportFullResPng: () => null,
    flushTransforms: async () => {},
    flushPaints: async () => {},
    flushMasks: async () => {},
    hasUnpersistedPixels: () => false,
  };
  return instance.projectIo.saveVooProject({
    store: instance.storeModule.useDesignStore.getState(),
    enginesRef: { current: new Map([[pageId, { ready: true, engine }]]) },
  });
}

const storedText = (bytes) => {
  const envelope = decodeVooBinary(bytes);
  const pageDoc = envelope.document?.pages?.[0]?.sceneDoc ?? envelope.document;
  return pageDoc.nodes.find((node) => node.id === "node-a").text;
};

// Each case kills a real writer process mid-save (~1.2 s alone), which exceeds
// the 5 s default when the full suite runs in parallel.
describe("durability under a kill", { timeout: 30_000 }, () => {
  let storage;

  beforeEach(() => {
    clock = 1000;
    files = new Map();
    stats = new Map();
    putFile(SHARED_PATH, seedDocumentBytes());
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, "localStorage", {
      value: storage,
      configurable: true,
      writable: true,
    });
    vi.stubGlobal("window", {
      electronAPI: {
        saveFileDialog: async () => SHARED_PATH,
        writeFileBytes: vi.fn(async (path, data) => putFile(path, data)),
        readFileBytes: vi.fn(async (path) => {
          if (!files.has(path)) throw new Error(`ENOENT: ${path}`);
          return files.get(path);
        }),
        statFile: vi.fn(async (path) => stats.get(path) ?? null),
        renameFile: vi.fn(async (from, to) => {
          if (!files.has(from)) throw new Error(`ENOENT: ${from}`);
          const bytes = files.get(from);
          const stat = stats.get(from);
          files.delete(from);
          stats.delete(from);
          files.set(to, bytes);
          stats.set(to, { ...stat, mtimeMs: ++clock });
        }),
        deleteFile: vi.fn(async (path) => {
          files.delete(path);
          stats.delete(path);
        }),
        readdir: vi.fn(async (dir) =>
          [...files.keys()]
            .filter((path) => path.startsWith(`${dir}/`))
            .map((path) => path.slice(dir.length + 1)),
        ),
      },
    });
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete globalThis.localStorage;
    vi.resetModules();
  });

  it("keeps the previous autosave draft restorable when the next draft write is killed", async () => {
    const { saveCrashDraft } = await import("../../src/shared/crash_recovery.js");
    await saveCrashDraft(
      "page-draft",
      { version: 2, width: 200, height: 120, nodes: [{ id: "old-edit", text: "old" }] },
      { savedAt: 10, label: "Draft.voo" },
    );
    expect(storage.getItem(DRAFT_PREFIX + "page-draft")).toContain("old-edit");

    // The process dies inside the write: the new value never commits.
    let attempts = 0;
    storage.setItem = () => {
      attempts++;
      throw new Error("simulated kill inside setItem");
    };
    const written = await saveCrashDraft(
      "page-draft",
      { version: 2, width: 200, height: 120, nodes: [{ id: "new-edit", text: "new" }] },
      { savedAt: 20, label: "Draft.voo" },
    );
    expect(attempts).toBe(1);
    // In-process the code falls back to memory, but a killed process loses it.
    expect(written).toBe(true);
    delete storage.setItem;

    // Restart: fresh modules, only the durable copy survives.
    vi.resetModules();
    const reloaded = await import("../../src/shared/crash_recovery.js");
    const draft = await reloaded.loadLatestCrashDraft();
    expect(draft?.savedAt).toBe(10);
    expect(draft.document.nodes[0].id).toBe("old-edit");

    // Recovery still restores the old draft into the editor.
    const { useDesignStore } = await import("../../src/store/design_store.js");
    useDesignStore.setState(useDesignStore.getInitialState(), true);
    const { resolveCrashRecovery } = await import(
      "../../src/canvas/components/crash_recovery_prompt.jsx"
    );
    await resolveCrashRecovery(draft, true, useDesignStore.getState());
    const state = useDesignStore.getState();
    const restored = state.nodes.find((node) => node.id === state.editingNodeId)
      .data.editorDoc;
    expect(restored.nodes.some((node) => node.id === "old-edit")).toBe(true);
    expect(restored.nodes.some((node) => node.id === "new-edit")).toBe(false);
    expect(await reloaded.loadLatestCrashDraft()).toBeNull();
  });

  it("keeps the original file intact when the process dies before the rename", async () => {
    const { storeModule, projectIo } = {
      storeModule: await import("../../src/store/design_store.js"),
      projectIo: await import("../../src/canvas/store/project_io.js"),
    };
    const instance = { storeModule, projectIo };
    storeModule.useDesignStore.setState(
      storeModule.useDesignStore.getInitialState(),
      true,
    );
    const opened = await openIn(instance, files.get(SHARED_PATH));

    // A first save establishes the on-disk baseline.
    const baselineDoc = editText(opened.doc, "baseline A");
    expect((await saveFrom(instance, opened.pageId, baselineDoc)).success).toBe(
      true,
    );
    const baselineBytes = files.get(SHARED_PATH);
    const baselineStat = { ...stats.get(SHARED_PATH) };
    expect(storedText(baselineBytes)).toBe("baseline A");

    // Second save: stage the temp file, then "die" before the rename.
    const nextDoc = editText(opened.doc, "uncommitted A");
    const write = window.electronAPI.writeFileBytes;
    const baseWrite = write.getMockImplementation();
    let stagedPath = null;
    write.mockImplementationOnce(async (path, data) => {
      putFile(path, data);
      stagedPath = path;
      return new Promise(() => {});
    });
    void saveFrom(instance, opened.pageId, nextDoc);
    await vi.waitFor(() => expect(stagedPath).toBeTruthy());

    // The committed file and its metadata are untouched...
    expect(files.get(SHARED_PATH)).toEqual(baselineBytes);
    expect(stats.get(SHARED_PATH)).toEqual(baselineStat);
    // ...while the orphan temp file holds the uncommitted bytes.
    expect(files.get(stagedPath)).not.toEqual(baselineBytes);
    expect(storedText(files.get(stagedPath))).toBe("uncommitted A");

    // Restart: a fresh instance opens the original and keeps working.
    write.mockImplementation(baseWrite);
    vi.resetModules();
    const freshStore = await import("../../src/store/design_store.js");
    const freshIo = await import("../../src/canvas/store/project_io.js");
    freshStore.useDesignStore.setState(
      freshStore.useDesignStore.getInitialState(),
      true,
    );
    const fresh = { storeModule: freshStore, projectIo: freshIo };
    const reopened = await openIn(fresh, files.get(SHARED_PATH));
    expect(
      reopened.doc.nodes.find((node) => node.id === "node-a").text,
    ).toBe("baseline A");

    const recoveredDoc = editText(reopened.doc, "recovered A");
    const recovered = await saveFrom(fresh, reopened.pageId, recoveredDoc);
    expect(recovered.success).toBe(true);
    expect(storedText(files.get(SHARED_PATH))).toBe("recovered A");
  });

  it("removes a stale orphan temp on open but keeps the in-flight save", async () => {
    const storeModule = await import("../../src/store/design_store.js");
    const projectIo = await import("../../src/canvas/store/project_io.js");
    const instance = { storeModule, projectIo };
    storeModule.useDesignStore.setState(
      storeModule.useDesignStore.getInitialState(),
      true,
    );
    const opened = await openIn(instance, files.get(SHARED_PATH));
    expect(
      (await saveFrom(instance, opened.pageId, editText(opened.doc, "baseline A")))
        .success,
    ).toBe(true);

    // An in-flight save stages its temp file and then never commits.
    const write = window.electronAPI.writeFileBytes;
    const baseWrite = write.getMockImplementation();
    let stagedPath = null;
    write.mockImplementationOnce(async (path, data) => {
      putFile(path, data);
      stagedPath = path;
      return new Promise(() => {});
    });
    void saveFrom(instance, opened.pageId, editText(opened.doc, "uncommitted A"));
    await vi.waitFor(() => expect(stagedPath).toBeTruthy());

    // One orphan from a killed process, one fresh temp, both not active.
    const orphan = `${SHARED_PATH}.old-orphan.tmp`;
    const freshTemp = `${SHARED_PATH}.fresh.tmp`;
    putFile(orphan, seedDocumentBytes("orphan"), Date.now() - 2 * 60 * 60 * 1000);
    putFile(freshTemp, seedDocumentBytes("fresh"), Date.now() - 1000);

    // Opening the project runs the cleanup.
    await openIn(instance, files.get(SHARED_PATH));

    expect(files.has(orphan)).toBe(false);
    expect(files.has(stagedPath)).toBe(true);
    expect(files.has(freshTemp)).toBe(true);
    expect(window.electronAPI.deleteFile).toHaveBeenCalledWith(orphan);
    expect(window.electronAPI.deleteFile).not.toHaveBeenCalledWith(stagedPath);
    expect(window.electronAPI.deleteFile).not.toHaveBeenCalledWith(freshTemp);
    write.mockImplementation(baseWrite);
  });
});
