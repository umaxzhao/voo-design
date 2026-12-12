import { useEffect, useRef } from "react";
import { autoSaveVooProject } from "../../store/project_io.js";

/** Slower than the crash-draft queue: a project write encodes every page. */
export const PROJECT_AUTOSAVE_DELAY_MS = 3000;

/** A dirty document appeared: an edit that no editor autosave covers. */
export function dirtyBecameTrue(state, previous) {
  return Boolean(state?.isDirty) && !previous?.isDirty;
}

/**
 * Debounced background project save. It is serialised so a slow disk write
 * never overlaps the next one, and a change that lands during a write schedules
 * exactly one follow-up.
 */
export function useProjectAutosave({ enginesRef, snapshotsRef, disabled = true, onError, isCurrent }) {
  const latest = useRef(null);
  latest.current = { enginesRef, snapshotsRef, disabled, onError, isCurrent };
  const timer = useRef(null);
  const running = useRef(null);
  const pending = useRef(false);
  const scheduleRef = useRef(null);

  const run = () => {
    if (latest.current.disabled) return Promise.resolve();
    if (running.current) {
      pending.current = true;
      return running.current;
    }
    running.current = (async () => {
      try {
        const result = await autoSaveVooProject({
          enginesRef: latest.current.enginesRef,
          snapshotsRef: latest.current.snapshotsRef,
          isCurrent: latest.current.isCurrent,
        });
        // A newer edit arrived during the write: save it too.
        if (result?.stale) pending.current = true;
      } catch (error) {
        console.warn("[VOO] Automatic project save failed:", error);
        latest.current.onError?.(error);
      } finally {
        running.current = null;
        if (pending.current) {
          pending.current = false;
          scheduleRef.current?.();
        }
      }
    })();
    return running.current;
  };

  const schedule = () => {
    if (latest.current.disabled) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void run();
    }, PROJECT_AUTOSAVE_DELAY_MS);
  };
  scheduleRef.current = schedule;

  useEffect(() => {
    const flush = () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      timer.current = null;
      void run();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, []);

  return { schedule };
}
