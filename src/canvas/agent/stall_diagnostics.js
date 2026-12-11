/**
 * One shape for "the model stopped answering" across every transport.
 *
 * Each transport knows different things about its own stall (HTTP status,
 * bridge state, child process), but the shared fields are always the same so a
 * log line from the CLI bridge, the OpenAI-compatible stream, the local engine
 * or Gemini can be compared without a decoder per transport.
 *
 * Counters and identifiers only - never prompt or completion text.
 */

export const STALL_EVENT = "agent_stream_stall";

/**
 * @param {{
 *   event?: string,
 *   transport: string,
 *   model?: string|null,
 *   timeoutMs?: number|null,
 *   startedAt?: number|null,
 *   lastEvent?: { type: string, at: number }|null,
 *   extra?: Record<string, unknown>,
 * }} entry
 */
export function buildStallDiagnostic({
  event = STALL_EVENT,
  transport,
  model = null,
  timeoutMs = null,
  startedAt = null,
  lastEvent = null,
  extra = {},
} = {}) {
  const now = Date.now();
  return {
    event,
    transport: transport ?? "unknown",
    model: model ?? null,
    timeoutMs: Number(timeoutMs) > 0 ? Number(timeoutMs) : null,
    elapsedMs: startedAt ? now - startedAt : null,
    lastEventType: lastEvent?.type ?? "none",
    lastEventAgeMs: lastEvent ? now - lastEvent.at : null,
    ...extra,
  };
}

/** Hands the diagnostic to the caller and writes one JSON line. */
export function reportStall(diagnostic, onStall) {
  try {
    onStall?.(diagnostic);
  } catch {}
  try {
    // eslint-disable-next-line no-console
    console.warn(JSON.stringify(diagnostic));
  } catch {}
  return diagnostic;
}
