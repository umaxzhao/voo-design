/**
 * Trash and restore integrity for workspace documents.
 *
 * A page (single-page .voo) and a project (multi-page .voo) are written to the
 * workspace, moved to trash, restored, and compared field by field. Permanent
 * deletion is checked for both an active and an already-trashed file.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { WebIdbWorkspaceDriver } from "../../src/services/workspace_storage.js";
import trash from "../../electron/workspace-trash.cjs";
import { cleanupStaleSaveTemps } from "../../src/canvas/store/project_io.js";
import {
  clearCrashDraft,
  loadCrashDraft,
  saveCrashDraft,
} from "../../src/shared/crash_recovery.js";
import { restoreFsaFile } from "../../src/services/drivers/fsa-file-operations.js";
import {
  decodeVooBinary,
  encodeVooBinary,
} from "../../src/canvas/store/voo_binary.js";

const PAGE_NAME = "Single Page.voo";
const PROJECT_NAME = "Multi Page Project.voo";

const STYLE_FIELDS = [
  "fill",
  "fills",
  "stroke",
  "strokes",
  "strokeWidth",
  "opacity",
  "blendMode",
  "cornerRadius",
  "fontSize",
  "fontFamily",
  "fontWeight",
  "italic",
  "underline",
  "align",
  "letterSpacing",
  "lineHeight",
];

const styleOf = (node) =>
  Object.fromEntries(STYLE_FIELDS.map((key) => [key, node[key]]));

function pageDocument(canvasId, text, color) {
  return {
    version: 2,
    canvasId,
    width: 640,
    height: 480,
    backgroundColor: "#ffffff",
    nodes: [
      {
        id: `${canvasId}-text`,
        kind: "text",
        name: `${text} label`,
        text,
        x: 10,
        y: 20,
        width: 200,
        height: 30,
        fontSize: 24,
        fontFamily: "Inter",
        fontWeight: 700,
        fill: color,
        opacity: 0.9,
        align: "left",
      },
      {
        id: `${canvasId}-rect`,
        kind: "rect",
        name: "Card",
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        fill: "#ff0000",
        stroke: "#00ff00",
        strokeWidth: 2,
        cornerRadius: 6,
        blendMode: "multiply",
      },
    ],
  };
}

const pageDoc = pageDocument("page-a", "Hello page", "#112233");
const secondPageDoc = pageDocument("page-b", "Second page", "#445566");
const projectDoc = {
  ...pageDoc,
  canvasId: "project",
  pages: [
    { id: "p1", label: "Page 1", canvasType: "design", sceneDoc: pageDoc },
    { id: "p2", label: "Page 2", canvasType: "design", sceneDoc: secondPageDoc },
  ],
  editingNodeId: "p1",
};

const envelope = (document) => ({
  format: "voo-editor",
  version: 2,
  kind: "design",
  document,
  assets: {},
});

const bytesFor = (document) => encodeVooBinary(envelope(document));

/** Every node list a document carries: the page itself and each sub-page. */
function nodeLists(document) {
  const lists = [];
  if (Array.isArray(document?.nodes)) lists.push(document.nodes);
  for (const page of document?.pages ?? []) {
    const scene = page?.sceneDoc ?? page?.document;
    if (Array.isArray(scene?.nodes)) lists.push(scene.nodes);
  }
  return lists;
}

function expectSameDocument(before, after) {
  // Whole-document equality already covers count, ids, names, text and styles.
  expect(after).toEqual(before);
  const beforeLists = nodeLists(before);
  const afterLists = nodeLists(after);
  expect(afterLists).toHaveLength(beforeLists.length);
  beforeLists.forEach((nodes, index) => {
    const restored = afterLists[index];
    expect(restored).toHaveLength(nodes.length);
    expect(restored.map((node) => node.id)).toEqual(nodes.map((node) => node.id));
    for (const node of nodes) {
      const next = restored.find((item) => item.id === node.id);
      expect(next, `restored node ${node.id}`).toBeDefined();
      expect(next.name).toBe(node.name);
      expect(next.text).toBe(node.text);
      expect(styleOf(next)).toEqual(styleOf(node));
    }
  });
}

describe("trash and restore integrity", () => {
  let driver;

  beforeEach(async () => {
    driver = new WebIdbWorkspaceDriver();
    await driver.init();
  });

  it("trashes and restores a page and a project without changing content", async () => {
    const pageBytes = bytesFor(pageDoc);
    const projectBytes = bytesFor(projectDoc);
    await driver.writeFileBytes(PAGE_NAME, pageBytes);
    await driver.writeFileBytes(PROJECT_NAME, projectBytes);

    const pageBefore = decodeVooBinary(await driver.readFileBytes(PAGE_NAME));
    const projectBefore = decodeVooBinary(
      await driver.readFileBytes(PROJECT_NAME),
    );

    for (const name of [PAGE_NAME, PROJECT_NAME]) {
      expect(await driver.moveToTrash(name)).toMatchObject({ ok: true });
    }
    expect(await driver.scanFiles()).toHaveLength(0);
    expect(
      (await driver.scanFiles({ trashOnly: true }))
        .map((file) => file.name)
        .sort(),
    ).toEqual([PROJECT_NAME, PAGE_NAME].sort());

    for (const name of [PAGE_NAME, PROJECT_NAME]) {
      expect(await driver.restoreFromTrash(name)).toMatchObject({ ok: true });
    }

    expect(
      (await driver.scanFiles()).map((file) => file.name).sort(),
    ).toEqual([PROJECT_NAME, PAGE_NAME].sort());
    // Restoring removes the trash entries.
    expect(await driver.scanFiles({ trashOnly: true })).toEqual([]);

    expect(new Uint8Array(await driver.readFileBytes(PAGE_NAME))).toEqual(
      new Uint8Array(pageBytes),
    );
    expect(new Uint8Array(await driver.readFileBytes(PROJECT_NAME))).toEqual(
      new Uint8Array(projectBytes),
    );
    expectSameDocument(
      pageBefore,
      decodeVooBinary(await driver.readFileBytes(PAGE_NAME)),
    );
    expectSameDocument(
      projectBefore,
      decodeVooBinary(await driver.readFileBytes(PROJECT_NAME)),
    );
  });

  it("refuses to restore over a recreated file and keeps both copies", async () => {
    const original = bytesFor(pageDoc);
    const recreated = bytesFor(projectDoc);
    await driver.writeFileBytes("Collision.voo", original);
    expect(await driver.moveToTrash("Collision.voo")).toMatchObject({ ok: true });
    await driver.writeFileBytes("Collision.voo", recreated);

    const result = await driver.restoreFromTrash("Collision.voo");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/already exists/i);
    // The recreated file is untouched and the trashed copy is still listed.
    expect(
      new Uint8Array(await driver.readFileBytes("Collision.voo")),
    ).toEqual(new Uint8Array(recreated));
    expect(
      (await driver.scanFiles({ trashOnly: true })).map((file) => file.name),
    ).toEqual(["Collision.voo"]);

    // Once the name is free the old copy restores with its original bytes.
    expect(await driver.renameFile("Collision.voo", "Recreated.voo")).toMatchObject({
      ok: true,
    });
    expect(await driver.restoreFromTrash("Collision.voo")).toMatchObject({
      ok: true,
    });
    expect(
      new Uint8Array(await driver.readFileBytes("Collision.voo")),
    ).toEqual(new Uint8Array(original));
    expect(
      new Uint8Array(await driver.readFileBytes("Recreated.voo")),
    ).toEqual(new Uint8Array(recreated));
  });

  it("permanently deletes active and trashed files", async () => {
    await driver.writeFileBytes("Active.voo", bytesFor(pageDoc));
    await driver.writeFileBytes("Trashed.voo", bytesFor(projectDoc));
    expect(await driver.moveToTrash("Trashed.voo")).toMatchObject({ ok: true });

    expect(await driver.deletePermanently("Active.voo")).toMatchObject({
      ok: true,
    });
    expect(await driver.deletePermanently("Trashed.voo")).toMatchObject({
      ok: true,
    });

    expect(await driver.scanFiles()).toEqual([]);
    expect(await driver.scanFiles({ trashOnly: true })).toEqual([]);
    await expect(driver.readFileBytes("Active.voo")).rejects.toThrow(
      /not found/i,
    );
    await expect(driver.readFileBytes("Trashed.voo")).rejects.toThrow(
      /not found/i,
    );
  });
});

const nodeRequire = createRequire(import.meta.url);

/** A fresh trash module instance, as if the app had restarted. */
function loadFreshTrashModule() {
  const id = nodeRequire.resolve("../../electron/workspace-trash.cjs");
  delete nodeRequire.cache[id];
  return nodeRequire(id);
}

describe("desktop workspace trash", () => {
  let sandbox;
  let root;

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "voo-trash-integrity-"));
    root = path.join(sandbox, "workspace");
    fs.mkdirSync(root);
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it("restores a page and a project byte-identically and deletes permanently", async () => {
    const pagePath = path.join(root, PAGE_NAME);
    const projectPath = path.join(root, PROJECT_NAME);
    const pageBytes = bytesFor(pageDoc);
    const projectBytes = bytesFor(projectDoc);
    fs.writeFileSync(pagePath, pageBytes);
    fs.writeFileSync(projectPath, projectBytes);
    const pageBefore = decodeVooBinary(new Uint8Array(fs.readFileSync(pagePath)));
    const projectBefore = decodeVooBinary(
      new Uint8Array(fs.readFileSync(projectPath)),
    );

    for (const file of [pagePath, projectPath]) {
      expect(await trash.moveToTrash(file, root)).toMatchObject({ ok: true });
    }
    expect(fs.existsSync(pagePath)).toBe(false);
    expect(fs.existsSync(projectPath)).toBe(false);
    expect(trash.listTrash(root)).toHaveLength(2);

    for (const file of [pagePath, projectPath]) {
      expect(await trash.restoreFromTrash(file, root)).toMatchObject({
        ok: true,
      });
    }
    expect(trash.listTrash(root)).toEqual([]);
    expect(
      new Uint8Array(fs.readFileSync(pagePath)),
    ).toEqual(new Uint8Array(pageBytes));
    expect(
      new Uint8Array(fs.readFileSync(projectPath)),
    ).toEqual(new Uint8Array(projectBytes));
    expectSameDocument(
      pageBefore,
      decodeVooBinary(new Uint8Array(fs.readFileSync(pagePath))),
    );
    expectSameDocument(
      projectBefore,
      decodeVooBinary(new Uint8Array(fs.readFileSync(projectPath))),
    );

    expect(await trash.deletePermanently(projectPath, root)).toMatchObject({
      ok: true,
    });
    expect(fs.existsSync(projectPath)).toBe(false);
    expect(fs.existsSync(pagePath)).toBe(true);
  });

  it("keeps a trashed project listed across a restart and restores its content", async () => {
    const projectPath = path.join(root, PROJECT_NAME);
    const projectBytes = bytesFor(projectDoc);
    fs.writeFileSync(projectPath, projectBytes);
    const before = decodeVooBinary(new Uint8Array(fs.readFileSync(projectPath)));
    expect(await trash.moveToTrash(projectPath, root)).toMatchObject({
      ok: true,
    });
    expect(trash.listTrash(root)).toHaveLength(1);

    // Restart: a fresh module instance reads only what persisted on disk.
    const freshTrash = loadFreshTrashModule();
    const listed = freshTrash.listTrash(root);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      name: PROJECT_NAME,
      trashed: true,
    });

    expect(await freshTrash.restoreFromTrash(projectPath, root)).toMatchObject({
      ok: true,
    });
    expect(freshTrash.listTrash(root)).toEqual([]);
    expect(new Uint8Array(fs.readFileSync(projectPath))).toEqual(
      new Uint8Array(projectBytes),
    );
    expectSameDocument(
      before,
      decodeVooBinary(new Uint8Array(fs.readFileSync(projectPath))),
    );
  });

  it("keeps the trash list when crash drafts and stale temp files are cleaned", async () => {
    const projectPath = path.join(root, PROJECT_NAME);
    const projectBytes = bytesFor(projectDoc);
    fs.writeFileSync(projectPath, projectBytes);
    expect(await trash.moveToTrash(projectPath, root)).toMatchObject({
      ok: true,
    });

    // A stale save temp beside a still-open document...
    const openPath = path.join(root, "Open.voo");
    fs.writeFileSync(openPath, bytesFor(pageDoc));
    const orphan = `${openPath}.1000-orphan.tmp`;
    fs.writeFileSync(orphan, "orphan");
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    fs.utimesSync(orphan, old, old);
    expect(
      await cleanupStaleSaveTemps({
        targetPath: openPath,
        listDir: async (dir) => fs.readdirSync(dir),
        statFile: async (file) => {
          const stat = fs.statSync(file);
          return { mtimeMs: stat.mtimeMs, size: stat.size };
        },
        deleteFile: async (file) => fs.rmSync(file, { force: true }),
      }),
    ).toEqual([orphan]);

    // ...and a crash draft that gets consumed and cleared.
    const storage = new Map();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        get length() {
          return storage.size;
        },
        key: (index) => [...storage.keys()][index] ?? null,
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, String(value)),
        removeItem: (key) => storage.delete(key),
      },
      configurable: true,
    });
    try {
      await saveCrashDraft("page-cleanup", pageDoc, { label: "Open.voo" });
      expect(await loadCrashDraft("page-cleanup")).not.toBeNull();
      await clearCrashDraft("page-cleanup");
      expect(await loadCrashDraft("page-cleanup")).toBeNull();
    } finally {
      delete globalThis.localStorage;
    }

    // The trash entry is untouched and still restores.
    expect(trash.listTrash(root)).toHaveLength(1);
    expect(await trash.restoreFromTrash(projectPath, root)).toMatchObject({
      ok: true,
    });
    expect(trash.listTrash(root)).toEqual([]);
    expect(new Uint8Array(fs.readFileSync(projectPath))).toEqual(
      new Uint8Array(projectBytes),
    );
  });

  it("refuses to restore over a recreated file", async () => {
    const file = path.join(root, "Collision.voo");
    const original = bytesFor(pageDoc);
    const recreated = bytesFor(projectDoc);
    fs.writeFileSync(file, original);
    expect(await trash.moveToTrash(file, root)).toMatchObject({ ok: true });
    fs.writeFileSync(file, recreated);

    const result = await trash.restoreFromTrash(file, root);

    expect(result).toMatchObject({ ok: false, error: "already_exists" });
    expect(new Uint8Array(fs.readFileSync(file))).toEqual(
      new Uint8Array(recreated),
    );
    expect(trash.listTrash(root)).toHaveLength(1);
  });
});

describe("FSA restore collision", () => {
  it("refuses to restore over a recreated file", async () => {
    const active = new Map([
      ["Doc.voo", new Uint8Array(bytesFor(pageDoc))],
    ]);
    const trashed = new Map([
      ["Doc.voo", new Uint8Array(bytesFor(projectDoc))],
    ]);
    const handleFor = (map, name) => ({
      getFile: async () => ({
        arrayBuffer: async () => map.get(name).slice().buffer,
      }),
      createWritable: async () => ({
        write: async (bytes) => {
          map.set(name, new Uint8Array(bytes));
        },
        close: async () => {},
      }),
    });
    const driver = {
      dirHandle: {
        getFileHandle: async (name, options = {}) => {
          if (active.has(name)) return handleFor(active, name);
          if (options.create) {
            active.set(name, new Uint8Array());
            return handleFor(active, name);
          }
          throw Object.assign(new Error("not found"), {
            name: "NotFoundError",
          });
        },
      },
      _verifyPermission: async () => true,
      _getTrashDir: async () => ({
        getFileHandle: async (name) => handleFor(trashed, name),
        removeEntry: async (name) => trashed.delete(name),
      }),
      _setMeta: () => {},
      _emitChange: () => {},
    };
    const activeBefore = new Uint8Array(active.get("Doc.voo"));

    const result = await restoreFsaFile(driver, "Doc.voo");

    expect(result).toMatchObject({ ok: false, error: "already_exists" });
    expect(new Uint8Array(active.get("Doc.voo"))).toEqual(activeBefore);
    expect(trashed.has("Doc.voo")).toBe(true);
  });
});
