/**
 * Draft copies of unsaved documents.
 *
 * An unsaved document (no file path) is mirrored to the local draft store a
 * short while after its last change, so it can be reopened from Recents. The
 * workspace is never written: manual Save stays the only way to create a real
 * .voo file.
 */
import { buildVooFile } from "./project_io.js";
import { encodeVooBinary } from "./voo_binary.js";
import { findDraftEntry } from "./draft-entry.js";
export { findDraftEntry } from "./draft-entry.js";
import { addRecentFile } from "./recent_files.js";
import { saveDraftBytes, saveDraftPayload } from "./draft_store.js";
import { createAssetHasher, prepareDraftPayload } from "./draft_payload.js";

/** Quiet period after the last change before a draft copy is written. */
export const DRAFT_AUTOSAVE_DELAY_MS = 1500;
/** Longest a pointer gesture may starve the draft before one write is allowed. */
export const DRAFT_MAX_DEFER_MS = 5000;

/**
 * Largest page that still gets a stored cover. The cover is cosmetic and its
 * SVG+raster pass grows with layers; a 50k-layer page spent seconds per draft
 * write on it. Bigger drafts skip it and the project list builds one lazily.
 */
export const DRAFT_COVER_NODE_LIMIT = 5000;

/** Reuses each asset's hash until its data URL changes. */
const hashAsset = createAssetHasher();

/** Serialises the open pages the same way a manual save does, minus preview and engine flush. */
function collectPages(store, enginesRef, snapshotsRef) {
  return (store.nodes || []).map((node) => {
    const entry = enginesRef?.current?.get(node.id);
    let sceneDoc;
    if (entry?.ready && entry.engine) sceneDoc = entry.engine.serialise();
    else if (snapshotsRef?.current?.get(node.id)?.doc) sceneDoc = snapshotsRef.current.get(node.id).doc;
    else sceneDoc = node.data?.editorDoc ?? node.data?.sceneDoc ?? {};
    return {
      id: node.id,
      label: node.data?.label || "Page",
      canvasType: node.data?.canvasType || "design",
      sceneDoc,
      layout: store.editorArtboardLayouts?.[node.id] || null,
    };
  });
}

/**
 * Writes one draft copy for the current document. Returns true when written,
 * false when there is nothing to write (saved document, no recent entry) or
 * the write failed. Never throws.
 */
export async function writeDraftSnapshot({ store, enginesRef, snapshotsRef, skipCover = false }) {
  try {
    if (!store || store.filePath || !(store.nodes || []).length) return false;
    const fallbackName = store.fileName || "Untitled.voo";
    const entry =
      findDraftEntry(fallbackName) ||
      addRecentFile({
        name: fallbackName,
        path: null,
        isDraft: true,
      });
    if (!entry) return false;
    const pages = collectPages(store, enginesRef, snapshotsRef);
    const focusedId = store.editingNodeId;
    const primary = pages.find((page) => page.id === focusedId) || pages[0];
    const document = {
      ...(primary?.sceneDoc || { version: 1, width: 1200, height: 800, nodes: [] }),
      pages,
      canvasBackgroundColor: store.canvasBackgroundColor,
      editorArtboardLayouts: store.editorArtboardLayouts || {},
      editorCamera: store.editorCamera || { panX: 0, panY: 0, zoom: 1 },
      editingNodeId: focusedId,
      storyboard: store.storyboardBoard ?? null,
    };
    const vooFile = await buildVooFile({ document, kind: "design", version: 2 });
    const coverLayers = primary?.sceneDoc?.nodes?.length ?? 0;
    if (!skipCover && coverLayers <= DRAFT_COVER_NODE_LIMIT) {
      try {
        const { createProjectCover } = await import("../previews/project_cover.js");
        vooFile.preview = await createProjectCover(vooFile, { preferEmbedded: false });
      } catch (error) {
        console.warn("[VOO] Draft cover unavailable; retaining document snapshot:", error);
      }
    }
    // Without SubtleCrypto there is no collision-safe content hash, so keep
    // the old self-contained draft instead of externalising assets.
    if (!globalThis.crypto?.subtle) {
      return await saveDraftBytes(entry.id, encodeVooBinary(vooFile), entry.name);
    }
    const payload = await prepareDraftPayload(vooFile, hashAsset);
    return await saveDraftPayload(entry.id, payload, entry.name);
  } catch (err) {
    console.warn("[VOO] Failed to write draft copy:", err);
    return false;
  }
}

/**
 * Debounced scheduler: every notify() restarts the timer, so the write runs
 * once, delayMs after the last change. flush() commits immediately without
 * dropping pending edits on tab switch, pagehide, or app close.
 */
export function createDraftAutosaver({
  write,
  delayMs = DRAFT_AUTOSAVE_DELAY_MS,
  maxDeferMs = DRAFT_MAX_DEFER_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  retryOnFalse = false,
  retryBaseMs = 500,
  maxRetries = 3,
}) {
  let timer = null;
  let retryTimer = null;
  let attempts = 0;
  let maxTimer = null;
  let paused = false;
  /** A write came due while paused and still has to happen. */
  let deferred = false;
  const cancel = () => {
    if (timer !== null) clearTimer(timer);
    if (retryTimer !== null) clearTimer(retryTimer);
    timer = null;
    retryTimer = null;
  };
  const scheduleRetry = () => {
    if (attempts >= maxRetries) return;
    const wait = retryBaseMs * 2 ** attempts;
    attempts += 1;
    retryTimer = setTimer(() => {
      retryTimer = null;
      return run(true);
    }, wait);
  };
  const run = async (skipCover) => {
    try {
      const result = await write({ skipCover });
      if (retryOnFalse && result === false) {
        scheduleRetry();
        return;
      }
      attempts = 0;
    } catch {
      scheduleRetry();
    }
  };
  const cancelMax = () => {
    if (maxTimer !== null) clearTimer(maxTimer);
    maxTimer = null;
  };
  const writeNow = (options) => {
    deferred = false;
    // Keep the retry/backoff path for every write, including gesture flushes.
    return Promise.resolve(run(options?.skipCover));
  };
  const schedule = () => {
    cancel();
    timer = setTimer(() => {
      timer = null;
      if (paused) {
        deferred = true;
        return;
      }
      void writeNow({ skipCover: false });
    }, delayMs);
  };
  /** One capped write per maxDeferMs for as long as the gesture lasts. */
  const armMax = () => {
    cancelMax();
    maxTimer = setTimer(() => {
      maxTimer = null;
      if (!paused) return;
      // Continuous edits keep resetting the debounce, so the cap also covers
      // a still-pending write, not only one that already came due.
      if (deferred || timer !== null) void writeNow({ skipCover: false });
      armMax();
    }, maxDeferMs);
  };
  return {
    notify: schedule,
    /** Hold writes while a pointer gesture owns the editor. */
    pause() {
      if (paused) return;
      paused = true;
      // Never starve the draft for the whole gesture.
      armMax();
    },
    /** Release after the gesture; a write that came due is flushed now. */
    resume({ flush = true } = {}) {
      if (!paused) return Promise.resolve(false);
      paused = false;
      cancelMax();
      const hadPending = timer !== null;
      if (!deferred && !hadPending) return Promise.resolve(false);
      if (!flush) {
        if (deferred) schedule();
        return Promise.resolve(false);
      }
      cancel();
      return writeNow({ skipCover: true });
    },
    flush(force = false) {
      const hadPending = timer !== null || retryTimer !== null;
      cancel();
      if (hadPending || force || deferred) {
        return Promise.resolve(run(true));
      }
      return Promise.resolve(false);
    },
    cancel() {
      cancel();
      deferred = false;
    },
  };
}
