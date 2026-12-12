import { describe, expect, it } from "vitest";
import { applyStoryboardOperation, canRunStoryboardOperation, validateStoryboardOperation } from "../../src/canvas/storyboard/storyboard_operations.js";
import { createShot } from "../../src/canvas/storyboard/storyboard_model.js";

const shots = () => [
  createShot({ action: "a", videoAsset: { duration: 2 }, inPoint: 0, outPoint: 2, captionText: "A" }),
  createShot({ action: "b", videoAsset: { duration: 2 }, inPoint: 0, outPoint: 2, captionText: "B" }),
];

describe("storyboard operations", () => {
  it("validates the agent-facing operation shape", () => {
    expect(validateStoryboardOperation({ op: "read" })).toBeNull();
    expect(validateStoryboardOperation({ op: "split", index: 0, time: 1 })).toBeNull();
    expect(validateStoryboardOperation({ op: "move", from: 0, to: 1 })).toBeNull();
    expect(validateStoryboardOperation({ op: "export" })).toBeNull();
    expect(validateStoryboardOperation({ op: "add" })).toBeNull();
    expect(validateStoryboardOperation({ op: "add", videoUrl: "blob:x", duration: 1 })).toBeNull();
    expect(validateStoryboardOperation({ op: "add", videoUrl: "blob:x", duration: 0 })).toBe("invalidDuration");
    expect(validateStoryboardOperation({ op: "nope" })).toBe("unsupportedOperation");
    expect(validateStoryboardOperation({ op: "split", index: -1, time: 1 })).toBe("invalidIndex");
    expect(validateStoryboardOperation({ op: "split", index: 0, time: 0 })).toBe("invalidTime");
    expect(validateStoryboardOperation({ op: "transition", index: 1, type: "wipe" })).toBe("invalidTransition");
    expect(validateStoryboardOperation({ op: "audio", index: 0, volume: 2 })).toBe("invalidVolume");
  });

  it("applies structural edits in order", () => {
    let list = shots();
    list = applyStoryboardOperation(list, { op: "split", index: 0, time: 1 });
    expect(list).toHaveLength(3);
    list = applyStoryboardOperation(list, { op: "move", from: 2, to: 0 });
    expect(list[0].id).not.toBe(shots()[0].id);
    list = applyStoryboardOperation(list, { op: "ripple_delete", index: 1 });
    expect(list).toHaveLength(2);
  });

  it("adds a shot with real video metadata", () => {
    const list = applyStoryboardOperation(shots(), { op: "add", videoUrl: "blob:clip", duration: 2, width: 320, height: 180, text: "新镜头" });
    expect(list).toHaveLength(3);
    expect(list[2]).toMatchObject({ captionText: "新镜头", state: "generated", videoAsset: { url: "blob:clip", duration: 2, width: 320, height: 180 } });
  });

  it("updates transition, subtitle, audio and caption metadata", () => {
    let list = shots();
    list = applyStoryboardOperation(list, { op: "transition", index: 1, type: "dissolve", duration: 0.25 });
    expect(list[1]).toMatchObject({ transitionIn: "dissolve", transitionDuration: 0.25 });
    list = applyStoryboardOperation(list, { op: "subtitle", index: 1, subtitleIn: 0.1, subtitleOut: 0.4 });
    expect(list[1]).toMatchObject({ subtitleIn: 0.1, subtitleOut: 0.4 });
    list = applyStoryboardOperation(list, { op: "audio", index: 1, volume: 0.5, muted: true, fadeIn: 0.2 });
    expect(list[1]).toMatchObject({ volume: 0.5, muted: true, fadeIn: 0.2 });
    list = applyStoryboardOperation(list, { op: "caption", index: 1, text: "新字幕" });
    expect(list[1].captionText).toBe("新字幕");
  });
});
