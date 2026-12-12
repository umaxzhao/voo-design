import { useCallback, useRef, useState } from "react";
import { importEditorMediaFile, importEditorModel3dFile, mediaImportTarget } from "../editor_media_import.js";
import { importPickedEditorFile, isEditorImageFile, isEditorModel3dFile, isEditorVideoFile } from "../editor_import_files.js";
import { importEditorImageBatch } from "../editor_image_batch.js";
import { getSelectedImageFillTargets, pasteImageIntoSelectedShapes } from "../use_editor_dnd.js";
import { TOOL } from "../../editor/editor_constants.js";

/** Route picker and dropped media to the page under the interaction. */
export function useEditorMediaImport({
  engine,
  enginesRef,
  focusedId,
  focusEditorPage,
  openVooDocument,
  t,
}) {
  const [mediaImportBusy, setMediaImportBusy] = useState(false);
  const [mediaImportError, setMediaImportError] = useState(null);
  const mediaInputRef = useRef(null);
  const pickerPointRef = useRef(null);
  const importMediaFiles = useCallback(
    (files, { point = pickerPointRef.current, targetEngine = null } = {}) => {
      const activeEngine = targetEngine || engine;
      if (!files?.length || !activeEngine || mediaImportBusy) return;
      pickerPointRef.current = null;
      setMediaImportBusy(true);
      setMediaImportError(null);
      const previousTool = activeEngine.getTool();
      const isCurrent = mediaImportTarget(activeEngine);
      const fillTarget = previousTool === TOOL.RECT
        ? getSelectedImageFillTargets(activeEngine).at(-1) ?? null
        : null;
      void (async () => {
        const imageBatch = files.every(
          (file) => isEditorImageFile(file) && !/\.psd$/i.test(file.name ?? ""),
        );
        if (imageBatch) {
          if (fillTarget && files.length === 1) {
            const pasted = await pasteImageIntoSelectedShapes(activeEngine, {
              kind: "file",
              data: files[0],
            });
            if (pasted) return;
          }
          return importEditorImageBatch(activeEngine, files, point);
        }
        for (const file of files) {
          if (!isCurrent()) return;
          if (isEditorImageFile(file) && !/\.psd$/i.test(file.name ?? "")) {
            await importEditorImageBatch(activeEngine, [file], point);
            continue;
          }
          await importPickedEditorFile(activeEngine, file, {
            point,
            openDocument: openVooDocument,
            importMedia: (file) => importEditorMediaFile(
              activeEngine,
              file,
              point,
              isCurrent,
              fillTarget
                ? {
                    replaceNodeId: fillTarget.id,
                    box: {
                      x: fillTarget.x,
                      y: fillTarget.y,
                      width: fillTarget.width,
                      height: fillTarget.height,
                    },
                  }
                : undefined,
            ),
            importModel3d: (file) => importEditorModel3dFile(
              activeEngine, file, { name: file.name, point, isCurrent },
            ),
          });
        }
      })()
        .then(() => {
          if (isCurrent() && activeEngine.getTool() === previousTool) {
            activeEngine.setTool(TOOL.SELECT);
          }
        })
        .catch((error) => {
          console.error("[Design Editor] Media import failed", error);
          setMediaImportError(t(error.message === "editor.media.unsupportedFile" ? error.message : "editor.media.importFailed"));
        })
        .finally(() => setMediaImportBusy(false));
    },
    [engine, mediaImportBusy, t, openVooDocument],
  );

  const openMediaPicker = useCallback((point = null) => {
    pickerPointRef.current = Number.isFinite(point?.x) && Number.isFinite(point?.y) ? point : null;
    const input = mediaInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      try {
        input.showPicker();
        return;
      } catch {
        // Older mobile browsers may expose showPicker but reject hidden inputs.
      }
    }
    input.click();
  }, []);

  const handleMediaDrop = useCallback(
    (event) => {
      const all = Array.from(event.dataTransfer?.files ?? []);
      // Images and project files have their own drop handlers on the page.
      if (all.some(file => /\.(?:voo|json)$/i.test(file.name))) return;
      if (!all.some((file) => isEditorVideoFile(file) || isEditorModel3dFile(file))) {
        if (all.length && all.every(file => file.type?.startsWith("audio/") ||
          /\.(?:mp3|wav|m4a|ogg|oga|obj)$/i.test(file.name) || (file.type?.startsWith("model/") && !isEditorModel3dFile(file)))) {
          event.preventDefault();
          setMediaImportError(t("editor.media.unsupportedFile"));
        }
        return;
      }
      // Own the mixed batch; the bubbling page handler still clears its drag highlight.
      const files = all.filter(file => isEditorVideoFile(file) || isEditorModel3dFile(file) || isEditorImageFile(file) || /\.psd$/i.test(file.name));
      event.preventDefault();

      const pageElement =
        event.target?.closest?.('[data-testid="editor-page"]') ||
        (typeof document !== "undefined" && document.elementsFromPoint
          ? document
              .elementsFromPoint(event.clientX, event.clientY)
              .map((el) => el.closest?.('[data-testid="editor-page"]'))
              .find(Boolean)
          : null) ||
        (typeof document !== "undefined" && document.elementFromPoint
          ? document
              .elementFromPoint(event.clientX, event.clientY)
              ?.closest?.('[data-testid="editor-page"]')
          : null);
      const targetNodeId = pageElement?.getAttribute("data-node-id");
      const targetEntry = targetNodeId
        ? enginesRef.current.get(targetNodeId)
        : null;
      const targetEngine = targetEntry?.engine || engine;
      const targetId = targetEntry ? targetNodeId : focusedId;
      if (targetId && targetId !== focusedId) {
        focusEditorPage(targetId);
      }

      const point =
        targetEngine?.toDocPoint
          ? targetEngine.toDocPoint(event.clientX, event.clientY)
          : null;

      importMediaFiles(files, { point, targetEngine });
    },
    [engine, enginesRef, focusedId, focusEditorPage, importMediaFiles, t],
  );


  return {
    mediaImportBusy,
    mediaImportError,
    mediaInputRef,
    importMediaFiles,
    openMediaPicker,
    handleMediaDrop,
  };
}
