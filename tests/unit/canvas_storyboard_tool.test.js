import { afterEach, describe, expect, it, vi } from "vitest";
import { editStoryboard, STORYBOARD_TOOL_EXECUTORS } from "../../src/canvas/agent/canvas_tools_storyboard.js";

if (typeof globalThis.window === "undefined") globalThis.window = {};
afterEach(() => { delete globalThis.window.__vooStoryboard; });

describe("storyboard_edit agent tool", () => {
  it("forwards one validated operation to the live Storyboard bridge", async () => {
    const edit = vi.fn((operation) => ({
      shots: [{ id: "a", index: 0 }],
      srt: "1\n00:00:00,000 --> 00:00:01,000\nHi\n",
      canUndo: operation.op !== "read",
      canRedo: false,
    }));
    globalThis.window.__vooStoryboard = { edit };
    const result = await editStoryboard({ op: "caption", index: 0, text: "Hi" });
    expect(edit).toHaveBeenCalledWith({ op: "caption", index: 0, text: "Hi" });
    expect(result).toMatchObject({ ok: true, canUndo: true });
    expect(result.srt).toContain("Hi");
  });

  it("rejects invalid arguments before touching the bridge", async () => {
    const edit = vi.fn();
    globalThis.window.__vooStoryboard = { edit };
    await expect(editStoryboard({ op: "split", index: 0, time: 0 })).rejects.toMatchObject({ code: "ARGS_INVALID" });
    expect(edit).not.toHaveBeenCalled();
  });

  it("reports a closed Storyboard clearly", async () => {
    await expect(editStoryboard({ op: "read" })).rejects.toMatchObject({ code: "STORYBOARD_NOT_OPEN" });
  });

  it("exposes clip_edit as the same executor", () => {
    expect(STORYBOARD_TOOL_EXECUTORS.clip_edit).toBe(STORYBOARD_TOOL_EXECUTORS.storyboard_edit);
  });
});
