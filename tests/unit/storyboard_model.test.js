import { describe, expect, it } from "vitest";
import {
  buildSplitPrompt,
  compileShotVideoPrompt,
  compileStoryboardPrompt,
  createShot,
  distributeDurations,
  parseSplitReply,
  replaceShot,
  setShotState,
  shotPlayableDuration,
  storyboardReady,
  totalDuration,
} from "../../src/canvas/storyboard/storyboard_model.js";

describe("storyboard shot model", () => {
  it("asks the model for a JSON shot list with a fixed budget", () => {
    const prompt = buildSplitPrompt({
      story: "A runner crosses a city at dawn.",
      shotCount: 3,
      totalSeconds: 12,
      style: "cinematic",
      aspectRatio: "16:9",
    });
    expect(prompt).toContain("exactly 3 shots");
    expect(prompt).toContain("12 seconds");
    expect(prompt).toContain('"shots"');
    expect(prompt).toContain("<story>");
  });

  it("parses a fenced reply and normalizes the total duration", () => {
    const shots = parseSplitReply(
      '```json\n{"shots":[{"duration":2,"action":"wide establishing shot"},{"duration":2,"action":"close up","cameraMove":"pushIn"}]}\n```',
      { totalSeconds: 10 },
    );
    expect(shots).toHaveLength(2);
    expect(totalDuration(shots)).toBe(10);
    expect(shots[1].cameraMove).toBe("pushIn");
  });

  it("distributes a target duration without dropping shots below one second", () => {
    const shots = [createShot({ duration: 3 }), createShot({ duration: 1 })];
    expect(distributeDurations(shots, 8).map((shot) => shot.duration)).toEqual([6, 2]);
  });

  it("compiles the approved shot into a video prompt", () => {
    const shot = createShot({
      action: "The camera follows the runner.",
      motionPrompt: "Feet kick up water.",
      shotSize: "closeUp",
      angle: "low",
      cameraMove: "follow",
    });
    const prompt = compileShotVideoPrompt(shot, 0, 1, { style: "neon noir" });
    expect(prompt).toContain("[Shot 1/1 · 5s]");
    expect(prompt).toContain("close-up, low angle, tracking shot following the subject");
    expect(prompt).toContain("Feet kick up water.");
    expect(prompt).toContain("Style: neon noir.");
  });

  it("tracks review state and only assembles a fully approved board", () => {
    let shots = [createShot({ action: "one", videoAsset: { url: "blob:a", duration: 2 } }), createShot({ action: "two", videoAsset: { url: "blob:b", duration: 2 } })];
    expect(storyboardReady(shots)).toBe(false);
    shots = setShotState(shots, shots[0].id, "approved");
    expect(storyboardReady(shots)).toBe(false);
    shots = setShotState(shots, shots[1].id, "approved");
    expect(storyboardReady(shots)).toBe(true);
    expect(compileStoryboardPrompt(shots)).toContain("[Shot 2/2");
  });

  it("uses in/out trim as the playable duration", () => {
    const trimmed = createShot({
      duration: 5,
      videoAsset: { duration: 10 },
      inPoint: 2,
      outPoint: 7,
    });
    expect(shotPlayableDuration(trimmed)).toBe(5);
    expect(
      shotPlayableDuration(createShot({ videoAsset: { duration: 10 }, inPoint: 3 })),
    ).toBe(7);
  });

  it("clamps per-shot audio controls", () => {
    const shot = createShot({ volume: 2, muted: true, fadeIn: -1, fadeOut: 3 });
    expect(shot.volume).toBe(1);
    expect(shot.muted).toBe(true);
    expect(shot.fadeIn).toBe(0);
    expect(shot.fadeOut).toBe(3);
  });

  it("replaces one shot without changing its row identity", () => {
    const shots = [createShot({ action: "old" })];
    const next = replaceShot(shots, shots[0].id, { ...shots[0], action: "new" });
    expect(next[0].id).toBe(shots[0].id);
    expect(next[0].action).toBe("new");
  });
});
