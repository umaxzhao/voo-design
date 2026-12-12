import { useEffect, useState } from "react";
import {
  fetchVooEngineHealth,
  fetchVooEnginePlannedLlm,
  resolveVooEngineEndpoint,
} from "../../../shared/voo_engine_client.js";
import {
  loadedLocalLlmModelId,
  nextLocalModelPollMs,
  plannedLocalLlmModelId,
  resolveEffectiveLocalModel,
} from "./local_runtime_model.js";

/**
 * Polls the local engine while a local model is selected and returns the
 * `local::` id the engine is running or would run. `/health` reports a loaded
 * LLM; before the first request `/models/planned` resolves the memory-aware
 * choice, so the first turn already sees the right capability.
 */
export function useRunningLocalModel(
  requestedModelId,
  { busy = false, loadingPollMs = 500, idlePollMs = 4000 } = {},
) {
  const isLocal = String(requestedModelId ?? "").startsWith("local::");
  const [runtime, setRuntime] = useState({ modelId: null, loadedModelId: null });

  useEffect(() => {
    if (!isLocal) {
      setRuntime({ modelId: null, loadedModelId: null });
      return undefined;
    }
    let active = true;
    let timer = null;
    const read = async () => {
      // Declared for the reschedule below: it runs after the try/catch, so a
      // block-scoped const inside try would be out of scope there.
      let loadedModelId = null;
      try {
        // Bound desktop endpoint when there is one; null when the desktop
        // engine is down, in which case we must not probe the default port.
        const endpoint = await resolveVooEngineEndpoint({ timeoutMs: 1500 });
        if (!endpoint) {
          if (active) setRuntime({ modelId: null, loadedModelId: null });
          timer = setTimeout(
            read,
            nextLocalModelPollMs({ busy, loadedModelId: null, loadingPollMs, idlePollMs }),
          );
          return;
        }
        const health = await fetchVooEngineHealth(endpoint, { timeoutMs: 1500 });
        loadedModelId = loadedLocalLlmModelId(health);
        let plannedModelId = null;
        if (!loadedModelId) {
          const plan = await fetchVooEnginePlannedLlm(endpoint, requestedModelId, {
            timeoutMs: 1500,
          }).catch(() => null);
          plannedModelId = plannedLocalLlmModelId(plan);
        }
        if (active) {
          const next = {
            modelId: resolveEffectiveLocalModel({
              requestedModelId,
              loadedModelId,
              plannedModelId,
            }),
            loadedModelId: loadedModelId ? `local::${loadedModelId}` : null,
          };
          setRuntime((prev) =>
            prev.modelId === next.modelId && prev.loadedModelId === next.loadedModelId
              ? prev
              : next,
          );
        }
      } catch {
        if (active) setRuntime({ modelId: null, loadedModelId: null });
      }
      if (active) {
        timer = setTimeout(
          read,
          nextLocalModelPollMs({ busy, loadedModelId, loadingPollMs, idlePollMs }),
        );
      }
    };
    void read();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [busy, idlePollMs, isLocal, loadingPollMs, requestedModelId]);

  return runtime;
}
