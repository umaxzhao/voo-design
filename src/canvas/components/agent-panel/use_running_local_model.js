import { useEffect, useState } from "react";
import {
  fetchVooEngineHealth,
  getConnectedVooEngineEndpoint,
} from "../../../shared/voo_engine_client.js";
import { VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT } from "../../../shared/local_engine_contract.js";
import {
  loadedLocalLlmModelId,
  resolveRunningLocalModel,
} from "./local_runtime_model.js";

/**
 * Polls the local engine's `/health` while a local model is selected and
 * returns the `local::` id of the LLM that is actually loaded, or null.
 * The engine unloads idle models, so this is a best-effort live signal.
 */
export function useRunningLocalModel(requestedModelId, { pollMs = 4000 } = {}) {
  const isLocal = String(requestedModelId ?? "").startsWith("local::");
  const [runningModelId, setRunningModelId] = useState(null);

  useEffect(() => {
    if (!isLocal) {
      setRunningModelId(null);
      return undefined;
    }
    let active = true;
    let timer = null;
    const read = async () => {
      try {
        const endpoint =
          getConnectedVooEngineEndpoint() || VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT;
        const health = await fetchVooEngineHealth(endpoint, { timeoutMs: 1500 });
        if (active) {
          setRunningModelId(
            resolveRunningLocalModel(requestedModelId, loadedLocalLlmModelId(health)),
          );
        }
      } catch {
        if (active) setRunningModelId(null);
      }
      if (active) timer = setTimeout(read, pollMs);
    };
    void read();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [isLocal, requestedModelId, pollMs]);

  return runningModelId;
}
