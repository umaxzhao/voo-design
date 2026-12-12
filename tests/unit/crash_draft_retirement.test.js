import { beforeEach, describe, expect, it } from "vitest";
import {
  draftRevision,
  listCrashDrafts,
  retireCrashDrafts,
  saveCrashDraft,
} from "../../src/shared/crash_recovery.js";

function installLocalStorage() {
  const values = new Map();
  globalThis.localStorage = {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(key); },
    clear() { values.clear(); },
  };
  return values;
}

const page = (label) => ({ version: 1, width: 100, height: 100, nodes: [{ id: label }] });

describe("crash draft retirement", () => {
  beforeEach(() => installLocalStorage());

  it("hashes equal documents equally regardless of key order", () => {
    expect(draftRevision({ a: 1, b: [2, 3] })).toBe(draftRevision({ b: [2, 3], a: 1 }));
    expect(draftRevision({ a: 1 })).not.toBe(draftRevision({ a: 2 }));
  });

  it("keeps identical page ids from different documents separate", async () => {
    const docA = page("a");
    const docB = page("b");
    await saveCrashDraft("page-1", docA, { documentId: "doc-a", revision: draftRevision(docA) });
    await saveCrashDraft("page-1", docB, { documentId: "doc-b", revision: draftRevision(docB) });

    const drafts = (await listCrashDrafts()).filter((draft) => draft.pageId === "page-1");
    expect(drafts.map((draft) => draft.documentId).sort()).toEqual(["doc-a", "doc-b"]);
  });

  it("retires only the exact saved revision and preserves newer edits", async () => {
    const saved = page("saved");
    const newer = page("newer");
    await saveCrashDraft("page-1", saved, { documentId: "doc-a", revision: draftRevision(saved) });
    await saveCrashDraft("page-1", newer, { documentId: "doc-a", revision: draftRevision(newer) });

    const retired = await retireCrashDrafts({
      documentId: "doc-a",
      pages: [{ pageId: "page-1", revision: draftRevision(saved) }],
    });

    expect(retired).toEqual([]);
    const drafts = (await listCrashDrafts()).filter((draft) => draft.documentId === "doc-a");
    expect(drafts).toHaveLength(1);
    expect(drafts[0].document).toEqual(newer);
  });

  it("blocks a late write of an already saved revision", async () => {
    const saved = page("saved");
    const revision = draftRevision(saved);
    await saveCrashDraft("page-1", saved, { documentId: "doc-a", revision });
    await retireCrashDrafts({ documentId: "doc-a", pages: [{ pageId: "page-1", revision }] });

    expect(await saveCrashDraft("page-1", saved, { documentId: "doc-a", revision })).toBe(false);
    const drafts = (await listCrashDrafts()).filter((draft) => draft.documentId === "doc-a");
    expect(drafts).toEqual([]);

    const newer = page("newer");
    expect(await saveCrashDraft("page-1", newer, {
      documentId: "doc-a",
      revision: draftRevision(newer),
    })).toBe(true);
  });

  it("preserves legacy drafts that have no document identity", async () => {
    const legacy = { id: "legacy-page", savedAt: 1, label: "Legacy", document: page("legacy") };
    localStorage.setItem("voo.crashDraft.legacy-page", JSON.stringify(legacy));

    await retireCrashDrafts({
      documentId: "doc-a",
      pages: [{ pageId: "legacy-page", revision: draftRevision(legacy.document) }],
    });

    const drafts = (await listCrashDrafts()).filter((draft) => draft.id === "legacy-page");
    expect(drafts).toHaveLength(1);
  });

  it("retires the saved page draft through the store after a durable save", async () => {
    const { useDesignStore } = await import("../../src/store/design_store.js");
    const saved = page("saved-page");
    await saveCrashDraft("page-1", saved, {
      documentId: "doc-store",
      revision: draftRevision(saved),
    });
    useDesignStore.setState({ documentKey: "doc-store" });

    const retired = await useDesignStore.getState().retireSavedEditorDrafts([
      { id: "page-1", sceneDoc: saved },
    ]);

    expect(retired).toHaveLength(1);
    const drafts = (await listCrashDrafts()).filter((draft) => draft.documentId === "doc-store");
    expect(drafts).toEqual([]);
  });
});
