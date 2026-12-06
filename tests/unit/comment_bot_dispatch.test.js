if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import { describe, expect, it, vi } from "vitest";
import {
  dispatchCommentToBot,
  insertBotMention,
  parseCommentBotMention,
} from "../../src/canvas/components/comment_bot_dispatch.js";

const SAMPLE_BOTS = [
  { id: "designer", name: "Designer", nameZh: "设计师", color: "#B2FFD6" },
  { id: "copywriter", name: "Copywriter", nameZh: "文案", color: "#FFC9A3" },
];

describe("comment @Bot spatial dispatch", () => {
  it("parses @Bot mentions by English name, Chinese name, id, and generic @bot", () => {
    expect(parseCommentBotMention("Just a normal note", SAMPLE_BOTS)).toBeNull();

    const byName = parseCommentBotMention("@Designer tighten the card padding", SAMPLE_BOTS);
    expect(byName?.bot.id).toBe("designer");
    expect(byName?.instruction).toBe("tighten the card padding");

    const byZh = parseCommentBotMention("@文案 把标题改得更简洁", SAMPLE_BOTS);
    expect(byZh?.bot.id).toBe("copywriter");
    expect(byZh?.instruction).toBe("把标题改得更简洁");

    const generic = parseCommentBotMention("@bot fix alignment here", SAMPLE_BOTS);
    expect(generic?.bot.id).toBe("designer");
    expect(generic?.instruction).toBe("fix alignment here");
  });

  it("inserts or replaces a leading @Bot mention cleanly", () => {
    expect(insertBotMention("Make this darker", "Designer")).toBe("@Designer Make this darker");
    expect(insertBotMention("@Copywriter Make this darker", "Designer")).toBe(
      "@Designer Make this darker",
    );
  });

  it("dispatches headlessly with spatial workArea and commentPin coordinates", () => {
    const events = [];
    const listener = (event) => events.push(event.detail);
    window.addEventListener("voo:agent-dispatch", listener);
    try {
      expect(
        dispatchCommentToBot({
          body: "Normal comment without mention",
          x: 200,
          y: 300,
          bots: SAMPLE_BOTS,
        }),
      ).toBeNull();
      expect(events).toHaveLength(0);

      const editor = {
        getSelectedNodes: vi.fn(() => []),
        setAgentCursor: vi.fn(),
        requestRender: vi.fn(),
      };
      const result = dispatchCommentToBot({
        body: "@Designer align these cards",
        x: 400,
        y: 260,
        threadId: "thread-1",
        editor,
        bots: SAMPLE_BOTS,
      });

      expect(result?.bot.id).toBe("designer");
      expect(result?.context.commentPin).toEqual({ x: 400, y: 260, threadId: "thread-1" });
      expect(result?.context.workArea).toEqual({ x: 240, y: 140, width: 320, height: 240 });
      expect(events).toHaveLength(1);
      expect(events[0].headless).toBe(true);
      expect(events[0].prompt).toContain("align these cards");
    } finally {
      window.removeEventListener("voo:agent-dispatch", listener);
    }
  });
});
