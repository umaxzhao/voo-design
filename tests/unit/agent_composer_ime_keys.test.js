// While an IME composition owns the keyboard, the agent composer must stand
// down: Escape cancels the composition (it must not cancel the running turn or
// close the panel), Enter confirms a candidate (it must not send), arrows pick
// a candidate (they must not recall an older prompt) and ⌘K must not steal
// focus mid-composition. The layers tree, the rename field and the editor
// shortcut stage already take isComposingEvent; the composer's handlers were
// the remaining ones that read the key without asking whether an IME owned it.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { composerKeyAction } from "../../src/canvas/components/agent-panel/composer_keyboard.js";
import { promptRecallAction } from "../../src/canvas/components/agent-panel/composer_history.js";

describe("agent composer leaves composing keys to the IME", () => {
  it("does not cancel a turn or close the panel on Escape while composing", () => {
    expect(composerKeyAction({ key: "Escape", isComposing: true, busy: true })).toBe("none");
    expect(composerKeyAction({ key: "Escape", isComposing: true })).toBe("none");
  });

  it("keeps Escape's cancel/close outside composition", () => {
    expect(composerKeyAction({ key: "Escape", busy: true })).toBe("cancel");
    expect(composerKeyAction({ key: "Escape" })).toBe("close");
  });

  it("does not send or focus on keys the IME owns", () => {
    expect(composerKeyAction({ key: "Enter", isComposing: true })).toBe("none");
    expect(composerKeyAction({ key: "k", metaKey: true, isComposing: true })).toBe("none");
    expect(composerKeyAction({ key: "K", ctrlKey: true, isComposing: true })).toBe("none");
  });

  it("does not recall prompt history for arrows while composing", () => {
    const atStart = { key: "ArrowUp", selectionStart: 0, selectionEnd: 0, valueLength: 5 };
    expect(promptRecallAction({ ...atStart, isComposing: true })).toBe(null);
    const atEnd = { key: "ArrowDown", selectionStart: 5, selectionEnd: 5, valueLength: 5 };
    expect(promptRecallAction({ ...atEnd, isComposing: true })).toBe(null);
    // Outside composition both edges still recall.
    expect(promptRecallAction(atStart)).toBe("older");
    expect(promptRecallAction(atEnd)).toBe("newer");
  });

  it("wires the composing flag into the panel handlers", () => {
    const source = readFileSync(
      "src/canvas/components/agent-panel/agent_panel_view.jsx",
      "utf8",
    );
    // The section-level Escape handler and the Cmd/Ctrl+K listener must both
    // pass the flag, and the recall path must forward it as well.
    expect(source).toMatch(/onKeyDown=\{\(event\) => \{[\s\S]*?composerKeyAction\(\{ key: event\.key, busy, isComposing/);
    expect(source).toMatch(/const onShortcut = \(event\) => \{[\s\S]*?composerKeyAction\(\{[\s\S]*?isComposing:/);
    expect(source).toMatch(/promptRecallAction\(\{[\s\S]*?isComposing/);
  });
});
