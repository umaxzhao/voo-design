import { useCallback, useEffect, useRef } from "react";
import { t } from "../../../shared/i18n.js";
import { exportEditorImage } from "./export_editor_image.js";
import { clampExportProgress } from "./export_progress.js";

/** Export attempts belong to one page and cannot outlive its dialog/session. */
export function useEditorExport({
  engine,
  pageTitle,
  exportFormat,
  exportQuality,
  exportScale,
  exportRange = "frame",
  selectedIds = [],
  setBusy,
  setApplyError,
  setExportOpen,
  resolveCanvas,
  onExportWarnings,
  onExported,
  setExportProgress,
}) {
  const attemptRef = useRef(null);

  const cancelExport = useCallback(() => {
    const attempt = attemptRef.current;
    if (attempt) {
      attemptRef.current = null;
      attempt.controller.abort();
      setBusy(false);
    }
    setExportProgress?.(null);
    setExportOpen(false);
  }, [setBusy, setExportOpen, setExportProgress]);

  useEffect(() => {
    if (attemptRef.current && attemptRef.current.engine !== engine) {
      cancelExport();
    }
  }, [engine, cancelExport]);

  useEffect(
    () => () => {
      attemptRef.current?.controller.abort();
      attemptRef.current = null;
    },
    [],
  );

  const exportImage = useCallback((options = {}) => {
    if (!engine?.exportImage) return Promise.resolve(null);
    if (attemptRef.current) return attemptRef.current.promise;
    const attempt = {
      engine,
      controller: new AbortController(),
      promise: null,
    };
    attemptRef.current = attempt;
    setBusy(true);
    setApplyError(false);
    setExportProgress?.(null);
    // Encoders may finish after cancellation. Only this active attempt may
    // update the dialog or release busy state belonging to a newer export.
    attempt.promise = (async () => {
      try {
        const receipt = await exportEditorImage({
          engine,
          transparent: options.transparent,
          format: exportFormat,
          quality: exportQuality,
          audioTrack: options.audioTrack ?? 0,
          scale: exportScale,
          name: pageTitle(),
          title: t("editor.export"),
          signal: attempt.controller.signal,
          onProgress: (progress) => {
            if (attemptRef.current === attempt) {
              setExportProgress?.((previous) => clampExportProgress(previous, progress));
            }
          },
          range: exportRange,
          selectedIds,
          resolveCanvas,
        });
        if (attemptRef.current !== attempt) return null;
        if (receipt) {
          setExportOpen(false);
          onExported?.(receipt);
          if (receipt.warnings?.length) onExportWarnings?.(receipt.warnings);
        }
        return receipt;
      } catch (error) {
        if (
          attemptRef.current === attempt &&
          !attempt.controller.signal.aborted
        ) {
          console.error("export failed", error);
          const raw = error?.message;
          const mappedKey =
            raw &&
            [
              "EXPORT_TOO_LARGE",
              "EXPORT_FORMAT_UNSUPPORTED",
              "EXPORT_DOCUMENT_INVALID",
              "EXPORT_SELECTION_EMPTY",
              "EXPORT_HTML_ASSET",
              "EXPORT_VIDEO_BACKGROUND",
              "EXPORT_VIDEO_CHANGED",
              "EXPORT_VIDEO_FAILED",
            ].includes(raw)
              ? `editor.exportError.${raw}`
              : "editor.applyError";
          setApplyError(mappedKey);
        }
        return null;
      } finally {
        if (attemptRef.current === attempt) {
          attemptRef.current = null;
          setBusy(false);
          setExportProgress?.(null);
        }
      }
    })();
    return attempt.promise;
  }, [
    engine,
    exportFormat,
    exportQuality,
    exportScale,
    exportRange,
    selectedIds,
    pageTitle,
    resolveCanvas,
    onExportWarnings,
    setBusy,
    setApplyError,
    setExportOpen,
    setExportProgress,
  ]);

  return { exportImage, cancelExport };
}
