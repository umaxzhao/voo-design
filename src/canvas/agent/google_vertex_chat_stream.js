import { readSseJson, CHAT_ERROR, DEFAULT_CONNECT_TIMEOUT_MS, DEFAULT_STREAM_IDLE_TIMEOUT_MS, normalizeToolMessageOrder } from "./chat_stream.js";
import { buildStallDiagnostic, reportStall } from "./stall_diagnostics.js";
import { googleEndpoint, normalizeGoogleModel } from "../../shared/providers/provider_google_adapter.js";
import { creditsBalanceFromResponse } from "../../shared/providers/provider_credentials.js";

/**
 * Strips JSON Schema keywords rejected by Vertex AI function declarations.
 */
function sanitizeVertexSchema(schema) {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(sanitizeVertexSchema);
  const out = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "additionalProperties" || key === "$schema" || key === "default") continue;
    if (key === "properties" && value && typeof value === "object") {
      const props = {};
      for (const [propName, propSchema] of Object.entries(value)) {
        props[propName] = sanitizeVertexSchema(propSchema);
      }
      out.properties = props;
    } else if (key === "items") {
      out.items = sanitizeVertexSchema(value);
    } else if (key === "anyOf" || key === "oneOf") {
      out[key] = Array.isArray(value) ? value.map(sanitizeVertexSchema) : value;
    } else {
      out[key] = value;
    }
  }
  return out;
}

function parseDataUrl(url) {
  if (typeof url !== "string") return null;
  const match = url.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function toVertexParts(content) {
  if (typeof content === "string") {
    return content ? [{ text: content }] : [];
  }
  if (!Array.isArray(content)) return [];
  const parts = [];
  for (const block of content) {
    if (!block) continue;
    if (typeof block === "string") {
      if (block) parts.push({ text: block });
    } else if (block.type === "text" && typeof block.text === "string" && block.text) {
      parts.push({ text: block.text });
    } else if (block.type === "image_url" || block.image_url) {
      const rawUrl = typeof block.image_url === "string" ? block.image_url : block.image_url?.url;
      const inline = parseDataUrl(rawUrl);
      if (inline) {
        parts.push({ inlineData: inline });
      } else if (rawUrl) {
        parts.push({ text: `[image: ${rawUrl}]` });
      }
    }
  }
  return parts;
}

function safeParseJson(raw) {
  if (raw && typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw || "{}"));
    return parsed && typeof parsed === "object" ? parsed : { value: parsed };
  } catch {
    return { raw: String(raw || "") };
  }
}

/**
 * Converts OpenAI-style chat messages + tools into a Vertex AI generateContent body.
 */
export function buildVertexChatBody(messages, tools) {
  const ordered = normalizeToolMessageOrder(messages || []);
  const systemTexts = [];
  const contents = [];
  const toolNameByCallId = new Map();

  for (const msg of ordered) {
    if (!msg) continue;
    if (msg.role === "system") {
      const text = typeof msg.content === "string" ? msg.content : toVertexParts(msg.content).map((p) => p.text || "").join("\n");
      if (text.trim()) systemTexts.push(text.trim());
      continue;
    }
    if (msg.role === "assistant") {
      const parts = toVertexParts(msg.content);
      if (Array.isArray(msg.tool_calls)) {
        for (const call of msg.tool_calls) {
          const name = call?.function?.name || call?.name || "";
          if (!name) continue;
          if (call?.id) toolNameByCallId.set(call.id, name);
          parts.push({
            functionCall: {
              name,
              args: safeParseJson(call?.function?.arguments ?? call?.arguments),
            },
          });
        }
      }
      if (parts.length > 0) contents.push({ role: "model", parts });
      continue;
    }
    if (msg.role === "tool") {
      const name = msg.name || toolNameByCallId.get(msg.tool_call_id) || "tool";
      const responsePayload = safeParseJson(msg.content);
      const part = {
        functionResponse: {
          name,
          response: Array.isArray(responsePayload)
            ? { result: responsePayload }
            : responsePayload,
        },
      };
      const prev = contents[contents.length - 1];
      if (prev && prev.role === "user" && prev.parts.every((p) => p.functionResponse)) {
        prev.parts.push(part);
      } else {
        contents.push({ role: "user", parts: [part] });
      }
      continue;
    }
    const parts = toVertexParts(msg.content);
    if (parts.length > 0) contents.push({ role: "user", parts });
  }

  const body = { contents };
  if (systemTexts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemTexts.join("\n\n") }] };
  }
  if (Array.isArray(tools) && tools.length > 0) {
    const declarations = tools
      .map((entry) => entry?.function || entry)
      .filter((fn) => fn && fn.name)
      .map((fn) => ({
        name: fn.name,
        ...(fn.description ? { description: fn.description } : {}),
        ...(fn.parameters ? { parameters: sanitizeVertexSchema(fn.parameters) } : {}),
      }));
    if (declarations.length > 0) {
      body.tools = [{ functionDeclarations: declarations }];
    }
  }
  return body;
}

/**
 * Streams one Google Vertex AI chat turn via the VOO Cloud gateway.
 * Matches the `streamChatTurn` return contract: `{ text, toolCalls }`.
 */
export async function streamGoogleVertexChatTurn({ config, messages, tools, signal, onText }) {
  if (!config?.apiKey || !config?.baseUrl || !config?.model) {
    throw Object.assign(new Error(CHAT_ERROR.NOT_CONFIGURED), {
      code: CHAT_ERROR.NOT_CONFIGURED,
    });
  }
  signal?.throwIfAborted();
  const model = normalizeGoogleModel(config.model);
  const url = `${googleEndpoint(config.baseUrl, model, "streamGenerateContent")}?alt=sse`;
  const body = JSON.stringify(buildVertexChatBody(messages, tools));

  let response;
  const startedAt = Date.now();
  const connectTimeoutMs = Number(config.connectTimeoutMs) > 0 ? Number(config.connectTimeoutMs) : DEFAULT_CONNECT_TIMEOUT_MS;
  const connectController = new AbortController();
  const connectTimer = setTimeout(() => connectController.abort(), connectTimeoutMs);
  const requestSignal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function"
      ? AbortSignal.any([signal, connectController.signal].filter(Boolean))
      : (signal ?? connectController.signal);
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body,
      signal: requestSignal,
    });
  } catch (error) {
    if (connectController.signal.aborted && !signal?.aborted) {
      reportStall(
        buildStallDiagnostic({
          transport: "google-vertex",
          model: config.model,
          timeoutMs: connectTimeoutMs,
          startedAt,
          lastEvent: null,
          extra: { phase: "connect" },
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
    window.dispatchEvent(new CustomEvent("voo-credits-balance", { detail: { balance: nextBalance } }));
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
  let callCounter = 0;
  const idleTimeoutMs = Number(config.idleTimeoutMs) > 0 ? Number(config.idleTimeoutMs) : DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  const idleController = new AbortController();
  let idleTimer = null;
  let lastEvent = null;
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => idleController.abort(), idleTimeoutMs);
  };
  const combinedSignal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function"
      ? AbortSignal.any([signal, idleController.signal].filter(Boolean))
      : signal;
  armIdle();
  try {
    for await (const event of readSseJson(response.body, combinedSignal, armIdle)) {
      signal?.throwIfAborted();
      const parts = event?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) continue;
      for (const part of parts) {
        if (part?.thought) continue;
        if (typeof part?.text === "string" && part.text) {
          text += part.text;
          onText?.(text);
        }
        if (part?.functionCall?.name) {
          callCounter += 1;
          toolCalls.push({
            id: `vertex_call_${callCounter}`,
            name: part.functionCall.name,
            arguments: JSON.stringify(part.functionCall.args ?? {}),
          });
        }
      }
      lastEvent = { type: text.length > 0 ? "text" : "event", at: Date.now() };
    }
  } catch (error) {
    const stalled = idleController.signal.aborted && !signal?.aborted;
    if (stalled) {
      reportStall(
        buildStallDiagnostic({
          transport: "google-vertex",
          model: config.model,
          timeoutMs: idleTimeoutMs,
          startedAt,
          lastEvent: lastEvent ?? { type: text.length > 0 ? "text" : "none", at: Date.now() },
          extra: { phase: "stream", textChars: text.length, toolCallCount: toolCalls.length },
        }),
      );
      throw Object.assign(new Error("agentStreamStalled"), {
        code: "agentStreamStalled",
        details: { idleTimeoutMs },
      });
    }
    throw error;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
  }
  signal?.throwIfAborted();
  return { text, toolCalls };
}
