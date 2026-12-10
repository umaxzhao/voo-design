import { describe, expect, it, vi } from "vitest";
import { classifyToolOutcome, runAgentTurn } from "../../src/canvas/agent/canvas_agent.js";

describe("canvas write receipts", () => {
  it("always accepts read-only tools", () => {
    expect(classifyToolOutcome({ isWrite: false, before: "a", after: "a", result: {} })).toBe("ok");
  });

  it("accepts a write that changed the document", () => {
    expect(classifyToolOutcome({ isWrite: true, before: "a", after: "b", result: {} })).toBe("ok");
  });

  it("accepts a write that returned a receipt even when the fingerprint is unchanged", () => {
    expect(classifyToolOutcome({ isWrite: true, before: "a", after: "a", result: { ok: true, layerId: "l1" } })).toBe("ok");
  });

  it("flags an empty write that changed nothing", () => {
    expect(classifyToolOutcome({ isWrite: true, before: "a", after: "a", result: {} })).toBe("noEffect");
    expect(classifyToolOutcome({ isWrite: true, before: "a", after: "a", result: undefined })).toBe("noEffect");
  });
});

describe("runAgentTurn reports an empty canvas write as a tool failure", () => {
  it("feeds toolNoEffect back to the model instead of pretending the edit landed", async () => {
    const doc = { content: "unchanged" };
    const editor = {
      getDocument: vi.fn(() => doc),
      getDoc: vi.fn(() => doc),
      serialise: vi.fn(() => doc.content),
      beginBatch: vi.fn(),
      endBatch: vi.fn(),
      commit: vi.fn(),
    };
    const previousWindow = globalThis.window;
    globalThis.window = new EventTarget();
    globalThis.window.__vooEditor = editor;
    try {
      const seenToolMessages = [];
      let step = 0;
      const streamStep = vi.fn(async ({ messages }) => {
        step += 1;
        for (const message of messages) {
          if (message.role === "tool") seenToolMessages.push(String(message.content));
        }
        if (step === 1) {
          return { text: "", toolCalls: [{ id: "call_1", name: "build_layout", arguments: "{}" }] };
        }
        return { text: "I could not apply the layout.", toolCalls: [] };
      });
      const toolEvents = [];
      await runAgentTurn({
        config: { apiKey: "test", baseUrl: "http://test", model: "test" },
        history: [],
        userText: "add a header",
        tools: [],
        executeTool: vi.fn(async () => ({})),
        streamStep,
        onToolEvent: (event) => toolEvents.push(event.status),
      });
      expect(seenToolMessages.some((content) => content.includes("toolNoEffect"))).toBe(true);
      expect(toolEvents).toContain("failed");
    } finally {
      globalThis.window = previousWindow;
    }
  });

  it("keeps reporting receipt noEffect across a long empty-write session", async () => {
    const doc = { content: "unchanged" };
    const editor = {
      getDocument: vi.fn(() => doc),
      getDoc: vi.fn(() => doc),
      serialise: vi.fn(() => doc.content),
      beginBatch: vi.fn(),
      endBatch: vi.fn(),
      commit: vi.fn(),
    };
    const previousWindow = globalThis.window;
    globalThis.window = new EventTarget();
    globalThis.window.__vooEditor = editor;
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const emptyWrites = 10;
      const fedBack = [];
      const streamStep = vi.fn(async ({ messages }) => {
        for (const message of messages) {
          if (message.role === "tool" && String(message.content).includes("toolNoEffect")) fedBack.push(message.tool_call_id);
        }
        const step = streamStep.mock.calls.length;
        if (step <= emptyWrites) {
          return { text: "", toolCalls: [{ id: `call_${step}`, name: "build_layout", arguments: "{}" }] };
        }
        return { text: "The canvas is not accepting writes.", toolCalls: [] };
      });
      const reply = await runAgentTurn({
        config: { apiKey: "test", baseUrl: "http://test", model: "test" },
        history: [],
        userText: "add a header",
        tools: [],
        executeTool: vi.fn(async () => ({})),
        streamStep,
        maxSteps: emptyWrites + 4,
      });
      const receipts = log.mock.calls
        .map(([line]) => { try { return JSON.parse(line); } catch { return null; } })
        .filter((entry) => entry?.event === "agent_tool");
      expect(receipts).toHaveLength(emptyWrites);
      expect(receipts.every((entry) => entry.outcome === "noEffect" && entry.changed === false)).toBe(true);
      expect(new Set(fedBack).size).toBe(emptyWrites);
      expect(reply).toContain("not accepting writes");
    } finally {
      log.mockRestore();
      globalThis.window = previousWindow;
    }
  });
});
