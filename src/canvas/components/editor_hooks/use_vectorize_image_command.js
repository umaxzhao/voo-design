import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeVectorizeMode } from "../../use_editor_setting.js";
import { t } from "../../../shared/i18n.js";

/**
 * The `vectorize_image` arguments for one toolbar choice. Fill keeps the
 * existing Rustorizer path; line is a local-only centerline trace.
 */
export function vectorizeRequestForMode(layerId, mode = "fill", options = {}) {
  if (normalizeVectorizeMode(mode) !== "line") return { layerId, method: "rustorizer" };
  const threshold = Number.isFinite(options.threshold) ? Math.round(options.threshold) : undefined;
  const detail = Number.isFinite(options.detail) ? Math.round(options.detail) : undefined;
  return {
    layerId,
    method: "local",
    mode: "line",
    ...(threshold === undefined ? {} : { threshold }),
    ...(detail === undefined ? {} : { detail }),
  };
}

/**
 * The actual `vectorize_image` call for one toolbar choice. Kept as a plain
 * function so the arguments can be asserted without mounting React.
 */
export function runVectorizeImageCommand({ vectorizeImage, layerId, mode = "fill", options = {}, editor, signal, onProgress }) {
  return vectorizeImage(vectorizeRequestForMode(layerId, mode, options), { editor, signal, onProgress });
}

/**
 * Runs one trace per selected image, in selection order. A failed layer is
 * recorded and the queue continues with the rest; a cancel, by contrast, stops
 * the queue as well as the in-flight trace.
 */
export async function runVectorizeQueue({ layerIds, run, signal, onProgress }) {
  const succeeded = [];
  const failed = [];
  for (let index = 0; index < layerIds.length; index += 1) {
    signal?.throwIfAborted();
    onProgress?.({ index, total: layerIds.length, layerId: layerIds[index] });
    try {
      await run(layerIds[index], index);
      succeeded.push(layerIds[index]);
    } catch (error) {
      if (signal?.aborted) throw error;
      failed.push({ layerId: layerIds[index], error });
    }
  }
  return {
    succeeded,
    failed,
    summary: `${succeeded.length} succeeded, ${failed.length} failed`,
  };
}

/** Readable toast text for a failed vectorize call. */
export function vectorizeErrorHint(error, translate = t) {
  if (error?.code === "VECTORIZE_IMAGE_TOO_LARGE") {
    return {
      message: translate("editor.vectorize.tooLarge", { width: error.width, height: error.height }),
      tone: "error",
    };
  }
  return { message: translate("editor.vectorize.failed"), tone: "error" };
}

/**
 * Surfaces the batch outcome and leaves the failed layers selected for retry.
 * `translate` is injected so the helper stays testable without i18n state.
 */
export function applyVectorizeOutcome(engine, outcome, translate = (key) => key) {
  const failed = outcome.failed.map((entry) => entry.layerId);
  const summary = translate("editor.vectorize.summary", {
    succeeded: outcome.succeeded.length,
    failed: failed.length,
  });
  if (failed.length) {
    engine?.selectExactly?.(failed);
    engine?.setRegionHint?.(summary, "error");
  } else {
    engine?.setRegionHint?.(summary);
  }
  return { succeeded: outcome.succeeded.length, failed: failed.length, summary };
}

function selectedImageIds(engine, imageIds) {
  if (Array.isArray(imageIds)) return imageIds.filter((id) => typeof id === "string" && id);
  if (typeof imageIds === "string") return [imageIds];
  const ids = engine?.getSelectedIds?.() ?? [];
  return ids.filter((id) => {
    const node =
      engine?.getNode?.(id) ??
      engine?.getDocument?.()?.nodes?.find((entry) => entry.id === id);
    return node?.kind === "image";
  });
}

/**
 * Runs local image-to-vector conversion on every selected image layer through
 * the same domain operation (`vectorizeImage`) the Agent uses. `run(mode)`
 * accepts the Fill/Line choice from the toolbar; omitting it keeps the
 * historical fill behavior. Calling `run` while a batch is active cancels it.
 */
export function useVectorizeImageCommand(engine, imageIds) {
  const job = useRef(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  useEffect(() => () => { job.current?.abort(); }, [engine]);

  const run = useCallback(async (mode = "fill", options = {}) => {
    if (job.current) {
      job.current.abort();
      engine?.setRegionHint?.("editor.vectorize.cancelled");
      return;
    }
    const targets = selectedImageIds(engine, imageIds);
    if (!targets.length || !engine) return;
    const controller = new AbortController();
    job.current = controller;
    setRunning(true);
    try {
      const { vectorizeImage } = await import("../../agent/canvas-tools-image-assets.js");
      controller.signal.throwIfAborted();
      const outcome = await runVectorizeQueue({
        layerIds: targets,
        signal: controller.signal,
        onProgress: (entry) => {
          if (controller.signal.aborted) return;
          setProgress(entry);
          engine.setRegionHint?.(
            t("editor.vectorize.progressDetail", {
              current: entry.index + 1,
              total: entry.total,
            }),
          );
        },
        run: (layerId) =>
          runVectorizeImageCommand({
            vectorizeImage,
            layerId,
            mode,
            options,
            editor: engine,
            signal: controller.signal,
            onProgress: (entry) => {
              if (controller.signal.aborted) return;
              if (entry?.phase === "downloading") {
                engine.setRegionHint?.("editor.vectorize.downloading");
              } else if (entry?.phase === "running") {
                engine.setRegionHint?.("editor.vectorize.working");
              }
            },
          }),
      });
      if (!controller.signal.aborted) applyVectorizeOutcome(engine, outcome, t);
    } catch (error) {
      if (controller.signal.aborted) return;
      const hint = vectorizeErrorHint(error);
      engine.setRegionHint?.(hint.message, hint.tone);
    } finally {
      job.current = null;
      setRunning(false);
      setProgress(null);
    }
  }, [engine, imageIds]);

  return { run, running, progress };
}
