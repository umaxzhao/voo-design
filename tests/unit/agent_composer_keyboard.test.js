import { describe, expect, it } from "vitest";
import { composerKeyAction } from "../../src/canvas/components/agent-panel/composer_keyboard.js";

describe("agent composer keyboard model", () => {
  it("sends on Enter and keeps Shift+Enter as a newline", () => {
    expect(composerKeyAction({ key: "Enter" })).toBe("send");
    expect(composerKeyAction({ key: "Enter", shiftKey: true })).toBe("newline");
    expect(composerKeyAction({ key: "Enter", isComposing: true })).toBe("none");
  });

  it("cancels a running turn on Escape and closes when idle", () => {
    expect(composerKeyAction({ key: "Escape", busy: true })).toBe("cancel");
    expect(composerKeyAction({ key: "Escape" })).toBe("close");
  });

  it("focuses the composer on Cmd/Ctrl+K only", () => {
    expect(composerKeyAction({ key: "k", metaKey: true })).toBe("focus");
    expect(composerKeyAction({ key: "K", ctrlKey: true })).toBe("focus");
    expect(composerKeyAction({ key: "k" })).toBe("none");
    expect(composerKeyAction({ key: "k", metaKey: true, shiftKey: true })).toBe("none");
    expect(composerKeyAction({ key: "k", metaKey: true, altKey: true })).toBe("none");
  });
});
