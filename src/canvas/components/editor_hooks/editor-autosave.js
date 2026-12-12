import { getCanvasType } from "../../editor/canvas-composition-model.js";

/** Flush asset writes without flattening the scene or changing selection. */
export async function flushEditorPendingWrites(
  engine,
  { commitSelection = false } = {},
) {
  if (commitSelection && engine.getSelectionTransform?.()) {
    await engine.applySelectionTransform?.();
  }
  await engine.flushTransforms?.();
  await engine.flushPaints?.();
  await engine.flushMasks?.();
  // Paint/mask queues intentionally survive storage errors. Resolution alone
  // is not proof that their in-memory bytes have reached persistent storage.
  if (engine.hasUnpersistedPixels?.())
    throw new Error("EDITOR_PIXEL_SAVE_FAILED");
}

export const EDITOR_AUTOSAVE_DELAY_MS = 600;

/** Drafts share one debounced queue; 3D uses the already mounted editor renderer. */
export function createEditorDraftSaver({
  getPages,
  persist,
  onError,
  onSaved,
  schedule = setTimeout,
  cancel = clearTimeout,
}) {
  const saved = new Map();
  const savedSources = new Map();
  // Signatures are expensive (a full page serialisation), so keep the last one
  // per page and reuse it while the document and regions are unchanged.
  const reads = new Map();
  let timer = null;
  let pending = null;
  let disposed = false;

  function regionsKey(regions) {
    return regions.length ? JSON.stringify(regions) : "";
  }

  function readPage(page) {
    const engine = page.engine;
    if (engine) {
      if (!engine.isDirty() && !saved.has(page.nodeId)) return null;
    } else if (!page.snapshot?.dirty && !saved.has(page.nodeId)) {
      return null;
    }
    const doc = engine?.getDocument?.() ?? page.snapshot?.doc;
    // Without a document reference there is no safe cache key: the engine may
    // expose a new document through serialise() alone.
    const cacheable = doc !== undefined;
    const cached = cacheable ? reads.get(page.nodeId) : null;
    let regions = null;
    if (cached && cached.doc === doc) {
      regions = engine
        ? engine.getRegions?.() ?? []
        : page.snapshot.regions ?? [];
      if (cached.regions === regionsKey(regions)) {
        return { entry: cached.entry, signature: cached.signature };
      }
    }
    const entry = {
      nodeId: page.nodeId,
      editorDoc: engine ? engine.serialise() : page.snapshot.doc,
      regions:
        regions ??
        (engine ? engine.getRegions?.() ?? [] : page.snapshot.regions ?? []),
    };
    const signature = JSON.stringify(entry);
    if (cacheable) {
      reads.set(page.nodeId, {
        doc,
        regions: regionsKey(entry.regions),
        entry,
        signature,
      });
    }
    return { entry, signature };
  }

  async function save() {
    const entries = [];
    const written = [];
    const signatures = new Map();
    const sources = new Map();
    for (const page of getPages()) {
      if (page.engine) await flushEditorPendingWrites(page.engine);
      const read = readPage(page);
      if (!read) continue;
      const { entry, signature } = read;
      sources.set(
        page.nodeId,
        page.engine?.getDocument?.() ?? page.snapshot?.doc,
      );
      if (saved.get(page.nodeId) === signature) continue;
      entries.push(entry);
      written.push(page);
      signatures.set(page.nodeId, signature);
    }
    if (entries.length) await persist(entries);
    for (const [id, signature] of signatures) saved.set(id, signature);
    for (const [id, source] of sources) savedSources.set(id, source);
    // Tell the caller whether the write is still current: an edit made while
    // persist() was in flight must keep the dirty indicator on. Only a fully
    // durable page may drop its dirty baseline.
    const hasNewerChanges = entries.length > 0 && hasChangedDocument();
    if (!hasNewerChanges) {
      for (const page of written) page.engine?.markApplied?.();
    }
    if (entries.length && !disposed) onSaved?.(hasNewerChanges);
  }

  function scheduleSave() {
    if (disposed || timer !== null || pending) return;
    timer = schedule(() => {
      timer = null;
      void flush().catch((error) => {
        if (!disposed) onError(error);
      });
    }, EDITOR_AUTOSAVE_DELAY_MS);
  }

  function hasChangedDocument() {
    return getPages().some((page) => {
      const read = readPage(page);
      return read && saved.get(page.nodeId) !== read.signature;
    });
  }

  function needsSave() {
    return getPages().some((page) => {
      if (page.engine?.hasUnpersistedPixels?.()) return true;
      const source = page.engine?.getDocument?.() ?? page.snapshot?.doc;
      if (source && savedSources.get(page.nodeId) === source) return false;
      return (
        saved.has(page.nodeId) ||
        (page.engine ? page.engine.isDirty() : page.snapshot?.dirty)
      );
    });
  }

  function flush() {
    if (timer !== null) cancel(timer);
    timer = null;
    const work = (pending ?? Promise.resolve()).then(save);
    pending = work;
    // Clearing both outcomes lets a failed write be retried without poisoning
    // the next request. The caller still receives the original rejection.
    void work.then(
      () => {
        if (pending !== work) return;
        pending = null;
        if (hasChangedDocument()) scheduleSave();
      },
      () => {
        if (pending === work) pending = null;
      },
    );
    return work;
  }

  return {
    flush,
    needsSave,
    wait: () => pending,
    schedule: scheduleSave,
    resume: () => {
      disposed = false;
    },
    hasUnsaved() {
      // Undo/redo can match the last acknowledged document while a different
      // snapshot is still being written. Unload must wait for that queue, not
      // just compare the current document with an earlier acknowledgement.
      if (pending) return true;
      return getPages().some((page) => {
        if (
          page.engine?.hasUnpersistedPixels?.() ||
          page.engine?.getSelectionTransform?.()
        )
          return true;
        const read = readPage(page);
        return read && saved.get(page.nodeId) !== read.signature;
      });
    },
    dispose() {
      disposed = true;
      if (timer !== null) cancel(timer);
      timer = null;
    },
  };
}
