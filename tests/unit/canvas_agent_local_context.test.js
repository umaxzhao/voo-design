import { expect, it, vi } from "vitest";
import {
  compactToolResultForLocalContext,
  runAgentTurn,
  trimMessagesForLocalContext,
} from "../../src/canvas/agent/canvas_agent.js";

it("compacts oversized inspect_layout / inspect_layer_tree JSON payloads for local 32K context", () => {
  const bigTree = {
    frameId: "root",
    layers: Array.from({ length: 160 }, (_, i) => ({
      id: `layer-${i}`,
      name: `section-item-${i}`,
      kind: "group",
      src: `data:image/png;base64,${"A".repeat(800)}`,
      children: Array.from({ length: 6 }, (_, j) => ({
        id: `child-${i}-${j}`,
        text: `Sample long description text ${i}-${j}`.repeat(4),
      })),
    })),
  };
  const raw = JSON.stringify(bigTree);
  expect(raw.length).toBeGreaterThan(100000);
  const compacted = compactToolResultForLocalContext("inspect_layer_tree", raw, 9000);
  expect(compacted.length).toBeLessThanOrEqual(9000);
  expect(compacted).not.toContain("data:image/png;base64,AAAA");
  expect(compacted).toContain("_truncatedForLocalContext");
});

it("trims message history and older tool payloads before calling local 32K models", () => {
  const messages = [
    { role: "system", content: "S".repeat(12000) },
    { role: "user", content: "old turn 1" },
    { role: "assistant", content: "A".repeat(4000) },
    { role: "tool", tool_call_id: "t1", content: "T".repeat(25000) },
    { role: "user", content: "optimize selected layout" },
    { role: "tool", tool_call_id: "t2", content: "X".repeat(25000) },
  ];
  trimMessagesForLocalContext(messages, 40000);
  const total = messages.reduce((s, m) => s + String(m.content || "").length, 0);
  expect(total).toBeLessThanOrEqual(40000);
  expect(messages[0].role).toBe("system");
  expect(messages.some((m) => m.content === "optimize selected layout")).toBe(true);
});

it("automatically compacts context and retries once when a local 32K server throws exceed_context_size_error", async () => {
  let attempts = 0;
  const seenLengths = [];
  const streamStep = vi.fn(async ({ messages }) => {
    attempts += 1;
    seenLengths.push(messages.reduce((s, m) => s + String(m.content || "").length, 0));
    if (attempts === 1) {
      return {
        text: "",
        toolCalls: [{ id: "c1", name: "inspect_layout", arguments: "{}" }],
      };
    }
    if (attempts === 2) {
      throw new Error('agentHttpError: 400 - {"error":{"type":"exceed_context_size_error","n_prompt_tokens":36994,"n_ctx":32768}}');
    }
    return { text: "已完成排版优化", toolCalls: [] };
  });
  const reply = await runAgentTurn({
    userText: "优化选中区域的排版层次、间距和对齐",
    config: { providerId: "local", model: "local::qwen4-35b-a3b-iq4xs" },
    tools: [{ type: "function", function: { name: "inspect_layout", parameters: { type: "object", properties: {} } } }],
    executeTool: async () => ({ layers: Array.from({ length: 150 }, (_, i) => ({ id: `n${i}`, label: "x".repeat(300) })) }),
    streamStep,
    history: Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "H".repeat(750) })),
  });
  expect(reply).toBe("已完成排版优化");
  expect(attempts).toBe(3);
  expect(seenLengths[2]).toBeLessThan(seenLengths[1]);
});

it("prunes oldest active-turn assistant(tool_calls)+tool rounds so 55+ step Optimize Layout stays under 32K chars", () => {
  const messages = [
    { role: "system", content: "S".repeat(8000) },
    { role: "user", content: "优化选中区域的排版层次、间距和对齐" },
  ];
  for (let i = 0; i < 55; i += 1) {
    messages.push({
      role: "assistant",
      content: null,
      tool_calls: [{ id: `tc-${i}`, type: "function", function: { name: "mutate_layer_layout", arguments: JSON.stringify({ layerId: `f84e408f-e037-4b1a-b46a-54733d1e${String(i).padStart(4, "0")}`, x: i * 10, y: i * 20 }) } }],
    });
    messages.push({
      role: "tool",
      tool_call_id: `tc-${i}`,
      content: JSON.stringify({ ok: true, layer: `f84e408f-${i}`, details: "D".repeat(900) }),
    });
  }
  trimMessagesForLocalContext(messages, 32000);
  const total = messages.reduce((s, m) => s + String(m.content || "").length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);
  expect(total).toBeLessThanOrEqual(32000);
  expect(messages[0].role).toBe("system");
  expect(messages[1].role).toBe("user");
  expect(messages.at(-1).tool_call_id).toBe("tc-54");
});

it("brings the prompt under the budget when only the system prompt is oversized", () => {
  // The retry budget can be smaller than the old fixed 10K system cap: with a
  // 9K system prompt and a short active turn there is nothing else to drop, so
  // the system prompt itself has to fit the remaining budget.
  const user = "优化选中区域的排版层次、间距和对齐";
  const messages = [
    { role: "system", content: "S".repeat(9000) },
    { role: "user", content: user },
    { role: "assistant", content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "inspect_layout", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "t1", content: "T".repeat(1500) },
  ];
  trimMessagesForLocalContext(messages, 6000);
  const total = messages.reduce((s, m) => s + String(m.content || "").length, 0);
  expect(total).toBeLessThanOrEqual(6000);
  expect(messages[0].role).toBe("system");
  expect(messages.some((m) => m.content === user)).toBe(true);
});
