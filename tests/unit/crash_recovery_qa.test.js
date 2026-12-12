/**
 * Crash-recovery QA: an unsaved edit must survive an ungraceful exit.
 *
 * The process boundary is simulated by keeping the persistent storage layer
 * (a localStorage stand-in) while dropping every module-level cache and the
 * in-memory Zustand store via vi.resetModules(). Nothing runs the normal save
 * or unload cleanup before the "crash", so only the crash draft written by the
 * editor autosave path can bring the edit back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CRASH_PREFIX = "voo.crashDraft.";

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
  clear() {
    this.#entries.clear();
  }
}

let storage;

function crashDraftKeys() {
  return [...Array(storage.length).keys()]
    .map((index) => storage.key(index))
    .filter((key) => key?.startsWith(CRASH_PREFIX));
}

beforeEach(() => {
  storage = new MemoryStorage();
  // The real app persists crash drafts in IndexedDB and falls back to
  // localStorage. Node tests have neither, so provide the fallback.
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  vi.resetModules();
});

afterEach(() => {
  delete globalThis.localStorage;
  vi.resetModules();
});

/** Opens a document, edits a page, and lets the real autosave path persist it. */
async function editAndAutosave({ editId = "qa-crash-rect" } = {}) {
  const { useDesignStore } = await import("../../src/store/design_store.js");
  const { createEditorDraftSaver } = await import(
    "../../src/canvas/components/editor_hooks/editor-autosave.js"
  );
  useDesignStore.getState().newVooProject({ label: "Crash QA" });
  const pageId = useDesignStore.getState().editingNodeId;
  const original = useDesignStore
    .getState()
    .nodes.find((node) => node.id === pageId).data.editorDoc;
  const edited = JSON.parse(JSON.stringify(original));
  edited.nodes.push({
    id: editId,
    type: "rect",
    x: 12,
    y: 24,
    width: 36,
    height: 48,
    fill: "#ff3355",
  });

  const engine = {
    isDirty: () => true,
    serialise: () => edited,
    getDocument: () => edited,
    getRegions: () => [],
    flushTransforms: async () => {},
    flushPaints: async () => {},
    flushMasks: async () => {},
    hasUnpersistedPixels: () => false,
  };
  const errors = [];
  const saver = createEditorDraftSaver({
    getPages: () => [{ nodeId: pageId, engine }],
    persist: (entries) => useDesignStore.getState().saveEditorDrafts(entries),
    onError: (error) => errors.push(error),
    onSaved: () => {},
  });
  await saver.flush();

  expect(errors).toEqual([]);
  return { pageId, editId };
}

/** Drops all in-memory state, then reloads the app modules a fresh process would load. */
async function reloadAfterCrash() {
  vi.resetModules();
  const storeModule = await import("../../src/store/design_store.js");
  const recovery = await import("../../src/shared/crash_recovery.js");
  const prompt = await import(
    "../../src/canvas/components/crash_recovery_prompt.jsx"
  );
  return { storeModule, recovery, prompt };
}

describe("crash recovery QA", () => {
  it("restores an unsaved edit after an ungraceful crash", async () => {
    const { pageId, editId } = await editAndAutosave();

    // The edit reached both the live store and the crash draft before the crash.
    const { useDesignStore } = await import("../../src/store/design_store.js");
    const liveDoc = useDesignStore
      .getState()
      .nodes.find((node) => node.id === pageId).data.editorDoc;
    expect(liveDoc.nodes.some((node) => node.id === editId)).toBe(true);
    expect(crashDraftKeys()).toHaveLength(1);
    expect(crashDraftKeys()[0]).toMatch(new RegExp(`::${pageId}$`));

    const { storeModule, recovery, prompt } = await reloadAfterCrash();
    const draft = await recovery.loadLatestCrashDraft();
    expect(draft?.pageId).toBe(pageId);
    expect(draft.document.nodes.some((node) => node.id === editId)).toBe(true);

    const close = vi.fn();
    await prompt.resolveCrashRecovery(
      draft,
      true,
      storeModule.useDesignStore.getState(),
      close,
    );

    expect(close).toHaveBeenCalledOnce();
    const restored = storeModule.useDesignStore.getState();
    expect(restored.welcomeOpen).toBe(false);
    expect(restored.isDirty).toBe(true);
    const restoredDoc = restored.nodes.find(
      (node) => node.id === restored.editingNodeId,
    ).data.editorDoc;
    expect(restoredDoc.nodes.some((node) => node.id === editId)).toBe(true);
    // Restoring consumes the draft, so the prompt cannot reappear next start.
    expect(await recovery.loadLatestCrashDraft()).toBeNull();
    expect(crashDraftKeys()).toEqual([]);
  });

  it("does not duplicate the crash draft when the recovered document saves again", async () => {
    await editAndAutosave();
    const { storeModule, recovery, prompt } = await reloadAfterCrash();
    const draft = await recovery.loadLatestCrashDraft();
    await prompt.resolveCrashRecovery(
      draft,
      true,
      storeModule.useDesignStore.getState(),
    );
    expect(crashDraftKeys()).toEqual([]);

    const state = storeModule.useDesignStore.getState();
    const restoredPageId = state.editingNodeId;
    const restoredDoc = state.nodes.find(
      (node) => node.id === restoredPageId,
    ).data.editorDoc;
    const editedAgain = JSON.parse(JSON.stringify(restoredDoc));
    editedAgain.nodes.push({
      id: "qa-post-recovery-rect",
      type: "rect",
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
    const entry = [{ nodeId: restoredPageId, editorDoc: editedAgain }];
    await storeModule.useDesignStore.getState().saveEditorDrafts(entry);
    await storeModule.useDesignStore.getState().saveEditorDrafts(entry);

    // Repeated saves for one page overwrite its single draft slot.
    expect(crashDraftKeys()).toHaveLength(1);
    expect(crashDraftKeys()[0]).toMatch(new RegExp(`::${restoredPageId}$`));
    const latest = await recovery.loadLatestCrashDraft();
    expect(latest?.pageId).toBe(restoredPageId);
  });

  it("dismisses the recovery prompt without restoring and clears the draft", async () => {
    const { saveCrashDraft, loadCrashDraft, loadLatestCrashDraft } =
      await import("../../src/shared/crash_recovery.js");
    await saveCrashDraft(
      "qa-dismiss",
      { width: 320, height: 200, nodes: [{ id: "dismiss-me" }] },
      { label: "dismiss.voo" },
    );
    const { useDesignStore } = await import("../../src/store/design_store.js");
    const { resolveCrashRecovery } = await import(
      "../../src/canvas/components/crash_recovery_prompt.jsx"
    );

    const close = vi.fn();
    await resolveCrashRecovery(
      {
        id: "qa-dismiss",
        label: "dismiss.voo",
        document: { width: 320, height: 200, nodes: [] },
      },
      false,
      useDesignStore.getState(),
      close,
    );

    expect(close).toHaveBeenCalledOnce();
    expect(useDesignStore.getState().welcomeOpen).toBe(true);
    expect(useDesignStore.getState().openDocuments).toHaveLength(0);
    expect(await loadCrashDraft("qa-dismiss")).toBeNull();
    expect(await loadLatestCrashDraft()).toBeNull();
  });
});
