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
});
