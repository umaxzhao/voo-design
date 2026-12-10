/**
 * Concurrent-editing QA: the same document open in two app instances that
 * share one storage layer (the file map stands in for two windows sharing the
 * same workspace file).
 *
 * Each instance is a fresh module graph with its own Zustand store, opened
 * from the same bytes before either saves. The test records what the
 * persistence layer actually does when both write.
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

/** Reads a node back out of whatever the shared storage currently holds. */
function storedNode(bytes, nodeId) {
  const envelope = decodeVooBinary(bytes);
  const pageDoc = envelope.document?.pages?.[0]?.sceneDoc ?? envelope.document;
  return pageDoc.nodes.find((node) => node.id === nodeId);
}

const normalise = (value) => JSON.parse(JSON.stringify(value));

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
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("concurrent editing of one document", () => {
  it("silently keeps the last whole-document save (no merge, no conflict prompt)", async () => {
    // Two windows open the same file before either writes.
    const appA = await createAppInstance();
    const appB = await createAppInstance();
    // Fresh module graphs: two independent stores, one shared file map.
    expect(appA.storeModule.useDesignStore).not.toBe(
      appB.storeModule.useDesignStore,
    );
    const initial = sharedFiles.get(SHARED_PATH);
    const openedA = await openIn(appA, initial);
    const openedB = await openIn(appB, initial);
    // The migration Frame gets a per-instance generated id; the content does not.
    const contentIds = (doc) =>
      doc.nodes.filter((node) => !node.frame).map((node) => node.id);
    expect(contentIds(openedA.doc)).toEqual(contentIds(openedB.doc));

    // A edits node-a and saves; storage now has A's document.
    const docA = editNode(appA, openedA.pageId, openedA.doc, "node-a", {
      text: "alpha from A",
      name: "Label A edited",
    });
    const saveA = await saveFrom(appA, openedA.pageId, docA);
    expect(saveA.success).toBe(true);
    const afterA = sharedFiles.get(SHARED_PATH);
    expect(storedNode(afterA, "node-a").text).toBe("alpha from A");
    expect(storedNode(afterA, "node-b").text).toBe("beta original");

    // B still holds the copy it opened before A saved; it edits a different
    // node and saves its whole stale document over A's file.
    const docB = editNode(appB, openedB.pageId, openedB.doc, "node-b", {
      text: "beta from B",
      name: "Label B edited",
    });
    const saveB = await saveFrom(appB, openedB.pageId, docB);
    expect(saveB.success).toBe(true);
    expect(writes).toEqual([SHARED_PATH, SHARED_PATH]);

    // A third instance reopens what is actually on disk.
    const appC = await createAppInstance();
    const reopened = await openIn(appC, sharedFiles.get(SHARED_PATH));
    const byId = new Map(reopened.doc.nodes.map((node) => [node.id, node]));

    // Pin the observed behaviour: last writer wins, A's edit is gone.
    expect(byId.get("node-b").text).toBe("beta from B");
    expect(byId.get("node-a").text).toBe("alpha original");
    expect(byId.get("node-a").name).toBe("Label A");
    expect(normalise(reopened.doc)).toEqual(normalise(docB));

    // No merge and no conflict prompt happened anywhere in the flow.
    expect(window.confirm).not.toHaveBeenCalled();
  });
});
