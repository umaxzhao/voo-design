import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { autoSaveVooProject } from "../../src/canvas/store/project_io.js";
import { decodeVooBinary } from "../../src/canvas/store/voo_binary.js";

let root;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "voo-autosave-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function diskWorkspace(dir) {
  return {
    scanFiles: async () => {
      const names = await readdir(dir).catch(() => []);
      return names.map((name) => ({
        id: name,
        name,
        path: join(dir, name),
        folder: null,
      }));
    },
    readFileBytes: async (id) => new Uint8Array(await readFile(id, null)),
    writeFileBytes: async (name, bytes, options = {}) => {
      const folder = options.folder ?? null;
      const targetDir = folder ? join(dir, folder) : dir;
      await mkdir(targetDir, { recursive: true });
      let finalName = name;
      if (!options.overwrite && existsSync(join(targetDir, finalName))) {
        const stem = name.replace(/\.voo$/i, "");
        for (let index = 2; index < 100; index++) {
          const candidate = `${stem} (${index}).voo`;
          if (!existsSync(join(targetDir, candidate))) {
            finalName = candidate;
            break;
          }
        }
      }
      const target = join(targetDir, finalName);
      await writeFile(target, bytes);
      const info = await stat(target);
      return {
        ok: true,
        id: folder ? `${folder}/${finalName}` : finalName,
        name: finalName,
        path: target,
        folder,
        size: info.size,
        updatedAt: info.mtimeMs,
      };
    },
  };
}

function page(id, label) {
  return {
    id,
    type: "imageEditor",
    data: {
      label,
      canvasType: "design",
      editorDoc: {
        version: 1,
        width: 100,
        height: 80,
        nodes: [{ id: `${id}-rect`, type: "rect", x: 1, y: 2, width: 3, height: 4 }],
      },
    },
  };
}

function createStore(nodes, overrides = {}) {
  const state = {
    nodes,
    editingNodeId: nodes[0].id,
    fileName: "Design.voo",
    filePath: null,
    fileFingerprint: null,
    fileStamp: null,
    documentKey: "doc-a",
    setFilePath: (value) => { state.filePath = value; },
    setFileName: (value) => { state.fileName = value; },
    setFileFingerprint: (value) => { state.fileFingerprint = value; },
    setFileStamp: (value) => { state.fileStamp = value; },
    setIsDirty: () => {},
    retireSavedEditorDrafts: async () => [],
    ...overrides,
  };
  return state;
}

describe("automatic project save on disk", () => {
  it("writes a real multi-page project, then reloads it after a restart", async () => {
    await writeFile(join(root, "Design.voo"), new Uint8Array([1, 2, 3]));
    const workspace = diskWorkspace(root);
    const store = createStore([page("page-1", "Cover"), page("page-2", "Detail")]);

    const result = await autoSaveVooProject({ store, workspace });

    expect(result.fileName).toBe("Design (2).voo");
    const onDisk = new Uint8Array(await readFile(join(root, "Design (2).voo")));
    const reopened = decodeVooBinary(onDisk);
    expect(reopened.document.pages.map((entry) => entry.label)).toEqual(["Cover", "Detail"]);
    expect(reopened.document.pages.map((entry) => entry.id)).toEqual(["page-1", "page-2"]);

    // A fresh process only has the file on disk.
    const afterRestart = decodeVooBinary(new Uint8Array(await readFile(join(root, "Design (2).voo"))));
    expect(afterRestart.document.pages[1].sceneDoc.nodes[0].id).toBe("page-2-rect");
  });

  it("does not overwrite a file changed outside the editor", async () => {
    const workspace = diskWorkspace(root);
    const store = createStore([page("page-1", "Design")]);
    await autoSaveVooProject({ store, workspace });
    await writeFile(join(root, "Design.voo"), new Uint8Array([7, 7, 7]));

    const result = await autoSaveVooProject({ store, workspace });

    expect(result.conflictCopy).toBe(true);
    expect(new Uint8Array(await readFile(join(root, "Design.voo")))).toEqual(new Uint8Array([7, 7, 7]));
    // The copy holds the editor's project, not the external bytes.
    const copy = decodeVooBinary(new Uint8Array(await readFile(join(root, "Design (2).voo"))));
    expect(copy.document.pages[0].label).toBe("Design");
  });
});
