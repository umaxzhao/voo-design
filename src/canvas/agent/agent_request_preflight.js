/**
 * Per-model preflight for VOO Cloud chat completions.
 *
 * Two upstream 400/403s are cheaper to explain here than after a round trip:
 * OpenAI reasoning models that reject `reasoning_effort` alongside function
 * tools, and models the VOO Cloud gateway has no price for.
 */

/**
 * OpenAI reasoning models that answer `400 Function tools with reasoning_effort
 * are not supported ... set reasoning_effort to 'none'` on /v1/chat/completions.
 * Observed for gpt-6-luna on 2026-12-11.
 */
const REASONING_WITH_TOOLS_UNSUPPORTED = new Set(["gpt-6-luna"]);

/**
 * Models the VOO Cloud gateway answered with `403 {"error":"modelNotPriced"}`.
 * The price table lives in the gateway, not this repo; until it is fixed the
 * client fails fast with a readable message instead of an opaque 403. Remove an
 * id here once the gateway prices it. Observed for gpt-6.2-sol on 2026-12-11.
 */
export const KNOWN_UNPRICED_MODELS = new Set(["gpt-6.2-sol"]);

/** Strips a provider prefix (`credits::`, `openai::`, `codex:`) from a model id. */
export function modelIdOf(model) {
  const raw = String(model ?? "").trim();
  if (raw.includes("::")) return raw.slice(raw.lastIndexOf("::") + 2);
  return raw.replace(/^(?:codex|claude|antigravity):/i, "");
}

/**
 * The effort actually sent on the wire. Function tools require `none` for the
 * models that reject reasoning, regardless of the stored preference.
 */
export function reasoningEffortForTools(model, tools, requestedEffort) {
  if (!Array.isArray(tools) || tools.length === 0) return requestedEffort;
  if (REASONING_WITH_TOOLS_UNSUPPORTED.has(modelIdOf(model))) return "none";
  return requestedEffort;
}

/** Returns `{ ok, issues }`; each issue has a `code`, `severity` and a readable `message`. */
export function preflightChatRequest({ model, tools, reasoningEffort } = {}) {
  const id = modelIdOf(model);
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const issues = [];

  if (
    hasTools &&
    REASONING_WITH_TOOLS_UNSUPPORTED.has(id) &&
    reasoningEffort &&
    reasoningEffort !== "none"
  ) {
    issues.push({
      code: "reasoningWithToolsUnsupported",
      severity: "corrected",
      message: `${id} does not support reasoning_effort together with function tools on /v1/chat/completions; the request uses reasoning_effort "none".`,
    });
  }
  if (KNOWN_UNPRICED_MODELS.has(id)) {
    issues.push({
      code: "modelNotPriced",
      severity: "error",
      message: `${id} has no price configured in the VOO Cloud gateway (403 modelNotPriced). Pick another model or ask an administrator to add its price.`,
    });
  }
  return { ok: !issues.some((issue) => issue.severity === "error"), issues };
}
