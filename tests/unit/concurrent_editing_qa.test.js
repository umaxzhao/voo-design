/**
 * Concurrent-editing QA: the same document open in two app instances that
 * share one storage layer (the file map + stats stand in for two windows
 * sharing the same workspace file).
 *
 * Each instance is a fresh module graph with its own Zustand store. Both open
 * the same bytes before either saves; A saves first, then B (still on its
 * stale copy) saves. The tests pin every answer to the conflict prompt,
 * the mtime+size pre-check, and the re-check that closes the write race.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeVooBinary, encodeVooBinary } from "../../src/canvas/store/voo_binary.js";

const SHARED_PATH = "/shared/concurrent.voo";

let sharedFiles;
let sharedStats;
let clock;
let writes;
let renames;
let deletions;

function putFile(path, bytes, mtimeMs = ++clock) {
  const data = new Uint8Array(bytes);
  sharedFiles.set(path, data);
  sharedStats.set(path, { mtimeMs, size: data.length });
  return data;
}

function touchFile(path, mtimeMs = ++clock) {
  const stat = sharedStats.get(path);
  if (!stat) throw new Error(`touch: missing ${path}`);
  sharedStats.set(path, { ...stat, mtimeMs });
}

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

const seedSvgBytes = () =>
  new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80">' +
      '<rect id="svg-rect" x="5" y="6" width="20" height="10" fill="#ff0000"/>' +
      '<text id="svg-text" x="8" y="40" font-size="12" fill="#111111">hello svg</text>' +
      "</svg>",
  );

/** One editor instance: its own module graph and store, no shared singletons. */
async function createAppInstance() {
  vi.resetModules();
  const storeModule = await import("../../src/store/design_store.js");
  const projectIo = await import("../../src/canvas/store/project_io.js");
  return { storeModule, projectIo };
}

async function openIn(instance, bytes, name = "concurrent.voo") {
  const result = await instance.projectIo.openVooProject({
    store: instance.storeModule.useDesignStore.getState(),
    pickedSource: {
      bytes,
      name,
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
  expect(appB.storeModule.useDesignStore.getState().fileStamp).toBe(
    appA.storeModule.useDesignStore.getState().fileStamp,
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
  // B's loaded fingerprint/stamp still describe the pre-A file.
  expect(appB.storeModule.useDesignStore.getState().fileFingerprint).not.toBe(
    appA.storeModule.useDesignStore.getState().fileFingerprint,
  );
  expect(appB.storeModule.useDesignStore.getState().fileStamp).not.toBe(
    appA.storeModule.useDesignStore.getState().fileStamp,
  );

  const docB = editNode(appB, openedB.pageId, openedB.doc, "node-b", {
    text: "beta from B",
    name: "Label B edited",
  });
  // Later assertions describe B's save only.
  writes.length = 0;
  renames.length = 0;
  deletions.length = 0;
  return { appA, appB, openedA, openedB, afterA, docA, docB };
}

beforeEach(() => {
  clock = 1000;
  writes = [];
  renames = [];
  deletions = [];
  sharedFiles = new Map();
  sharedStats = new Map();
  putFile(SHARED_PATH, seedDocumentBytes());
  vi.stubGlobal("window", {
    confirm: vi.fn(() => true),
    electronAPI: {
      saveFileDialog: async () => SHARED_PATH,
      writeFileBytes: vi.fn(async (path, data) => {
        putFile(path, data);
        writes.push(path);
      }),
      readFileBytes: vi.fn(async (path) => {
        if (!sharedFiles.has(path)) throw new Error(`ENOENT: ${path}`);
        return sharedFiles.get(path);
      }),
      statFile: vi.fn(async (path) => sharedStats.get(path) ?? null),
      renameFile: vi.fn(async (from, to) => {
        if (!sharedFiles.has(from)) throw new Error(`ENOENT: ${from}`);
        const bytes = sharedFiles.get(from);
        const stat = sharedStats.get(from);
        sharedFiles.delete(from);
        sharedStats.delete(from);
        sharedFiles.set(to, bytes);
        sharedStats.set(to, { ...stat, mtimeMs: ++clock });
        renames.push([from, to]);
      }),
      deleteFile: vi.fn(async (path) => {
        sharedFiles.delete(path);
        sharedStats.delete(path);
        deletions.push(path);
      }),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

// Every case opens several app instances and writes real files, so the suite is
// I/O bound: the slowest case takes ~1 s alone and exceeds the 5 s default when
// the full suite runs in parallel.
describe("concurrent editing of one document", { timeout: 30_000 }, () => {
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
    expect(renames).toEqual([]);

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
    expect(writes).toEqual([]);
    expect(sharedFiles.size).toBe(1);
    expect(sharedFiles.get(SHARED_PATH)).toEqual(afterA);
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-a").text).toBe(
      "alpha from A",
    );
    expect(appB.storeModule.useDesignStore.getState().isDirty).toBe(true);
  });

  it("no conflict: skips the hash when mtime+size is unchanged", async () => {
    const appA = await createAppInstance();
    const initial = sharedFiles.get(SHARED_PATH);
    const opened = await openIn(appA, initial);
    const edited = editNode(appA, opened.pageId, opened.doc, "node-b", {
      text: "beta only editor",
    });
    window.electronAPI.readFileBytes.mockClear();
    const resolver = vi.fn(async () => "cancel");
    const saved = await saveFrom(appA, opened.pageId, edited, resolver);

    expect(resolver).not.toHaveBeenCalled();
    expect(saved).toMatchObject({ success: true, filePath: SHARED_PATH });
    // The stat stamp matched, so the 100+ MB document was never re-read.
    expect(window.electronAPI.readFileBytes).not.toHaveBeenCalled();
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-b").text).toBe(
      "beta only editor",
    );
  });

  it("touch only: a changed mtime falls back to the hash and finds no conflict", async () => {
    const appA = await createAppInstance();
    const initial = sharedFiles.get(SHARED_PATH);
    const opened = await openIn(appA, initial);
    touchFile(SHARED_PATH); // another process touched the file, content same
    const edited = editNode(appA, opened.pageId, opened.doc, "node-b", {
      text: "beta after touch",
    });
    window.electronAPI.readFileBytes.mockClear();
    const resolver = vi.fn(async () => "cancel");
    const saved = await saveFrom(appA, opened.pageId, edited, resolver);

    expect(resolver).not.toHaveBeenCalled();
    expect(window.electronAPI.readFileBytes).toHaveBeenCalledOnce();
    expect(saved).toMatchObject({ success: true, filePath: SHARED_PATH });
  });

  it("write race: re-checks after staging and cancels when the file changes mid-write", async () => {
    const { appB, openedB, docB } = await twoWindowsWithStaleB();
    const injected = new TextEncoder().encode("external write during save");
    const baseWrite = window.electronAPI.writeFileBytes.getMockImplementation();
    window.electronAPI.writeFileBytes.mockImplementation(async (path, data) => {
      await baseWrite(path, data);
      if (path.endsWith(".tmp")) {
        // Another window lands a write after our check, while we stage bytes.
        putFile(SHARED_PATH, injected);
      }
    });
    const resolver = vi
      .fn()
      .mockResolvedValueOnce("overwrite")
      .mockResolvedValueOnce("cancel");
    const saveB = await saveFrom(appB, openedB.pageId, docB, resolver);

    expect(resolver).toHaveBeenCalledTimes(2);
    expect(resolver.mock.calls[1][0]).toMatchObject({
      filePath: SHARED_PATH,
      duringWrite: true,
    });
    expect(saveB).toMatchObject({ canceled: true, conflict: true });
    // The other window's bytes are not replaced, and our staged file is gone.
    expect(sharedFiles.get(SHARED_PATH)).toEqual(injected);
    expect(deletions).toHaveLength(1);
    expect(deletions[0]).toMatch(/\.tmp$/);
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

  it("same-second conflicts and an existing copy get a numeric suffix", async () => {
    const { conflictedCopyPath, uniqueConflictedCopyPath } = await import(
      "../../src/canvas/store/project_io.js"
    );
    const now = new Date("2026-01-02T03:04:05.006Z");
    const target = "/shared/Poster.voo";
    const first = conflictedCopyPath(target, now);
    const second = await uniqueConflictedCopyPath(
      target,
      async (candidate) => candidate === first,
      { now },
    );
    const third = await uniqueConflictedCopyPath(
      target,
      async (candidate) => candidate === first || candidate === second,
      { now },
    );
    expect(first).toMatch(/\(conflicted copy .+\)\.voo$/);
    expect(second).not.toBe(first);
    expect(second).toMatch(/ \(2\)\.voo$/);
    expect(third).toMatch(/ \(3\)\.voo$/);
  });

  it("caps a very long original name so the copy stays a valid filename", async () => {
    const { conflictedCopyPath } = await import(
      "../../src/canvas/store/project_io.js"
    );
    const target = `/shared/${"超长图层名称".repeat(40)}.voo`;
    const candidate = conflictedCopyPath(
      target,
      new Date("2026-01-02T03:04:05.006Z"),
    );
    const basename = candidate.split("/").pop();
    expect(new TextEncoder().encode(basename).length).toBeLessThanOrEqual(240);
    expect(basename).toMatch(/ \(conflicted copy .+\)\.voo$/);
    expect(basename.startsWith("超长图层名称")).toBe(true);
    expect(candidate).not.toBe(target);
  });

  it("never overwrites an existing conflicted copy on save", async () => {
    const { appB, openedB, docB } = await twoWindowsWithStaleB();
    const fixed = new Date("2026-02-03T04:05:06.007Z");
    const existing = appB.projectIo.conflictedCopyPath(SHARED_PATH, fixed);
    putFile(
      existing,
      encodeVooBinary({
        format: "voo-editor",
        version: 2,
        kind: "design",
        document: {
          version: 2,
          width: 100,
          height: 100,
          nodes: [
            { id: "node-a", kind: "text", name: "Label A", text: "alpha original" },
            { id: "node-b", kind: "text", name: "Label B", text: "beta original" },
          ],
        },
        assets: {},
      }),
    );

    vi.useFakeTimers();
    vi.setSystemTime(fixed);
    let saveB;
    try {
      saveB = await saveFrom(
        appB,
        openedB.pageId,
        docB,
        async () => "copy",
      );
    } finally {
      vi.useRealTimers();
    }

    expect(saveB).toMatchObject({ success: true, conflictCopy: true });
    expect(saveB.filePath).not.toBe(existing);
    expect(saveB.filePath).toMatch(/ \(2\)\.voo$/);
    // The pre-existing copy and the original are untouched.
    expect(storedNode(sharedFiles.get(existing), "node-a").text).toBe(
      "alpha original",
    );
    expect(storedNode(sharedFiles.get(existing), "node-b").text).toBe(
      "beta original",
    );
    expect(storedNode(sharedFiles.get(SHARED_PATH), "node-a").text).toBe(
      "alpha from A",
    );
    // The new copy holds B's version.
    expect(storedNode(sharedFiles.get(saveB.filePath), "node-b").text).toBe(
      "beta from B",
    );
  });

  it("records the fingerprint for a non-.voo open path (SVG)", async () => {
    const svgBytes = seedSvgBytes();
    putFile(SHARED_PATH, svgBytes);
    const app = await createAppInstance();
    await openIn(app, svgBytes, "shape.svg");

    const state = app.storeModule.useDesignStore.getState();
    expect(state.filePath).toBe(SHARED_PATH);
    expect(state.fileFingerprint).toMatch(/^sha256:/);
    expect(state.fileStamp).toBe(
      `${sharedStats.get(SHARED_PATH).mtimeMs}:${svgBytes.length}`,
    );
  });
});
