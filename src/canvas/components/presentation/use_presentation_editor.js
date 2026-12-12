import { useCallback, useEffect, useReducer, useRef } from "react";
import { useDesignStore } from "../../../store/design_store.js";
import { flushEditorPendingWrites } from "../editor_hooks/editor-autosave.js";
import {
  readPresentationDeck,
  readPresentationPage,
  renderPresentationPage,
  resolvePresentationImage,
} from "./presentation_runtime.js";
import { useI18n } from "../../use_i18n.js";

const initial = { preview: null, busy: false, error: null, warnings: [] };

// A stuck engine flush or page render must never leave the dialog waiting
// forever with no download and no message. Each stage is timed separately.
const EXPORT_STAGE_TIMEOUT_MS = 20000;
const EXPORT_RENDER_TIMEOUT_MS = 60000;

function createExportTrace(controller) {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  // The first timed-out stage names the real stall even when its abort also
  // rejects the enclosing stage.
  let timeoutFailure = null;
  const cancelled = () => timeoutFailure ??
    new DOMException("Presentation export cancelled", "AbortError");
  // Keep the stage timeline in Performance entries so a probe can attribute
  // stalls to a stage instead of guessing from console timestamps.
  let stageCounter = 0;
  try {
    for (const entry of performance.getEntriesByType("measure"))
      if (entry.name.startsWith("voo-export:")) performance.clearMeasures(entry.name);
  } catch {}
  const mark = (label) => {
    try { performance.mark(label); } catch {}
  };
  return {
    async run(name, task, timeoutMs = EXPORT_STAGE_TIMEOUT_MS) {
      const startMark = `voo-export:${++stageCounter}:start`;
      const endMark = `voo-export:${stageCounter}:end`;
      mark(startMark);
      console.info(`[presentation-export] +${elapsed()}ms ${name} start`);
      let timer;
      let onAbort;
      try {
        // Cancelling must settle the stage at once. Waiting for the underlying
        // flush/render to notice the abort would keep the dialog busy until its
        // timeout and then report a timeout for a deliberate cancel.
        const abort = new Promise((_, reject) => {
          onAbort = () => reject(cancelled());
          if (controller.signal.aborted) onAbort();
          else controller.signal.addEventListener("abort", onAbort, { once: true });
        });
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => {
            timeoutFailure = Object.assign(
              new Error(`Presentation export timed out during ${name}`),
              { stage: name, timedOut: true },
            );
            reject(timeoutFailure);
            controller.abort();
          }, timeoutMs);
        });
        const value = await Promise.race([
          Promise.resolve().then(task),
          abort,
          timeout,
        ]);
        console.info(`[presentation-export] +${elapsed()}ms ${name} done`);
        return value;
      } catch (error) {
        console.error(
          `[presentation-export] +${elapsed()}ms ${name} failed`,
          error,
        );
        throw error;
      } finally {
        clearTimeout(timer);
        if (onAbort)
          controller.signal.removeEventListener("abort", onAbort);
        mark(endMark);
        try { performance.measure(`voo-export:${name}`, startMark, endMark); } catch {}
      }
    },
  };
}

export function usePresentationEditor({
  ownerId,
  focusedId,
  enginesRef,
  snapshotsRef,
}) {
  const { t } = useI18n();
  const [state, patch] = useReducer(
    (previous, next) => ({ ...previous, ...next }),
    initial,
  );
  const controllerRef = useRef(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);
  const getPageDocument = useCallback(
    (pageId) =>
      readPresentationPage(
        useDesignStore.getState(),
        pageId,
        enginesRef.current,
        snapshotsRef.current,
      ),
    [enginesRef, snapshotsRef],
  );
  const collect = useCallback(
    () =>
      readPresentationDeck(
        useDesignStore.getState(),
        ownerId,
        getPageDocument,
      ),
    [ownerId, getPageDocument],
  );

  useEffect(() => {
    if (!ownerId) return undefined;
    const getPageEngine = async (pageId) => {
      const store = useDesignStore.getState();
      if (!store.editingNodeIds.includes(pageId))
        throw new Error("Page is outside the presentation session");
      store.focusEditorPage(pageId);
      const deadline = Date.now() + 15000;
      while (mountedRef.current && Date.now() < deadline) {
        const current = useDesignStore.getState();
        if (
          current.editingPresentationId !== ownerId ||
          !current.editingNodeIds.includes(pageId)
        )
          break;
        const live = enginesRef.current.get(pageId);
        if (live?.ready) return live.engine;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      throw new Error("Presentation page could not be activated");
    };
    const session = { ownerId, getPageDocument, getPageEngine };
    useDesignStore.setState({ presentationSession: session });
    return () => {
      if (useDesignStore.getState().presentationSession === session)
        useDesignStore.setState({ presentationSession: null });
    };
  }, [ownerId, getPageDocument, enginesRef]);

  const present = useCallback(async () => {
    if (!ownerId) return;
    try {
      for (const value of enginesRef.current.values()) {
        if (value.engine) await flushEditorPendingWrites(value.engine);
      }
      if (!mountedRef.current) return;
      patch({
        preview: { ...(await collect()), initialPageId: focusedId },
        error: null,
      });
    } catch (error) {
      console.error("Presentation preview failed", error);
      patch({ error: t("presentation.previewFailed") });
    }
  }, [ownerId, collect, focusedId, t, enginesRef]);
  useEffect(() => {
    window.addEventListener("voo:presentation-present", present);
    return () =>
      window.removeEventListener("voo:presentation-present", present);
  }, [present]);

  const pageAction = useCallback(
    async (operation) => {
      try {
        const next = { ...operation };
        if (next.type === "duplicate") {
          const engine = enginesRef.current.get(next.pageId)?.engine;
          await engine?.flushTransforms?.();
          await engine?.flushMasks?.();
          next.doc = getPageDocument(next.pageId);
        }
        if (!useDesignStore.getState().editPresentationPage(ownerId, next))
          throw new Error("Presentation is read-only");
        patch({ error: null });
      } catch (error) {
        console.error("Presentation page update failed", error);
        patch({ error: t("presentation.pageActionFailed") });
      }
    },
    [ownerId, getPageDocument, enginesRef, t],
  );

  const exportDeck = useCallback(
    async (format = "pptx") => {
      if (controllerRef.current) {
        console.info(
          "[presentation-export] ignored: an export is already running",
        );
        return;
      }
      const controller = new AbortController();
      controllerRef.current = controller;
      const trace = createExportTrace(controller);
      patch({ busy: true, error: null, warnings: [] });
      try {
        // Flush every live page before reading it, one timed stage per engine.
        for (const [pageId, value] of enginesRef.current) {
          await trace.run(`flush transforms ${pageId}`, () =>
            value.engine?.flushTransforms?.(),
          );
          await trace.run(`flush masks ${pageId}`, () =>
            value.engine?.flushMasks?.(),
          );
        }
        const deck = await trace.run("collect deck", collect);
        const presentationCanvases = new Map(
          deck.pages.flatMap((page) =>
            page.doc
              ? [
                  [page.id, page.doc],
                  ...(page.doc.canvasId ? [[page.doc.canvasId, page.doc]] : []),
                ]
              : [],
          ),
        );
        const renderPage = (page) =>
          trace.run(
            `render page ${page.id}`,
            () =>
              renderPresentationPage(page, {
                resolveCanvas: (canvasId) =>
                  presentationCanvases.get(canvasId) ?? null,
              }),
            EXPORT_RENDER_TIMEOUT_MS,
          );
        let blob;
        let warnings = [];
        if (format === "pdf") {
          const { buildPresentationPdf } = await trace.run(
            "load PDF builder",
            () => import("../../presentation/presentation-pdf.js"),
          );
          controller.signal.throwIfAborted();
          const result = await trace.run(
            "build PDF",
            () =>
              buildPresentationPdf(deck, {
                renderPage,
                signal: controller.signal,
              }),
            EXPORT_RENDER_TIMEOUT_MS,
          );
          blob = result.blob;
          warnings = result.warnings ?? [];
        } else {
          const { buildPresentationPptx } = await trace.run(
            "load PPTX builder",
            () => import("../../presentation/presentation-pptx.js"),
          );
          controller.signal.throwIfAborted();
          const result = await trace.run(
            "build PPTX",
            () =>
              buildPresentationPptx(deck, {
                resolveImage: (imageId) =>
                  trace.run(`resolve image ${imageId}`, () =>
                    resolvePresentationImage(imageId),
                  ),
                renderPage,
                signal: controller.signal,
              }),
            EXPORT_RENDER_TIMEOUT_MS,
          );
          blob = result.blob;
          warnings = result.warnings ?? [];
        }
        controller.signal.throwIfAborted();
        const ext = format === "pdf" ? "pdf" : "pptx";
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${(deck.title || t("presentation.export")).replace(/[\\/:*?"<>|]/g, "-")}.${ext}`;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (mountedRef.current)
          patch({
            warnings: warnings.map((warning) => ({
              ...warning,
              title:
                deck.pages.find((page) => page.id === warning.pageId)?.title ||
                t("presentation.page", {
                  number:
                    deck.pages.findIndex((page) => page.id === warning.pageId) +
                    1,
                }),
            })),
          });
      } catch (error) {
        // A timeout aborts the controller on purpose, so an aborted signal is
        // not proof that this was a user cancel.
        if (!controller.signal.aborted || error?.timedOut) {
          console.error("Presentation export failed", error);
          if (mountedRef.current)
            patch({
              error: error?.stage
                ? t("presentation.exportTimeout", { stage: error.stage })
                : t("presentation.exportFailed"),
            });
        }
      } finally {
        controllerRef.current = null;
        if (mountedRef.current) patch({ busy: false });
      }
    },
    [collect, enginesRef, t],
  );
  return {
    ...state,
    present,
    pageAction,
    exportDeck,
    closePreview: () => patch({ preview: null }),
    cancelExport: () => controllerRef.current?.abort(),
  };
}
