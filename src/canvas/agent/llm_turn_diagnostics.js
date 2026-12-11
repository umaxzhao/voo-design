/**
 * Redacted, structured diagnostics for one LLM turn.
 *
 * Only counters, ids and lengths are logged - never prompt or completion text -
 * so a log can be shared for debugging without leaking user content.
 */

/** Host only (no path, query or credentials) for a base URL. */
export function redactHost(baseUrl) {
  try {
    return new URL(String(baseUrl)).host;
  } catch {
    return "unknown";
  }
}

/** True for the loopback endpoints of the VOO Local Engine / llama-server. */
export function isLoopbackBaseUrl(baseUrl) {
  try {
    const host = new URL(String(baseUrl)).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "::1";
  } catch {
    return false;
  }
}

/**
 * Classifies a finished turn:
 * - `http_error` / `parse_error` when the transport failed,
 * - `ok` when any text or tool call came back,
 * - `context_overflow` when the model stopped on length or the prompt already
 *   exceeded the known context limit,
 * - `empty_output` otherwise (the silent-empty case).
 */
export function classifyLlmTurn(entry = {}) {
  if (entry.aborted) return "aborted";
  if (entry.httpStatus) return "http_error";
  if (entry.parseError) return "parse_error";
  // Text without a finish reason and without any tool call means the stream
  // ended mid-turn: the reply may be truncated and nothing was committed.
  if (
    (entry.textChars ?? 0) > 0 &&
    !(entry.toolCallCount > 0) &&
    (entry.finishReason === null || entry.finishReason === undefined)
  ) {
    return "incomplete_stream";
  }
  if ((entry.textChars ?? 0) > 0 || (entry.toolCallCount ?? 0) > 0) return "ok";
  const promptTokens = Number(entry.promptTokens);
  const contextLimit = Number(entry.contextLimit);
  if (entry.finishReason === "length") return "context_overflow";
  if (Number.isFinite(promptTokens) && Number.isFinite(contextLimit) && contextLimit > 0 && promptTokens >= contextLimit) {
    return "context_overflow";
  }
  return "empty_output";
}

/** One JSON line per turn, always carrying the classified outcome. */
export function logLlmTurn(entry = {}) {
  const record = {
    event: "agent_llm_turn",
    outcome: classifyLlmTurn(entry),
    model: entry.model ?? null,
    host: entry.host ?? null,
    attempt: entry.attempt ?? 1,
    requestChars: entry.requestChars ?? null,
    promptTokens: entry.promptTokens ?? null,
    completionTokens: entry.completionTokens ?? null,
    contextLimit: entry.contextLimit ?? null,
    finishReason: entry.finishReason ?? null,
    durationMs: entry.durationMs ?? null,
    textChars: entry.textChars ?? 0,
    toolCallCount: entry.toolCallCount ?? 0,
    httpStatus: entry.httpStatus ?? null,
    parseError: entry.parseError ?? null,
    aborted: entry.aborted ?? null,
  };
  // eslint-disable-next-line no-console
  console.info(JSON.stringify(record));
  return record;
}

/**
 * One JSON line per canvas tool call: which tool ran, how long it took, how
 * large its receipt was and whether the document actually changed. Never the
 * arguments or the content, so the line is safe to attach to a QA report.
 */
export function logAgentTool(entry = {}) {
  const record = {
    event: "agent_tool",
    tool: entry.tool ?? null,
    outcome: entry.outcome ?? null,
    durationMs: entry.durationMs ?? null,
    resultChars: entry.resultChars ?? 0,
    changed: entry.changed ?? null,
  };
  // eslint-disable-next-line no-console
  console.info(JSON.stringify(record));
  return record;
}
