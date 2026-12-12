import { describe, expect, it, vi } from "vitest";
import { autoSaveVooProject, bytesFingerprint } from "../../src/canvas/store/project_io.js";
import { dirtyBecameTrue } from "../../src/canvas/components/editor_hooks/use_project_autosave.js";

const pageDoc = () => ({
  version: 1,
  width: 120,
  height: 80,
  nodes: [{ id: "rect-1", type: "rect", x: 1, y: 2, width: 3, height: 4 }],
});

function createStore(overrides = {}) {
  const state = {
    nodes: [{
      id: "page-1",
      type: "imageEditor",
      data: { label: "Design", canvasType: "design", editorDoc: pageDoc() },
    }],
    editingNodeId: "page-1",
    fileName: "Design.voo",
    filePath: null,
    fileFingerprint: null,
    fileStamp: null,
    documentKey: "doc-a",
    setFilePath: vi.fn((value) => { state.filePath = value; }),
    setFileName: vi.fn((value) => { state.fileName = value; }),
    setFileFingerprint: vi.fn((value) => { state.fileFingerprint = value; }),
    setFileStamp: vi.fn((value) => { state.fileStamp = value; }),
    setIsDirty: vi.fn(),
    retireSavedEditorDrafts: vi.fn(async () => ["draft-1"]),
    ...overrides,
  };
  return state;
}

function createWorkspace(initialFiles = []) {
  const files = initialFiles.map((file) => ({ ...file }));
  const bytesById = new Map();
  const workspace = {
    files,
    scanFiles: vi.fn(async () => files.map((file) => ({ ...file }))),
    readFileBytes: vi.fn(async (id) => {
      const file = files.find((entry) => entry.id === id || entry.path === id);
      return bytesById.get(file?.id ?? id);
    }),
    writeFileBytes: vi.fn(async (name, bytes, options = {}) => {
      const folder = options.folder ?? null;
      const id = folder ? `${folder}/${name}` : name;
      if (!options.overwrite && files.some((file) => file.id === id)) {
        const stem = name.replace(/\.voo$/i, "");
        name = `${stem} (2).voo`;
      }
      const file = {
        id: folder ? `${folder}/${name}` : name,
        name,
        path: `/workspace/${folder ? `${folder}/` : ""}${name}`,
        folder,
        size: bytes.length,
        updatedAt: 1,
      };
      const index = files.findIndex((entry) => entry.id === file.id);
      if (index >= 0) files[index] = file;
      else files.push(file);
      bytesById.set(file.id, new Uint8Array(bytes));
      return { ok: true, ...file };
    }),
    setBytes(id, bytes) { bytesById.set(id, new Uint8Array(bytes)); },
  };
  return workspace;
}

describe("automatic project save", () => {
  it("uses a collision-safe name for a new document", async () => {
    const workspace = createWorkspace([{ id: "Design.voo", name: "Design.voo", folder: null }]);
    const store = createStore();

    const result = await autoSaveVooProject({ store, workspace });

    expect(result.success).toBe(true);
    expect(workspace.writeFileBytes).toHaveBeenCalledWith(
      "Design (2).voo",
      expect.any(Uint8Array),
      expect.objectContaining({ overwrite: false }),
    );
    expect(store.setFileName).toHaveBeenCalledWith("Design (2).voo");
    expect(store.setIsDirty).toHaveBeenCalledWith(false);
    expect(store.retireSavedEditorDrafts).toHaveBeenCalledOnce();
  });

  it("overwrites the same file only while its bytes still match", async () => {
    const workspace = createWorkspace();
    const store = createStore();
    await autoSaveVooProject({ store, workspace });
    const saved = workspace.files[0];
    // Re-run with the fingerprint of the bytes now on disk and a real edit.
    store.fileFingerprint = await bytesFingerprint(workspace.writeFileBytes.mock.calls.at(-1)[1]);
    store.nodes[0].data.editorDoc.nodes[0].width = 9;
    workspace.writeFileBytes.mockClear();

    await autoSaveVooProject({ store, workspace });

    expect(workspace.writeFileBytes).toHaveBeenCalledWith(
      saved.name,
      expect.any(Uint8Array),
      expect.objectContaining({ overwrite: true }),
    );
  });

  it("does not write again when the document already matches the file", async () => {
    const workspace = createWorkspace();
    const store = createStore();
    await autoSaveVooProject({ store, workspace });
    store.fileFingerprint = await bytesFingerprint(workspace.writeFileBytes.mock.calls.at(-1)[1]);
    workspace.writeFileBytes.mockClear();

    const result = await autoSaveVooProject({ store, workspace });

    expect(result.unchanged).toBe(true);
    expect(workspace.writeFileBytes).not.toHaveBeenCalled();
    // No duplicate file was created for an unchanged document.
    expect(workspace.files).toHaveLength(1);
    expect(store.setIsDirty).toHaveBeenCalledWith(false);
  });

  it("writes a copy instead of overwriting an external change", async () => {
    const workspace = createWorkspace();
    const store = createStore();
    await autoSaveVooProject({ store, workspace });
    const saved = workspace.files[0];
    workspace.setBytes(saved.id, new Uint8Array([9, 9, 9]));
    store.fileFingerprint = "sha256:stale:1";
    workspace.writeFileBytes.mockClear();

    const result = await autoSaveVooProject({ store, workspace });

    expect(result.conflictCopy).toBe(true);
    expect(workspace.writeFileBytes).toHaveBeenCalledWith(
      "Design (2).voo",
      expect.any(Uint8Array),
      expect.objectContaining({ overwrite: false }),
    );
  });

  it("keeps the dirty flag when an edit lands during the write", async () => {
    const workspace = createWorkspace();
    const store = createStore();
    let current = true;
    workspace.writeFileBytes.mockImplementationOnce(async () => {
      current = false;
      return { ok: true, id: "Design.voo", name: "Design.voo", folder: null };
    });

    const result = await autoSaveVooProject({ store, workspace, isCurrent: () => current });

    expect(result.stale).toBe(true);
    expect(store.setIsDirty).not.toHaveBeenCalledWith(false);
  });

  it("keeps the document dirty and retires nothing when the write fails", async () => {
    const workspace = createWorkspace();
    workspace.writeFileBytes.mockResolvedValueOnce({ ok: false, error: "disk_full" });
    const store = createStore();

    await expect(autoSaveVooProject({ store, workspace })).rejects.toThrow("disk_full");
    expect(store.setIsDirty).not.toHaveBeenCalledWith(false);
    expect(store.retireSavedEditorDrafts).not.toHaveBeenCalled();
  });
});

describe("FSA workspace writes", () => {
  it("writes into the requested project folder", async () => {
    const { writeFsaFile } = await import("../../src/services/drivers/fsa-file-operations.js");
    const written = new Map();
    const fileHandle = (name) => ({
      createWritable: async () => ({
        write: async (bytes) => written.set(name, bytes),
        close: async () => {},
      }),
      getFile: async () => ({ size: 3, lastModified: 7 }),
    });
    const rootDir = { getFileHandle: vi.fn() };
    const projectDir = {
      getFileHandle: vi.fn(async (name) => fileHandle(name)),
    };
    const driver = {
      dirHandle: rootDir,
      _verifyPermission: vi.fn(async () => true),
      _getProjectDir: vi.fn(async (folder) => (folder === "Projects" ? projectDir : rootDir)),
      _setMeta: vi.fn(),
      _emitChange: vi.fn(),
    };

    const result = await writeFsaFile(driver, "Design.voo", new Uint8Array([1, 2, 3]), {
      folder: "Projects",
      category: "design",
    });

    expect(rootDir.getFileHandle).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, id: "Projects/Design.voo", folder: "Projects" });
    expect(written.get("Design.voo")).toEqual(new Uint8Array([1, 2, 3]));
    expect(driver._setMeta).toHaveBeenCalledWith("Projects/Design.voo", expect.anything());
  });

  it("refuses to fall back to the workspace root when the folder is missing", async () => {
    const { writeFsaFile } = await import("../../src/services/drivers/fsa-file-operations.js");
    const driver = {
      dirHandle: { getFileHandle: vi.fn() },
      _verifyPermission: vi.fn(async () => true),
      _getProjectDir: vi.fn(async () => null),
      _setMeta: vi.fn(),
      _emitChange: vi.fn(),
    };

    const result = await writeFsaFile(driver, "Design.voo", new Uint8Array([1]), { folder: "Gone" });

    expect(result).toEqual({ ok: false, error: "folder_not_found" });
    expect(driver.dirHandle.getFileHandle).not.toHaveBeenCalled();
  });
});

describe("automatic project save read shapes", () => {
  it("reads a { ok, bytes } envelope from the desktop bridge", async () => {
    const workspace = createWorkspace();
    const store = createStore();
    await autoSaveVooProject({ store, workspace });
    const saved = workspace.files[0];
    const bytes = workspace.writeFileBytes.mock.calls.at(-1)[1];
    workspace.readFileBytes.mockResolvedValue({ ok: true, bytes });
    store.fileFingerprint = await bytesFingerprint(bytes);
    store.nodes[0].data.editorDoc.nodes[0].width = 9;
    workspace.writeFileBytes.mockClear();

    await autoSaveVooProject({ store, workspace });

    expect(workspace.writeFileBytes).toHaveBeenCalledWith(
      saved.name,
      expect.any(Uint8Array),
      expect.objectContaining({ overwrite: true }),
    );
  });
});

describe("presentation-only edits", () => {
  it("schedules from the store when the document becomes dirty without an engine", () => {
    // Page name, order, notes or background only touch the store.
    expect(dirtyBecameTrue({ isDirty: true }, { isDirty: false })).toBe(true);
    expect(dirtyBecameTrue({ isDirty: true }, { isDirty: true })).toBe(false);
    expect(dirtyBecameTrue({ isDirty: false }, { isDirty: true })).toBe(false);
    expect(dirtyBecameTrue({}, undefined)).toBe(false);
  });
});
