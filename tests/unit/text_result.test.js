import { describe, expect, it } from "vitest";
import { collectGeneratedText, textFromTurn } from "../../src/content/text_result.js";

const clockDriver = () => {
  let time = 0;
  return {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  };
};

describe("text result collection", () => {
  it("reads visible text and strips zero-width filler", () => {
    expect(textFromTurn({ innerText: "  hello\u200b  " })).toBe("hello");
    expect(textFromTurn({ textContent: "fallback" })).toBe("fallback");
  });

  it("waits for the newest assistant turn to settle", async () => {
    const driver = clockDriver();
    const turns = [{ textContent: "old answer" }, { innerText: "new answer" }];
    const result = await collectGeneratedText(
      { getAssistantTurns: () => turns, isBusy: () => false },
      { baselineTurns: 1, settleMs: 500, timeoutMs: 5000, ...driver },
    );
    expect(result).toEqual({ text: "new answer" });
  });

  it("does not return an older answer before the baseline", async () => {
    const driver = clockDriver();
    await expect(
      collectGeneratedText(
        { getAssistantTurns: () => [{ innerText: "old" }], isBusy: () => false },
        { baselineTurns: 1, settleMs: 100, timeoutMs: 600, ...driver },
      ),
    ).rejects.toThrow();
  });

  it("keeps waiting while the page is busy", async () => {
    const driver = clockDriver();
    let checks = 0;
    const result = await collectGeneratedText(
      {
        getAssistantTurns: () => [{ innerText: "answer" }],
        isBusy: () => checks++ < 2,
      },
      { settleMs: 300, timeoutMs: 5000, ...driver },
    );
    expect(result).toEqual({ text: "answer" });
  });
});
