/**
 * A small, model-facing protocol for using a web chat session as a canvas
 * agent. Web chats have no native tool calls, so the model answers with one
 * JSON object and VOO executes it.
 */
export const WEB_AGENT_PROTOCOL = [
  "You operate the VOO canvas through tools.",
  'Reply with exactly one JSON object: {"tool":"<name>","args":{...}}.',
  "Use only the tools listed in the request. Do not wrap the JSON in prose.",
  'When the task is done reply with {"tool":"done","args":{"summary":"..."}}.',
].join("\n");

function candidateJson(text) {
  const value = String(text ?? "").trim();
  if (!value) return "";
  const fenced = value.match(/```(?:json)?\s*([\s\S]+?)\s*```/i);
  if (fenced) return fenced[1].trim();
  const start = value.indexOf("{");
  const end = value.lastIndexOf("}");
  if (start >= 0 && end > start) return value.slice(start, end + 1);
  return "";
}

/**
 * Parses one tool call from a web-chat reply. Returns null for prose, invalid
 * JSON, or a shape the executor must not receive.
 */
export function parseWebAgentReply(text) {
  const json = candidateJson(text);
  if (!json) return null;
  let value;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const tool = value.tool ?? value.name;
  const args = value.args ?? value.arguments ?? {};
  if (typeof tool !== "string" || !tool.trim()) return null;
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  return { tool: tool.trim(), args };
}

/** Model-facing result of one executed tool call. */
export function formatWebAgentToolResult(tool, result) {
  return JSON.stringify(
    {
      tool,
      ok: result?.ok !== false,
      result: result?.ok === false ? undefined : result,
      error: result?.ok === false ? result?.error || "tool_failed" : undefined,
    },
    null,
    2,
  );
}
