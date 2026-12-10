import { collectGeneratedText } from "../../content/text_result.js";
import {
  WEB_AGENT_PROTOCOL,
  formatWebAgentToolResult,
  parseWebAgentReply,
} from "./web_agent_protocol.js";

/** First turn: protocol, available tools, canvas context and the user task. */
export function buildWebAgentPrompt({
  instruction,
  tools = [],
  context = null,
}) {
  const names = tools
    .map((tool) => (typeof tool === "string" ? tool : tool?.name))
    .filter(Boolean);
  return [
    WEB_AGENT_PROTOCOL,
    `Available tools: ${names.join(", ") || "(none)"}`,
    context ? `Canvas context:\n${JSON.stringify(context, null, 2)}` : "",
    `Task: ${String(instruction ?? "").trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Runs a bounded tool loop over a web chat session. The web page supplies text,
 * VOO parses the tool call and executes it with the existing canvas tools.
 */
export async function runWebAgentTurn({
  instruction,
  tools = [],
  context = null,
  adapter,
  sendPrompt,
  executeTool,
  maxSteps = 4,
  timeoutMs = 240000,
  settleMs = 1200,
  sleep,
  now,
}) {
  const steps = [];
  let prompt = buildWebAgentPrompt({ instruction, tools, context });
  for (let step = 0; step < maxSteps; step += 1) {
    const baselineTurns = adapter?.getAssistantTurns?.()?.length ?? 0;
    await sendPrompt(prompt);
    const { text } = await collectGeneratedText(adapter, {
      baselineTurns,
      timeoutMs,
      settleMs,
      sleep,
      now,
    });
    const call = parseWebAgentReply(text);
    if (!call) return { ok: false, error: "invalid_reply", text, steps };
    if (call.tool === "done") {
      return { ok: true, summary: call.args.summary ?? "", steps };
    }
    let result;
    try {
      result = await executeTool(call.tool, call.args);
    } catch (error) {
      result = { ok: false, error: String(error?.message || error) };
    }
    steps.push({ tool: call.tool, args: call.args, result });
    if (result?.ok === false) {
      return { ok: false, error: result.error || "tool_failed", steps };
    }
    prompt = `Tool ${call.tool} returned:\n${formatWebAgentToolResult(call.tool, result)}\nContinue the task.`;
  }
  return { ok: false, error: "max_steps", steps };
}
