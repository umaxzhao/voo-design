import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeVectorizeMode } from "../../use_editor_setting.js";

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
 * Runs local image-to-vector conversion on the selected image layer through the
 * same domain operation (`vectorizeImage`) the Agent uses. `run(mode)` accepts
 * the Fill/Line choice from the toolbar; omitting it keeps the historical fill
 * behavior.
 */
export function useVectorizeImageCommand(engine, imageId) {
  const job = useRef(null);
  const [running, setRunning] = useState(false);
  useEffect(() => () => { job.current?.abort(); }, [engine]);

  const run = useCallback(async (mode = "fill", options = {}) => {
    if (job.current) {
      job.current.abort();
      engine?.setRegionHint?.("editor.vectorize.cancelled");
      return;
    }
    const targetId = imageId ?? (engine?.getSelected?.()?.kind === "image" ? engine.getSelected().id : null);
    if (!targetId || !engine) return;
    const controller = new AbortController();
    job.current = controller;
    setRunning(true);
    engine.setRegionHint?.("editor.vectorize.working");
    try {
      const { vectorizeImage } = await import("../../agent/canvas-tools-image-assets.js");
      controller.signal.throwIfAborted();
      await runVectorizeImageCommand({
        vectorizeImage,
        layerId: targetId,
        mode,
        options,
        editor: engine,
        signal: controller.signal,
        onProgress: (progress) => {
          if (controller.signal.aborted) return;
          if (progress?.phase === "downloading") {
            engine.setRegionHint?.("editor.vectorize.downloading");
          } else if (progress?.phase === "running") {
            engine.setRegionHint?.("editor.vectorize.working");
          }
        },
      });
      if (!controller.signal.aborted) {
        engine.setRegionHint?.("editor.vectorize.done");
      }
    } catch {
      if (controller.signal.aborted) return;
      engine.setRegionHint?.("editor.vectorize.failed", "error");
    } finally {
      job.current = null;
      setRunning(false);
    }
  }, [engine, imageId]);

  return { run, running };
}
