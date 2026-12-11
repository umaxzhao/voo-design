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
