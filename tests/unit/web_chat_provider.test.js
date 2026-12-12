import { describe, expect, it, vi } from "vitest";
import {
  buildWebAgentPrompt,
  runWebAgentTurn,
} from "../../src/canvas/agent/web_chat_provider.js";

const clock = () => {
  let time = 0;
  return { now: () => time, sleep: async (ms) => { time += ms; } };
};

const session = (replies) => {
  const turns = [];
  const queue = [...replies];
  return {
    turns,
    adapter: {
      getAssistantTurns: () => turns,
      isBusy: () => false,
    },
    sendPrompt: vi.fn(async () => {
      turns.push({ innerText: queue.shift() ?? "" });
    }),
  };
};

const run = (replies, options = {}) => {
  const { adapter, sendPrompt } = session(replies);
  return runWebAgentTurn({
    instruction: "make a card",
    tools: ["create_frame", "move_layer"],
    adapter,
    sendPrompt,
    executeTool: vi.fn(),
    settleMs: 100,
    timeoutMs: 5000,
    ...clock(),
    ...options,
  });
};

describe("web chat provider", () => {
  it("builds a prompt with protocol, tools and context", () => {
    const prompt = buildWebAgentPrompt({
      instruction: "move the card",
      tools: ["move_layer"],
      context: { selected: ["n1"] },
    });
    expect(prompt).toContain('"tool"');
    expect(prompt).toContain("Available tools: move_layer");
    expect(prompt).toContain('"selected"');
    expect(prompt).toContain("Task: move the card");
  });

  it("executes a tool and continues until done", async () => {
    const executeTool = vi
      .fn()
      .mockResolvedValue({ ok: true, id: "frame-1" });
    const result = await run(
      [
        '{"tool":"create_frame","args":{"width":320}}',
        '{"tool":"done","args":{"summary":"card ready"}}',
      ],
      { executeTool },
    );
    expect(result).toMatchObject({ ok: true, summary: "card ready" });
    expect(result.steps).toHaveLength(1);
    expect(executeTool).toHaveBeenCalledWith("create_frame", { width: 320 });
  });

  it("stops on a reply that is not a tool call", async () => {
    const result = await run(["I cannot help with that."]);
    expect(result).toMatchObject({ ok: false, error: "invalid_reply" });
  });

  it("stops after a failed tool and reports its code", async () => {
    const executeTool = vi.fn().mockResolvedValue({ ok: false, error: "NO_LAYER" });
    const result = await run(
      ['{"tool":"move_layer","args":{"id":"missing"}}'],
      { executeTool },
    );
    expect(result).toMatchObject({ ok: false, error: "NO_LAYER" });
    expect(result.steps).toHaveLength(1);
  });

  it("bounds a model that never finishes", async () => {
    const executeTool = vi.fn().mockResolvedValue({ ok: true });
    const result = await run(
      [
        '{"tool":"create_frame","args":{}}',
        '{"tool":"create_frame","args":{}}',
        '{"tool":"create_frame","args":{}}',
      ],
      { executeTool, maxSteps: 2 },
    );
    expect(result).toMatchObject({ ok: false, error: "max_steps" });
    expect(executeTool).toHaveBeenCalledTimes(2);
  });
});
