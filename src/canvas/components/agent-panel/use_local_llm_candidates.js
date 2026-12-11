import { useEffect, useState } from "react";
import {
  fetchVooEngineLlmCandidates,
  getConnectedVooEngineEndpoint,
} from "../../../shared/voo_engine_client.js";
import { VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT } from "../../../shared/local_engine_contract.js";

/**
 * Installed local LLM candidates (size, fit) from the engine. Read once and on
 * window focus; the values only change when models are installed or removed.
 */
export function useLocalLlmCandidates(enabled = true) {
  const [snapshot, setSnapshot] = useState(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    const read = async () => {
      try {
        const endpoint =
          getConnectedVooEngineEndpoint() || VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT;
        const result = await fetchVooEngineLlmCandidates(endpoint, { timeoutMs: 2000 });
        if (active && result?.ok) setSnapshot(result);
      } catch {
        // Engine offline: the picker simply keeps its plain labels.
      }
    };
    void read();
    window.addEventListener("focus", read);
    return () => {
      active = false;
      window.removeEventListener("focus", read);
    };
  }, [enabled]);

  return snapshot;
}
