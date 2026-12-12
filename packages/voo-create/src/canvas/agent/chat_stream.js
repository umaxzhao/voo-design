import { abortable } from "./abortable.js";
import { preflightChatRequest, reasoningEffortForTools } from "./agent_request_preflight.js";
import { supportsVision } from "../../shared/providers.js";
import { creditsBalanceFromPayload, creditsBalanceFromResponse, providerErrorCode } from "../../shared/providers/provider_credentials.js";
import {
  classifyLlmTurn,
  isLoopbackBaseUrl,
  logLlmTurn,
  redactHost,
} from "./llm_turn_diagnostics.js";
import { buildStallDiagnostic, reportStall } from "./stall_diagnostics.js";

/**
 * Streams one OpenAI-compatible chat completion and folds it into the reply
 * text plus the tool calls the model asked for. Stateless: the caller owns the
 * conversation.
 */

const DATA_PREFIX = "data:";

/** Default quiet time before a local model stream is treated as stalled. */
const envStreamIdleTimeout = Number(import.meta.env?.VITE_STREAM_IDLE_TIMEOUT_MS);
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS =
  Number.isFinite(envStreamIdleTimeout) && envStreamIdleTimeout > 0
    ? envStreamIdleTimeout
    : 180000;

/**
 * Default time to wait for response headers. The idle timeout only covers a
 * stream that has already started; a model service that accepts the socket
 * and never answers would otherwise leave the run spinning forever.
 */
export const DEFAULT_CONNECT_TIMEOUT_MS = 120000;

/**
 * Anthropic refuses browser-origin requests unless the caller opts in with this
 * header. Electron renderers and the web build are both browser origins.
 */
const ANTHROPIC_HOST = "api.anthropic.com";
const ANTHROPIC_BROWSER_HEADER = "anthropic-dangerous-direct-browser-access";

/** Builds the request headers, adding the browser opt-in only for Anthropic. */
export function buildChatHeaders(config) {
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${config.apiKey}`,
  };
  if (new URL(config.baseUrl).hostname === ANTHROPIC_HOST) {
    headers[ANTHROPIC_BROWSER_HEADER] = "true";
  }
  return headers;
}

export const CHAT_ERROR = Object.freeze({
  NOT_CONFIGURED: "agentNotConfigured",
  HTTP: "agentHttpError",
});

/** Reads an SSE body, yielding each parsed JSON event. Calls onActivity after every byte chunk. */
export async function* readSseJson(body, signal, onActivity) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  let cancellation;
  const cancel = () => {
    try { cancellation ??= Promise.resolve(reader.cancel(signal?.reason)).catch(() => {}); } catch {}
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { value, done } = await abortable(() => reader.read(), signal);
      signal?.throwIfAborted();
      onActivity?.();
      finished = done;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      // Some compatible endpoints close immediately after their last JSON event.
      // Treat EOF as a line boundary so its text/tool call is not silently lost.
      if (done && buffer && !buffer.endsWith("\n")) buffer += "\n";
      let index = buffer.indexOf("\n");
      while (index !== -1) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line.startsWith(DATA_PREFIX)) {
          const payload = line.slice(DATA_PREFIX.length).trim();
          if (payload === "[DONE]") return;
          if (payload) yield JSON.parse(payload);
        }
        index = buffer.indexOf("\n");
      }
      if (done) break;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (!finished) cancel();
    // Do not let a broken source's cancel promise keep the UI generating.
    reader.releaseLock();
  }
}

/** Accumulates streamed tool-call fragments by index. */
function mergeToolCalls(calls, deltas) {
  for (const delta of deltas) {
    const slot = (calls[delta.index ?? 0] ??= {
      id: "",
      name: "",
      arguments: "",
    });
    if (delta.id) slot.id = delta.id;
    if (delta.function?.name) slot.name += delta.function.name;
    if (delta.function?.arguments) slot.arguments += delta.function.arguments;
  }
}

/**
 * Reorders any interleaved user messages after assistant tool_calls so all
 * corresponding tool responses immediately follow the assistant message.
 */
export function normalizeToolMessageOrder(messages) {
  if (!Array.isArray(messages)) return messages;
  const hasMultiTool = messages.some((m) => m?.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 1);
  if (!hasMultiTool) return messages;
  const result = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    result.push(msg);
    if (msg?.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 1) {
      const toolIds = new Set(msg.tool_calls.map((c) => c.id));
      const tools = [];
      const others = [];
      let j = i + 1;
      while (j < messages.length && (messages[j]?.role === "tool" || messages[j]?.role === "user")) {
        if (messages[j]?.role === "tool" && toolIds.has(messages[j]?.tool_call_id)) {
          tools.push(messages[j]);
        } else {
          others.push(messages[j]);
        }
        if (tools.length === toolIds.size) {
          j++;
          break;
        }
        j++;
      }
      if (tools.length > 0) {
        result.push(...tools, ...others);
        i = j - 1;
      }
    }
  }
  return result;
}

/**
 * Strips or converts image_url blocks in messages if the model does not support vision.
 */
export function sanitizeMessagesForModel(messages, model) {
  if (!Array.isArray(messages)) return messages;
  const ordered = normalizeToolMessageOrder(messages);
  if (supportsVision(model)) return ordered;
  return ordered.map((msg) => {
    if (!msg || !Array.isArray(msg.content)) return msg;
    const sanitizedContent = [];
    for (const part of msg.content) {
      if (part && (part.type === "image_url" || part.image_url)) {
        sanitizedContent.push({ type: "text", text: "[image attached]" });
      } else {
        sanitizedContent.push(part);
      }
    }
    return { ...msg, content: sanitizedContent };
  });
}

/**
 * @param {{ config: {apiKey: string, baseUrl: string, model: string},
 *           messages: object[], tools: object[], signal?: AbortSignal,
 *           onText?: (text: string) => void }} options
 * @returns {Promise<{ text: string, toolCalls: {id:string,name:string,arguments:string}[] }>}
 */
export async function streamChatTurn({ config, messages, tools, signal, onText }) {
  return streamChatTurnAttempt({ config, messages, tools, signal, onText, attempt: 1 });
}

async function streamChatTurnAttempt({ config, messages, tools, signal, onText, attempt }) {
  if (!config?.apiKey || !config?.baseUrl || !config?.model) {
    throw Object.assign(new Error(CHAT_ERROR.NOT_CONFIGURED), {
      code: CHAT_ERROR.NOT_CONFIGURED,
    });
  }
  signal?.throwIfAborted();
  const startedAt = Date.now();
  const sanitizedMessages = sanitizeMessagesForModel(messages, config.model);
  const endpointBase = config.baseUrl.replace(/\/+$/, "");
  const reasoningEffort = reasoningEffortForTools(config.model, tools, config.reasoningEffort);
  const preflight = preflightChatRequest({
    model: config.model,
    tools,
    reasoningEffort: config.reasoningEffort,
  });
  if (!preflight.ok) {
    const first = preflight.issues.find((issue) => issue.severity === "error");
    throw Object.assign(new Error(first.message), {
      code: first.code,
      issues: preflight.issues,
    });
  }
  const payload = JSON.stringify({
    model: config.model,
    messages: sanitizedMessages,
    tools,
    stream: true,
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
  });
  const requestChars = payload.length;
  const host = redactHost(endpointBase);
  const logTurn = (fields = {}) => logLlmTurn({
    model: config.model,
    host,
    attempt,
    requestChars,
    durationMs: Date.now() - startedAt,
    contextLimit: config.contextWindow ?? config.maxTokens ?? null,
    ...fields,
  });
  let response;
  const connectTimeoutMs =
    Number(config.connectTimeoutMs) > 0
      ? Number(config.connectTimeoutMs)
      : DEFAULT_CONNECT_TIMEOUT_MS;
  const connectController = new AbortController();
  const connectTimer = setTimeout(() => connectController.abort(), connectTimeoutMs);
  const requestSignal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function"
      ? AbortSignal.any([signal, connectController.signal].filter(Boolean))
      : (signal ?? connectController.signal);
  try {
    response = await fetch(`${endpointBase}/chat/completions`, {
      method: "POST",
      headers: buildChatHeaders(config),
      body: payload,
      signal: requestSignal,
    });
    // If the local VOO engine restarted and invalidated its in-memory session token,
    // transparently re-handshake once and retry instead of surfacing a 401 failure.
    if (response.status === 401 && /^http:\/\/(127\.0\.0\.1|localhost):\d+/i.test(endpointBase)) {
      const origin = new URL(endpointBase).origin;
      const hs = await fetch(`${origin}/auth/handshake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client: "web" }),
        signal,
      }).catch(() => null);
      const hsJson = hs?.ok ? await hs.json().catch(() => null) : null;
      if (hsJson?.token) {
        const refreshedConfig = { ...config, apiKey: hsJson.token };
        response = await fetch(`${endpointBase}/chat/completions`, {
          method: "POST",
          headers: buildChatHeaders(refreshedConfig),
          body: payload,
          signal: requestSignal,
        });
      }
    }
  } catch (error) {
    if (connectController.signal.aborted && !signal?.aborted) {
      reportStall(
        buildStallDiagnostic({
          transport: isLoopbackBaseUrl(endpointBase) ? "local-engine" : "openai-chat",
          model: config.model,
          timeoutMs: connectTimeoutMs,
          startedAt,
          lastEvent: null,
          extra: { phase: "connect", host, endpoint: endpointBase },
        }),
      );
      throw Object.assign(new Error("agentStreamStalled"), {
        code: "agentStreamStalled",
        details: { connectTimeoutMs },
      });
    }
    if (signal?.aborted) throw error;
    const detail = error?.message || String(error);
    throw Object.assign(
      new Error(`Network error calling ${config.model} at ${config.baseUrl}: ${detail}`),
      { code: "agentNetworkError", cause: error, originalMessage: detail },
    );
  } finally {
    clearTimeout(connectTimer);
  }
  const nextBalance = creditsBalanceFromResponse(response);
  if (nextBalance !== null && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("voo-credits-balance", { detail: { balance: nextBalance } }),
    );
  }
  if (!response.ok || !response.body) {
    let errorDetail = "";
    try {
      errorDetail = await response.text();
    } catch {}
    let parsedError = null;
    try {
      parsedError = errorDetail ? JSON.parse(errorDetail) : null;
    } catch {}
    // Carry the server's wait hint so the panel can say how long to back off.
    const retrySeconds = Number(response.headers?.get?.("retry-after"));
    const retryAfterMs =
      Number.isFinite(retrySeconds) && retrySeconds > 0
        ? retrySeconds * 1000
        : undefined;
    // 402 is "no credits left", 403 is "this model has no price": both mean
    // the account or trial cannot pay for this request, and both answer with
    // `{ balance, required }`. The provider layer already maps them that way
    // (provider_credentials.providerErrorCode), and the hint table and error
    // copy treat modelNotPriced as a credits failure too; only this stream
    // recognised 402, so an unpriced model read as a generic HTTP error with
    // no next step and the balance was never cached.
    const creditsCode = providerErrorCode(parsedError, response.status, true);
    if (
      response.status === 402 ||
      response.status === 403 ||
      parsedError?.error === "insufficientCredits" ||
      parsedError?.code === "insufficientCredits" ||
      parsedError?.error === "modelNotPriced" ||
      parsedError?.code === "modelNotPriced"
    ) {
      // Keep the server's own answer when it names one of the two credits
      // codes; anything else on this status falls back to the status meaning.
      const code =
        creditsCode === "modelNotPriced" || creditsCode === "insufficientCredits"
          ? creditsCode
          : response.status === 403
            ? "modelNotPriced"
            : "insufficientCredits";
      // The body's balance is as authoritative as the header: without it the
      // balance line keeps claiming credits remain after the server said none
      // do. The header, when present, has already been reported above.
      const bodyBalance = creditsBalanceFromPayload(parsedError);
      if (
        nextBalance === null &&
        bodyBalance !== null &&
        typeof window !== "undefined"
      ) {
        window.dispatchEvent(
          new CustomEvent("voo-credits-balance", { detail: { balance: bodyBalance } }),
        );
      }
      throw Object.assign(new Error(code), {
        code,
        status: response.status,
        balance: Number.isFinite(Number(parsedError?.balance))
          ? Number(parsedError.balance)
          : undefined,
        required: Number.isFinite(Number(parsedError?.required))
          ? Number(parsedError.required)
          : undefined,
        retryAfterMs,
      });
    }
    const message = errorDetail
      ? `${CHAT_ERROR.HTTP}: ${response.status} - ${errorDetail}`
      : `${CHAT_ERROR.HTTP}: ${response.status}`;
    logTurn({ httpStatus: response.status });
    throw Object.assign(new Error(message), {
      code: CHAT_ERROR.HTTP,
      status: response.status,
      details: errorDetail,
      retryAfterMs,
    });
  }
  let text = "";
  const toolCalls = [];
  let finishReason = null;
  let usage = null;
  const idleTimeoutMs = Number(config.idleTimeoutMs) > 0 ? Number(config.idleTimeoutMs) : DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  const idleController = new AbortController();
  let idleTimer = null;
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => idleController.abort(), idleTimeoutMs);
  };
  const combinedSignal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function"
      ? AbortSignal.any([signal, idleController.signal].filter(Boolean))
      : signal;
  let lastEvent = null;
  armIdle();
  try {
    for await (const event of readSseJson(response.body, combinedSignal, armIdle)) {
      signal?.throwIfAborted();
      // The proxy reports a dropped stream in-band. Treating it as a normal
      // end would silently keep truncated text.
      if (event.error) {
        throw Object.assign(new Error(String(event.error)), {
          code: "streamInterrupted",
        });
      }
      const choice = event.choices?.[0];
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      if (event.usage) usage = event.usage;
      const delta = choice?.delta;
      if (!delta) continue;
      if (typeof delta.content === "string" && delta.content) {
        text += delta.content;
        onText?.(text);
      }
      if (Array.isArray(delta.tool_calls)) mergeToolCalls(toolCalls, delta.tool_calls);
      lastEvent = { type: text.length > 0 ? "text" : "event", at: Date.now() };
    }
  } catch (error) {
    const stalled = idleController.signal.aborted && !signal?.aborted;
    logTurn({
      textChars: text.length,
      toolCallCount: toolCalls.filter(Boolean).length,
      finishReason,
      promptTokens: usage?.prompt_tokens ?? null,
      completionTokens: usage?.completion_tokens ?? null,
      parseError: stalled ? "agentStreamStalled" : error?.message || String(error),
      aborted: Boolean(signal?.aborted),
    });
    if (stalled) {
      reportStall(
        buildStallDiagnostic({
          transport: isLoopbackBaseUrl(endpointBase) ? "local-engine" : "openai-chat",
          model: config.model,
          timeoutMs: idleTimeoutMs,
          startedAt,
          lastEvent: lastEvent ?? { type: text.length > 0 ? "text" : "none", at: Date.now() },
          extra: { phase: "stream", host, endpoint: endpointBase, finishReason, textChars: text.length, toolCallCount: toolCalls.filter(Boolean).length },
        }),
      );
      throw Object.assign(new Error("agentStreamStalled"), {
        code: "agentStreamStalled",
        details: { idleTimeoutMs, finishReason },
      });
    }
    if (signal?.aborted) throw error;
    if (error?.code === "streamInterrupted") throw error;
    // A dropped connection is a stable condition, not a raw socket message.
    throw Object.assign(new Error("networkInterrupted"), {
      code: "networkInterrupted",
      cause: error,
    });
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
  }
  signal?.throwIfAborted();
  const turn = {
    textChars: text.length,
    toolCallCount: toolCalls.filter(Boolean).length,
    finishReason,
    promptTokens: usage?.prompt_tokens ?? null,
    completionTokens: usage?.completion_tokens ?? null,
  };
  const record = logTurn(turn);
  if (record.outcome === "context_overflow") {
    throw Object.assign(new Error("agentContextOverflow"), {
      code: "agentContextOverflow",
      details: record,
    });
  }
  const retryable =
    record.outcome === "empty_output" ||
    // A text-only stream that never finished is a truncated authoring reply:
    // retry once so the model can emit the tool call that commits the design.
    (record.outcome === "incomplete_stream" && Array.isArray(tools) && tools.length > 0);
  if (retryable && attempt === 1 && isLoopbackBaseUrl(endpointBase)) {
    return streamChatTurnAttempt({ config, messages, tools, signal, onText, attempt: 2 });
  }
  return { text, toolCalls: toolCalls.filter(Boolean) };
}
