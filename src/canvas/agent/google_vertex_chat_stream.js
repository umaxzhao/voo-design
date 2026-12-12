import { readSseJson, CHAT_ERROR, DEFAULT_CONNECT_TIMEOUT_MS, DEFAULT_STREAM_IDLE_TIMEOUT_MS, normalizeToolMessageOrder } from "./chat_stream.js";
import { buildStallDiagnostic, reportStall } from "./stall_diagnostics.js";
import { googleEndpoint, normalizeGoogleModel } from "../../shared/providers/provider_google_adapter.js";
import { creditsBalanceFromPayload, creditsBalanceFromResponse, providerErrorCode } from "../../shared/providers/provider_credentials.js";

/**
 * Simple JSON Schema keywords passed through unchanged. Everything else is
 * dropped by the normalizer: Google rejects unknown fields with a 400
 * ("Unknown name ... Proto field is not repeating").
 */
const VERTEX_PASSTHROUGH_KEYS = [
  "format",
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "pattern",
];

const VERTEX_TYPES = ["object", "array", "string", "number", "integer", "boolean"];

function localRefTarget(root, ref) {
  if (typeof ref !== "string" || !ref.startsWith("#/")) return null;
  let node = root;
  for (const part of ref.slice(2).split("/")) {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!node || typeof node !== "object") return null;
    node = node[key];
  }
  return node;
}

function pickUnionBranch(branches) {
  if (!branches.length) return null;
  const rank = (branch) => {
    const index = VERTEX_TYPES.indexOf(branch?.type);
    return index === -1 ? VERTEX_TYPES.length : index;
  };
  return [...branches].sort((left, right) => rank(left) - rank(right))[0];
}

function mergeSchemas(base, extra) {
  const merged = { ...base, ...extra };
  if (base.properties || extra.properties) {
    merged.properties = { ...(base.properties || {}), ...(extra.properties || {}) };
  }
  const required = [...new Set([...(base.required || []), ...(extra.required || [])])];
  if (required.length) merged.required = required;
  else delete merged.required;
  if (!extra.description && base.description) merged.description = base.description;
  return merged;
}

/**
 * Flattens an OpenAI-style JSON Schema into the subset Gemini function
 * declarations accept: one string `type`, no `anyOf`/`oneOf`/`allOf`, resolved
 * local `$ref`s, string-only enums, and no empty `required` arrays.
 */
export function normalizeVertexSchema(schema, root = schema, seen = new Set()) {
  if (schema === null || schema === undefined) return { type: "string" };
  if (typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map((item) => normalizeVertexSchema(item, root, seen));

  let current = schema;
  if (typeof schema.$ref === "string") {
    if (seen.has(schema.$ref)) return { type: "object", description: schema.description || "Recursive value" };
    const target = localRefTarget(root, schema.$ref);
    if (target) {
      current = { ...target, ...(schema.description ? { description: schema.description } : {}) };
      seen = new Set(seen).add(schema.$ref);
    } else {
      current = { type: "object" };
    }
  }

  if (Array.isArray(current.allOf) && current.allOf.length) {
    let merged = {};
    for (const part of current.allOf) merged = mergeSchemas(merged, normalizeVertexSchema(part, root, seen));
    merged = mergeSchemas(merged, current);
    delete merged.allOf;
    return normalizeVertexSchema(merged, root, seen);
  }

  const union = Array.isArray(current.anyOf)
    ? current.anyOf
    : Array.isArray(current.oneOf)
      ? current.oneOf
      : null;
  if (union && union.length) {
    const isNullOnly = (item) =>
      item?.type === "null" ||
      (Array.isArray(item?.type) && item.type.length > 0 && item.type.every((value) => value === "null"));
    const nullable = union.some(isNullOnly);
    const branches = union
      .filter((item) => !isNullOnly(item))
      .map((item) => normalizeVertexSchema(item, root, seen));
    const out = { ...(pickUnionBranch(branches) || { type: "string" }) };
    if (nullable) out.nullable = true;
    if (current.description) out.description = current.description;
    return out;
  }

  const out = {};
  if (current.description) out.description = current.description;
  for (const key of VERTEX_PASSTHROUGH_KEYS) {
    if (current[key] !== undefined) out[key] = current[key];
  }

  let nullable = current.nullable === true;
  let type = current.type;
  if (Array.isArray(type)) {
    const types = type.filter((item) => item !== "null");
    if (types.length !== type.length) nullable = true;
    type = VERTEX_TYPES.find((item) => types.includes(item)) || types[0];
  }
  if (!type) {
    if (current.properties && typeof current.properties === "object") type = "object";
    else if (current.items) type = "array";
    else if (Array.isArray(current.enum) && current.enum.length && typeof current.enum[0] === "number") type = "number";
    else type = "string";
  }
  if (type === "null") {
    type = "string";
    nullable = true;
  }
  if (!VERTEX_TYPES.includes(type)) type = "string";
  out.type = type;
  if (nullable) out.nullable = true;

  if (type === "object") {
    const properties = {};
    for (const [name, propSchema] of Object.entries(current.properties || {})) {
      properties[name] = normalizeVertexSchema(propSchema, root, seen);
    }
    out.properties = properties;
    const required = Array.isArray(current.required)
      ? [...new Set(current.required.filter((name) => typeof name === "string" && name in properties))]
      : [];
    if (required.length) out.required = required;
  } else if (type === "array") {
    out.items = normalizeVertexSchema(current.items ?? { type: "string" }, root, seen);
  } else if (Array.isArray(current.enum)) {
    const values = current.enum.map((value) => (typeof value === "string" ? value : String(value)));
    if (values.length && new Set(values).size === values.length) out.enum = values;
  }
  return out;
}

/**
 * Checks a tool list against Gemini's function-declaration subset. Runs before
 * the request is sent so an incompatible schema surfaces as a readable error
 * instead of an opaque upstream 400.
 */
export function preflightVertexTools(tools) {
  const issues = [];
  const visit = (node, path) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node.type)) {
      issues.push({ path, message: `type must be one string, got [${node.type.join(", ")}]` });
    } else if (node.type === undefined) {
      issues.push({ path, message: "type is required" });
    }
    for (const key of ["anyOf", "oneOf", "allOf", "$ref", "$defs", "additionalProperties", "$schema"]) {
      if (node[key] !== undefined) {
        issues.push({ path, message: `${key} is not supported by Gemini function declarations` });
      }
    }
    if (node.required !== undefined) {
      if (!Array.isArray(node.required)) issues.push({ path, message: "required must be an array" });
      else if (node.required.length === 0) issues.push({ path, message: "required must not be empty" });
    }
    if (Array.isArray(node.enum) && node.enum.some((value) => typeof value !== "string")) {
      issues.push({ path, message: "enum values must be strings" });
    }
    for (const [name, child] of Object.entries(node.properties || {})) {
      visit(child, `${path}.properties.${name}`);
    }
    if (node.items) visit(node.items, `${path}.items`);
  };
  (tools || []).forEach((entry, index) => {
    const declarations = Array.isArray(entry?.functionDeclarations)
      ? entry.functionDeclarations
      : [entry?.function || entry];
    declarations.forEach((fn, declarationIndex) => {
      if (fn?.parameters) {
        visit(fn.parameters, `tools[${index}].function_declarations[${declarationIndex}].parameters`);
      }
    });
  });
  return { ok: issues.length === 0, issues };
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
        ...(fn.parameters ? { parameters: normalizeVertexSchema(fn.parameters) } : {}),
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
  const requestBody = buildVertexChatBody(messages, tools);
  const preflight = preflightVertexTools(requestBody.tools);
  if (!preflight.ok) {
    const first = preflight.issues[0];
    throw Object.assign(
      new Error(
        `Gemini cannot use this tool schema: ${first.path} - ${first.message}. Update the tool schema or the Gemini adapter.`,
      ),
      { code: "agentToolSchemaUnsupported", issues: preflight.issues },
    );
  }
  const body = JSON.stringify(requestBody);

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
    // Same credits family as the OpenAI-compatible stream: 402 means no
    // credits left, 403 means the model has no price. Both answer with
    // `{ balance, required }`, and the hint table treats modelNotPriced like
    // insufficientCredits, so an unpriced model must not read as a generic
    // HTTP error with no next step.
    const creditsCode = providerErrorCode(parsedError, response.status, true);
    if (
      response.status === 402 ||
      response.status === 403 ||
      parsedError?.error === "insufficientCredits" ||
      parsedError?.code === "insufficientCredits" ||
      parsedError?.error === "modelNotPriced" ||
      parsedError?.code === "modelNotPriced"
    ) {
      const code =
        creditsCode === "modelNotPriced" || creditsCode === "insufficientCredits"
          ? creditsCode
          : response.status === 403
            ? "modelNotPriced"
            : "insufficientCredits";
      // Same as the OpenAI-compatible stream: the body's balance is the only
      // number left when the header is stripped, and the UI caches it.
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
