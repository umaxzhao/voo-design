import { describe, expect, it } from "vitest";
import { assembleStoryboardMp4, planStoryboardFrames, planStoryboardSegments, storyboardAudioTimeline } from "../../src/canvas/storyboard/storyboard_assembly.js";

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

  it("follows the shot trim when a real clip is attached", () => {
    const plan = planStoryboardFrames([
      { id: "a", duration: 10, videoAsset: { duration: 10 }, inPoint: 2, outPoint: 4 },
    ], 10);
    expect(plan[0].frameCount).toBe(20);
    expect(plan[0].duration).toBe(2);
  });

  it("overlaps a dissolve once and keeps the audio spans aligned", () => {
    const shots = [
      { id: "a", duration: 1, videoAsset: { duration: 1 } },
      { id: "b", duration: 1, videoAsset: { duration: 1 }, transitionIn: "dissolve", transitionDuration: 0.5 },
    ];
    const plan = planStoryboardSegments(shots, 30);
    expect(plan.totalFrames).toBe(45);
    expect(plan.totalDuration).toBe(1.5);
    expect(plan.segments.map((item) => [item.kind, item.startFrame, item.frameCount])).toEqual([
      ["shot", 0, 15],
      ["dissolve", 15, 15],
      ["shot", 30, 15],
    ]);
    const audio = storyboardAudioTimeline(plan.segments, shots, 30);
    expect(audio.map((entry) => [entry.shot.id, Number(entry.start.toFixed(2)), Number(entry.duration.toFixed(2)), Number(entry.fadeIn.toFixed(2)), Number(entry.fadeOut.toFixed(2))])).toEqual([
      ["a", 0, 0.5, 0, 0],
      ["a", 0.5, 0.5, 0, 0.5],
      ["b", 0.5, 0.5, 0.5, 0],
      ["b", 1, 0.5, 0, 0],
    ]);
  });

  it("keeps the total equal to the sum of shots when there is no transition", () => {
    const shots = [{ id: "a", duration: 1 }, { id: "b", duration: 2 }];
    const plan = planStoryboardSegments(shots, 10);
    expect(plan.totalFrames).toBe(30);
    expect(plan.totalDuration).toBe(3);
    const audio = storyboardAudioTimeline(plan.segments, plan.shots, 10);
    expect(Math.max(...audio.map((entry) => entry.start + entry.duration))).toBe(3);
  });

  it("rejects a board with no visual shots", async () => {
    await expect(
      assembleStoryboardMp4({ shots: [{ id: "audio", duration: 1 }], width: 320, height: 180, drawFrame: () => {} }),
    ).rejects.toMatchObject({ code: "STORYBOARD_NO_VISUAL" });
  });

  it("rejects an empty board before touching the renderer", async () => {    await expect(
      assembleStoryboardMp4({ shots: [], width: 320, height: 180, drawFrame: () => {} }),
    ).rejects.toMatchObject({ code: "STORYBOARD_EMPTY" });
  });
});
