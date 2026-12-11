import { describe, expect, it } from "vitest";
import { findRetryTarget, historyBeforeRetry } from "../../src/canvas/agent/retry_target.js";

const user = { kind: "text", role: "user", content: "make a poster" };
const tool = { kind: "tool", call: { id: "t1" } };
const assistant = { kind: "text", role: "assistant", content: "done" };

describe("retry target", () => {
  it("points at the last assistant reply and its user prompt", () => {
    const target = findRetryTarget([
      { kind: "text", role: "user", content: "older" },
      { kind: "text", role: "assistant", content: "older answer" },
      user,
      tool,
      assistant,
      tool,
    ]);
    expect(target).toMatchObject({
      userIndex: 2,
      assistantIndex: 4,
      prompt: "make a poster",
      previousAnswer: assistant,
    });
    expect(target.tail).toEqual([tool, assistant, tool]);
  });

  it("returns null without a user/assistant pair", () => {
    expect(findRetryTarget([])).toBe(null);
    expect(findRetryTarget([user])).toBe(null);
    expect(findRetryTarget([assistant])).toBe(null);
  });

  it("drops the last conversation pair before re-sending", () => {
    const history = [
      { role: "user", content: "older" },
      { role: "assistant", content: "older answer" },
      { role: "user", content: "make a poster" },
      { role: "assistant", content: "done" },
    ];
    expect(historyBeforeRetry(history)).toEqual([
      { role: "user", content: "older" },
      { role: "assistant", content: "older answer" },
    ]);
  });
});
