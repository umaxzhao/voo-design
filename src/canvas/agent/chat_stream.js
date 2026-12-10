import { abortable } from "./abortable.js";
import { supportsVision } from "../../shared/providers.js";
import { creditsBalanceFromResponse } from "../../shared/providers/provider_credentials.js";
import { buildOpenAIResponsesBody, openAIResponsesDelta } from "./openai_responses_protocol.js";

/**
 * Streams one OpenAI-compatible chat completion and folds it into the reply
 * text plus the tool calls the model asked for. Stateless: the caller owns the
 * conversation.
 */

const DATA_PREFIX = "data:";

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

/** Reads an SSE body, yielding each parsed JSON event. */
export async function* readSseJson(body, signal) {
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
  if (!config?.apiKey || !config?.baseUrl || !config?.model) {
    throw Object.assign(new Error(CHAT_ERROR.NOT_CONFIGURED), {
      code: CHAT_ERROR.NOT_CONFIGURED,
    });
  }
  signal?.throwIfAborted();
  const endpointBase = config.baseUrl.replace(/\/+$/, "");
  const responses = config.protocol === "openai-responses";
  const url = `${endpointBase}${responses ? "/responses" : "/chat/completions"}`;
  const payload = JSON.stringify(responses
    ? buildOpenAIResponsesBody(config.model, normalizeToolMessageOrder(messages), tools)
    : { model: config.model, messages: sanitizeMessagesForModel(messages, config.model), tools, stream: true });
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: buildChatHeaders(config),
      body: payload,
      signal,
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
        response = await fetch(url, {
          method: "POST",
          headers: buildChatHeaders(refreshedConfig),
          body: payload,
          signal,
        });
      }
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    const detail = error?.message || String(error);
    throw Object.assign(
      new Error(`Network error calling ${config.model} at ${config.baseUrl}: ${detail}`),
      { code: "agentNetworkError", cause: error, originalMessage: detail },
    );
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
    if (
      response.status === 402 ||
      parsedError?.error === "insufficientCredits" ||
      parsedError?.code === "insufficientCredits"
    ) {
      throw Object.assign(new Error("insufficientCredits"), {
        code: "insufficientCredits",
        status: response.status,
        balance: Number.isFinite(Number(parsedError?.balance))
          ? Number(parsedError.balance)
          : undefined,
        required: Number.isFinite(Number(parsedError?.required))
          ? Number(parsedError.required)
          : undefined,
      });
    }
    const message = errorDetail
      ? `${CHAT_ERROR.HTTP}: ${response.status} - ${errorDetail}`
      : `${CHAT_ERROR.HTTP}: ${response.status}`;
    throw Object.assign(new Error(message), {
      code: CHAT_ERROR.HTTP,
      status: response.status,
      details: errorDetail,
    });
  }
  let text = "";
  const toolCalls = [];
  for await (const event of readSseJson(response.body, signal)) {
    signal?.throwIfAborted();
    const delta = responses ? openAIResponsesDelta(event) : event.choices?.[0]?.delta;
    if (!delta) continue;
    if (typeof delta.content === "string" && delta.content) {
      text += delta.content;
      onText?.(text);
    }
    if (Array.isArray(delta.tool_calls)) mergeToolCalls(toolCalls, delta.tool_calls);
  }
  signal?.throwIfAborted();
  return { text, toolCalls: toolCalls.filter(Boolean) };
}
