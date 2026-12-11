import { describe, expect, it } from "vitest";
import {
  promptHistoryFromTranscript,
  promptRecallAction,
  recallPrompt,
} from "../../src/canvas/components/agent-panel/composer_history.js";

describe("composer prompt recall", () => {
  it("only recalls at the caret edges and with no menu open", () => {
    expect(promptRecallAction({ key: "ArrowUp", selectionStart: 0, selectionEnd: 0, valueLength: 5 })).toBe("older");
    expect(promptRecallAction({ key: "ArrowUp", selectionStart: 3, selectionEnd: 3, valueLength: 5 })).toBe(null);
    expect(promptRecallAction({ key: "ArrowDown", selectionStart: 5, selectionEnd: 5, valueLength: 5 })).toBe("newer");
    expect(promptRecallAction({ key: "ArrowDown", selectionStart: 2, selectionEnd: 2, valueLength: 5 })).toBe(null);
    expect(promptRecallAction({ key: "ArrowUp", selectionStart: 0, selectionEnd: 0, valueLength: 5, menuOpen: true })).toBe(null);
    expect(promptRecallAction({ key: "ArrowDown", selectionStart: 5, selectionEnd: 5, valueLength: 5, menuOpen: true })).toBe(null);
  });

  it("walks older prompts and restores the draft on the way down", () => {
    const history = ["first", "second"];
    let state = { index: -1, value: null, draft: "my draft" };
    const step = (direction) => {
      state = { ...state, ...recallPrompt({ history, index: state.index, draft: state.draft, direction }) };
      return state;
    };
    expect(step("older")).toMatchObject({ index: 1, value: "second", draft: "my draft" });
    expect(step("older")).toMatchObject({ index: 0, value: "first" });
    expect(step("older")).toMatchObject({ index: 0, value: "first" });
    expect(step("newer")).toMatchObject({ index: 1, value: "second" });
    expect(step("newer")).toMatchObject({ index: -1, value: "my draft" });
    expect(step("newer")).toMatchObject({ index: -1, value: null });
  });

  it("collects user prompts oldest first without consecutive duplicates", () => {
    const transcript = [
      { role: "user", content: "a" },
      { role: "assistant", content: "x" },
      { role: "user", content: "a" },
      { role: "user", content: "b" },
      { role: "user", content: "  " },
      { role: "user", content: "c" },
    ];
    expect(promptHistoryFromTranscript(transcript)).toEqual(["a", "b", "c"]);
  });
});
