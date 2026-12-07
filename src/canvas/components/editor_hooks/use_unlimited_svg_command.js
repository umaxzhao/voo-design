import { useCallback, useEffect, useRef, useState } from "react";

/** The palette and the Agent use the same image-to-vector operation. */
export function useUnlimitedSvgCommand(engine, imageId) {
  const job = useRef(null);
  const [running, setRunning] = useState(false);
  useEffect(() => () => { job.current?.abort(); }, [engine]);

  const run = useCallback(async () => {
    if (job.current) {
      job.current.abort();
      engine.setRegionHint("editor.unlimitedSvg.cancelled");
      return;
    }
    if (!imageId || engine?.getSelected()?.id !== imageId) return;
    const controller = new AbortController();
    job.current = controller;
    setRunning(true);
    engine.setRegionHint("editor.unlimitedSvg.working");
    try {
      const { vectorizeImage } = await import("../../agent/canvas-tools-image-assets.js");
      controller.signal.throwIfAborted();
      const result = await vectorizeImage({ layerId: imageId, method: "unlimited-svg" }, { editor: engine, signal: controller.signal });
      if (!controller.signal.aborted) {
        engine.setRegionHint(result.warnings?.length ? "editor.unlimitedSvg.partial" : "editor.unlimitedSvg.done");
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("[unlimited-svg] vectorization failed:", error);
      const key = {
        unlimitedSvgProviderMissing: "editor.unlimitedSvg.configure",
        unlimitedSvgProviderAmbiguous: "editor.unlimitedSvg.ambiguous",
        unlimitedSvgProviderEndpointMismatch: "editor.unlimitedSvg.endpointMismatch",
      }[error?.code] ?? "editor.unlimitedSvg.failed";
      engine.setRegionHint(key, "error");
    } finally {
      job.current = null;
      setRunning(false);
    }
  }, [engine, imageId]);

  return { run, running };
}
