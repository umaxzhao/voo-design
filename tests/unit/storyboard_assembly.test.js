import { describe, expect, it } from "vitest";
import { assembleStoryboardMp4, planStoryboardFrames } from "../../src/canvas/storyboard/storyboard_assembly.js";

describe("storyboard assembly", () => {
  it("plans contiguous frame ranges on one clock", () => {
    const plan = planStoryboardFrames([
      { id: "a", duration: 1 },
      { id: "b", duration: 2 },
    ], 24);
    expect(plan.map((item) => [item.shot.id, item.startFrame, item.frameCount])).toEqual([
      ["a", 0, 24],
      ["b", 24, 48],
    ]);
  });

  it("rejects an empty board before touching the renderer", async () => {
    await expect(
      assembleStoryboardMp4({ shots: [], width: 320, height: 180, drawFrame: () => {} }),
    ).rejects.toMatchObject({ code: "STORYBOARD_EMPTY" });
  });
});
