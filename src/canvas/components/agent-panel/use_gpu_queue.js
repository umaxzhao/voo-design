import { useEffect, useState } from "react";
import { resolveVooEngineEndpoint } from "../../../shared/voo_engine_client.js";
import { isLoopbackUrl } from "../../../shared/local_transport.js";
import { isPairedRemoteServerUrl } from "../../../shared/remote_server_client.js";

const EMPTY = Object.freeze({ known: false, running: null, queued: [], memory: null });

/** Polls the local engine's GPU queue while a generation is active. */
// Short queue waits (a second or two) must not slip between polls, so the
// chip samples faster than the engine's own queue changes.
export const DEFAULT_GPU_QUEUE_POLL_MS = 750;

export function useGpuQueue({ active, pollMs = DEFAULT_GPU_QUEUE_POLL_MS, endpoint } = {}) {
  const [state, setState] = useState(EMPTY);
  useEffect(() => {
    if (!active) {
      setState(EMPTY);
      return undefined;
    }
    let cancelled = false;
    let timer = null;
    // Resolved once per activation: the queue may only go to the bound engine
    // (or the supported default when nothing is configured), never to an
    // arbitrary host.
    let base = endpoint || null;
    const tick = async () => {
      if (!base) base = await resolveVooEngineEndpoint({ timeoutMs: 1500 });
      if (base && !isLoopbackUrl(base) && !isPairedRemoteServerUrl(base)) base = null;
      if (!base) {
        if (!cancelled) setState((prev) => ({ ...prev, known: false }));
      } else {
        try {
          const res = await fetch(`${base.replace(/\/+$/, "")}/queue`, { cache: "no-store" });
          const json = await res.json();
          if (!cancelled) {
            setState({
              known: true,
              running: json.running ?? null,
              queued: Array.isArray(json.queued) ? json.queued : [],
              memory: json.memory ?? null,
            });
          }
        } catch {
          // Engine restarting or offline: keep the last state, mark it unknown,
          // and keep polling so the panel recovers on its own.
          if (!cancelled) setState((prev) => ({ ...prev, known: false }));
        }
      }
      if (!cancelled) timer = setTimeout(tick, pollMs);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, pollMs, endpoint]);
  return state;
}

/** Pure label for the queue chip; exported for unit tests. */
export function gpuQueueLabel(state, t = (key) => key) {
  if (!state?.known) return t("agent.queue.unknown");
  const base = state.running ? t("agent.queue.running") : t("agent.queue.waiting");
  const queued = state.queued?.length ?? 0;
  const label = queued > 0 ? `${base} (${t("agent.queue.queued")} ${queued})` : base;
  const memory = state.memory;
  if (memory?.available && memory.pressure === "critical") {
    return `${label} · ${t("agent.queue.vramCritical")}`;
  }
  if (memory?.available && memory.pressure === "low") {
    return `${label} · ${t("agent.queue.vramLow")}`;
  }
  return label;
}
