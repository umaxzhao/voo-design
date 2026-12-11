import { useEffect, useRef } from "react";
import { useDesignStore } from "../../../store/design_store.js";
import { createDraftAutosaver, writeDraftSnapshot } from "../../store/draft_autosave.js";

const REALTIME_AUTOSAVE_DELAY_MS = 400;

/**
 * Real-time draft persistence for unsaved documents (no file path).
 * Writes immediately on open/import, debounces rapid edits at 400ms, and
 * flushes synchronously on visibilitychange, pagehide, beforeunload, and unmount
 * so closing the app never loses a draft.
 */
export function useDraftAutosave({ enginesRef, snapshotsRef, revision }) {
  const fileName = useDesignStore((s) => s.fileName);
  const filePath = useDesignStore((s) => s.filePath);
  const editingNodeId = useDesignStore((s) => s.editingNodeId);
  const latest = useRef({ enginesRef, snapshotsRef });
  latest.current = { enginesRef, snapshotsRef };
  const saverRef = useRef(null);
  if (!saverRef.current) {
    saverRef.current = createDraftAutosaver({
      delayMs: REALTIME_AUTOSAVE_DELAY_MS,
      retryOnFalse: true,
      write: ({ skipCover = false } = {}) =>
        writeDraftSnapshot({
          store: useDesignStore.getState(),
          enginesRef: latest.current.enginesRef,
          snapshotsRef: latest.current.snapshotsRef,
          skipCover,
        }),
    });
  }
  const saver = saverRef.current;

  // Persist an initial draft snapshot immediately whenever a pathless document opens or is renamed.
  useEffect(() => {
    if (filePath || !editingNodeId) return;
    void saver.flush(true);
  }, [fileName, filePath, editingNodeId, saver]);

  // Do not encode a 50k-layer document in the middle of a pan, zoom or drag:
  // hold the draft until the gesture ends (bounded by the saver's max defer).
  useEffect(() => {
    let wheelTimer = null;
    const pause = () => saver.pause();
    const resume = () => { void saver.resume(); };
    // Wheel pans/zooms have no pointerup; release shortly after the last one.
    const onWheel = () => {
      saver.pause();
      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelTimer = null;
        resume();
      }, 250);
    };
    window.addEventListener("pointerdown", pause, true);
    window.addEventListener("pointerup", resume, true);
    window.addEventListener("pointercancel", resume, true);
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    window.addEventListener("blur", resume);
    return () => {
      if (wheelTimer) clearTimeout(wheelTimer);
      window.removeEventListener("pointerdown", pause, true);
      window.removeEventListener("pointerup", resume, true);
      window.removeEventListener("pointercancel", resume, true);
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("blur", resume);
    };
  }, [saver]);

  // Debounced real-time autosave on every edit revision.
  useEffect(() => {
    if (useDesignStore.getState().filePath) {
      saver.cancel();
      return;
    }
    saver.notify();
  }, [revision, saver]);

  // Flush immediately when the app/tab is hidden, reloaded, closed, or unmounted.
  useEffect(() => {
    const flushNow = () => {
      if (!useDesignStore.getState().filePath) {
        void saver.flush(true);
      }
    };
    const onVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        flushNow();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", flushNow);
      window.addEventListener("beforeunload", flushNow);
    }
    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", flushNow);
        window.removeEventListener("beforeunload", flushNow);
      }
      flushNow();
    };
  }, [saver]);
}
