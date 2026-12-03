import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Runs local Rustorizer WASM image-to-SVG vectorization on the selected image
 * layer through the same domain operation (`vectorizeImage`) the Agent uses.
 */
export function useVectorizeImageCommand(engine, imageId) {
  const job = useRef(null);
  const [running, setRunning] = useState(false);
  useEffect(() => () => { job.current?.abort(); }, [engine]);

  const run = useCallback(async () => {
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
      await vectorizeImage(
        { layerId: targetId, method: "rustorizer" },
        {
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
        },
      );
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
