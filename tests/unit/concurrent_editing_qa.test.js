/**
 * Concurrent-editing QA: the same document open in two app instances that
 * share one storage layer (the file map stands in for two windows sharing the
 * same workspace file).
 *
 * Each instance is a fresh module graph with its own Zustand store. Both open
 * the same bytes before either saves; A saves first, then B (still on its
 * stale copy) saves. The tests pin every answer to the conflict prompt:
 * overwrite, save-as-conflicted-copy, cancel, plus the no-conflict path.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeVooBinary } from "../../src/canvas/store/voo_binary.js";

const SHARED_PATH = "/shared/concurrent.voo";

let sharedFiles;
let writes;

function seedDocumentBytes() {
  const document = {
    version: 2,
    canvasId: "concurrent-qa",
    width: 640,
    height: 480,
    backgroundColor: "#ffffff",
    nodes: [
      {
        id: "node-a",
        kind: "text",
        name: "Label A",
        text: "alpha original",
        x: 20,
        y: 20,
        width: 200,
        height: 30,
        fontSize: 18,
        fontFamily: "Inter",
        fontWeight: 600,
        fill: "#111111",
        align: "left",
      },
      {
        id: "node-b",
        kind: "text",
        name: "Label B",
        text: "beta original",
        x: 20,
        y: 70,
        width: 200,
        height: 30,
        fontSize: 18,
        fontFamily: "Inter",
        fontWeight: 400,
        fill: "#222222",
        align: "left",
      },
      {
        id: "node-c",
        kind: "rect",
        name: "Panel",
        x: 0,
        y: 0,
        width: 320,
        height: 240,
        fill: "#ff0000",
        cornerRadius: 8,
      },
    ],
  };
  return new TextEncoder().encode(
    JSON.stringify({
      format: "voo-editor",
      version: 2,
      kind: "design",
      document,
      assets: {},
    }),
  );
}

/** One editor instance: its own module graph and store, no shared singletons. */
async function createAppInstance() {
  vi.resetModules();
  const storeModule = await import("../../src/store/design_store.js");
  const projectIo = await import("../../src/canvas/store/project_io.js");
  return { storeModule, projectIo };
}

async function openIn(instance, bytes) {
  const result = await instance.projectIo.openVooProject({
    store: instance.storeModule.useDesignStore.getState(),
    pickedSource: {
      bytes,
      name: "concurrent.voo",
      path: SHARED_PATH,
      handle: null,
    },
  });
  expect(result.success).toBe(true);
  const state = instance.storeModule.useDesignStore.getState();
  const pageId = state.editingNodeId;
  const page = state.nodes.find((node) => node.id === pageId);
  expect(page).toBeDefined();
  return { pageId, doc: page.data.editorDoc };
}

/** Applies an edit to this instance's working document, as the editor would. */
function editNode(instance, pageId, doc, nodeId, patch) {
  const nextDoc = JSON.parse(JSON.stringify(doc));
  const node = nextDoc.nodes.find((item) => item.id === nodeId);
  expect(node, `edit target ${nodeId}`).toBeDefined();
  Object.assign(node, patch);
  instance.storeModule.useDesignStore.setState((state) => ({
    isDirty: true,
    nodes: state.nodes.map((item) =>
      item.id === pageId
        ? { ...item, data: { ...item.data, editorDoc: nextDoc } }
        : item,
    ),
  }));
  return nextDoc;
}

async function saveFrom(instance, pageId, doc, conflictResolver = null) {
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
    ...(conflictResolver ? { conflictResolver } : {}),
  });
}

/** Reads a node back out of whatever the shared storage currently holds. */
function storedNode(bytes, nodeId) {
  const envelope = decodeVooBinary(bytes);
  const pageDoc = envelope.document?.pages?.[0]?.sceneDoc ?? envelope.document;
  return pageDoc.nodes.find((node) => node.id === nodeId);
}

const normalise = (value) => JSON.parse(JSON.stringify(value));

/**
 * Two windows open the same bytes; A edits node-a and saves, so B is stale.
 */
async function twoWindowsWithStaleB() {
  const appA = await createAppInstance();
  const appB = await createAppInstance();
  // Fresh module graphs: two independent stores, one shared file map.
  expect(appA.storeModule.useDesignStore).not.toBe(
    appB.storeModule.useDesignStore,
  );
  const initial = sharedFiles.get(SHARED_PATH);
  const openedA = await openIn(appA, initial);
  const openedB = await openIn(appB, initial);
  const contentIds = (doc) =>
    doc.nodes.filter((node) => !node.frame).map((node) => node.id);
  expect(contentIds(openedA.doc)).toEqual(contentIds(openedB.doc));
  expect(
    appA.storeModule.useDesignStore.getState().fileFingerprint,
  ).toMatch(/^sha256:/);
  expect(appB.storeModule.useDesignStore.getState().fileFingerprint).toBe(
    appA.storeModule.useDesignStore.getState().fileFingerprint,
  );

  const docA = editNode(appA, openedA.pageId, openedA.doc, "node-a", {
    text: "alpha from A",
    name: "Label A edited",
  });
  const saveA = await saveFrom(appA, openedA.pageId, docA);
  expect(saveA.success).toBe(true);
  const afterA = sharedFiles.get(SHARED_PATH);
  expect(storedNode(afterA, "node-a").text).toBe("alpha from A");
  expect(storedNode(afterA, "node-b").text).toBe("beta original");
  // B's loaded fingerprint still describes the pre-A file.
  expect(appB.storeModule.useDesignStore.getState().fileFingerprint).not.toBe(
    appA.storeModule.useDesignStore.getState().fileFingerprint,
  );

  const docB = editNode(appB, openedB.pageId, openedB.doc, "node-b", {
    text: "beta from B",
    name: "Label B edited",
  });
  return { appA, appB, openedA, openedB, afterA, docA, docB };
}

beforeEach(() => {
  sharedFiles = new Map([[SHARED_PATH, seedDocumentBytes()]]);
  writes = [];
  vi.stubGlobal("window", {
    confirm: vi.fn(() => true),
    electronAPI: {
      saveFileDialog: async () => SHARED_PATH,
      writeFileBytes: async (path, data) => {
        sharedFiles.set(path, new Uint8Array(data));
        writes.push(path);
      },
      readFileBytes: async (path) => {
        if (!sharedFiles.has(path)) throw new Error(`ENOENT: ${path}`);
        return sharedFiles.get(path);
      },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("concurrent editing of one document", () => {
  it("overwrite: keeps B's whole document, discarding A's saved edit", async () => {
    const { appB, openedB, docB } = await twoWindowsWithStaleB();
    const resolver = vi.fn(async () => "overwrite");
    const saveB = await saveFrom(appB, openedB.pageId, docB, resolver);

    expect(resolver).toHaveBeenCalledOnce();
    expect(saveB).toMatchObject({ success: true, filePath: SHARED_PATH });
    expect(sharedFiles.size).toBe(1);
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-a").text).toBe(
      "alpha original",
    );
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-b").text).toBe(
      "beta from B",
    );

    const appC = await createAppInstance();
    const reopened = await openIn(appC, sharedFiles.get(SHARED_PATH));
    expect(normalise(reopened.doc)).toEqual(normalise(docB));
  });

  it("save as conflicted copy: keeps both versions in separate files", async () => {
    const { appB, openedB, afterA, docB } = await twoWindowsWithStaleB();
    const resolver = vi.fn(async () => "copy");
    const saveB = await saveFrom(appB, openedB.pageId, docB, resolver);

    expect(resolver).toHaveBeenCalledOnce();
    expect(saveB).toMatchObject({ success: true, conflictCopy: true });
    expect(saveB.filePath).not.toBe(SHARED_PATH);
    expect(saveB.filePath).toMatch(/\(conflicted copy .+\)\.voo$/);
    expect(writes).toEqual([SHARED_PATH, saveB.filePath]);

    // The other window's file is untouched...
    expect(sharedFiles.get(SHARED_PATH)).toEqual(afterA);
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-a").text).toBe(
      "alpha from A",
    );
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-b").text).toBe(
      "beta original",
    );
    // ...and B's version lives in the copy, which becomes B's working file.
    expect(storedNode(sharedFiles.get(saveB.filePath), "node-a").text).toBe(
      "alpha original",
    );
    expect(storedNode(sharedFiles.get(saveB.filePath), "node-b").text).toBe(
      "beta from B",
    );
    expect(appB.storeModule.useDesignStore.getState().filePath).toBe(
      saveB.filePath,
    );

    const appC = await createAppInstance();
    const reopened = await openIn(appC, sharedFiles.get(saveB.filePath));
    expect(normalise(reopened.doc)).toEqual(normalise(docB));
  });

  it("cancel: writes nothing and keeps B dirty", async () => {
    const { appB, openedB, afterA, docB } = await twoWindowsWithStaleB();
    const resolver = vi.fn(async () => "cancel");
    const saveB = await saveFrom(appB, openedB.pageId, docB, resolver);

    expect(resolver).toHaveBeenCalledOnce();
    expect(saveB).toMatchObject({ canceled: true, conflict: true });
    expect(writes).toEqual([SHARED_PATH]);
    expect(sharedFiles.size).toBe(1);
    expect(sharedFiles.get(SHARED_PATH)).toEqual(afterA);
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-a").text).toBe(
      "alpha from A",
    );
    expect(appB.storeModule.useDesignStore.getState().isDirty).toBe(true);
  });

  it("no conflict: saves normally without prompting when the file did not change", async () => {
    const appA = await createAppInstance();
    const initial = sharedFiles.get(SHARED_PATH);
    const opened = await openIn(appA, initial);
    const edited = editNode(appA, opened.pageId, opened.doc, "node-b", {
      text: "beta only editor",
    });
    const resolver = vi.fn(async () => "cancel");
    const saved = await saveFrom(appA, opened.pageId, edited, resolver);

    expect(resolver).not.toHaveBeenCalled();
    expect(saved).toMatchObject({ success: true, filePath: SHARED_PATH });
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-b").text).toBe(
      "beta only editor",
    );
  });

  it("uses the native three-choice dialog when no resolver is supplied", async () => {
    const { appB, openedB, docB } = await twoWindowsWithStaleB();
    window.electronAPI.confirmSaveConflict = vi.fn(async () => "cancel");
    const saveB = await saveFrom(appB, openedB.pageId, docB);

    expect(window.electronAPI.confirmSaveConflict).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: "concurrent.voo",
        filePath: SHARED_PATH,
      }),
    );
    expect(saveB).toMatchObject({ canceled: true, conflict: true });
  });
});
