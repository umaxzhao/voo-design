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
  splitStoryboardShot,
  storyboardReady,
  totalDuration,
  trimStoryboardShot,
  rippleDeleteStoryboardShot,
  moveStoryboardShot,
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

  it("clamps trims to the source and never leaves a zero-length clip", () => {
    const shots = [createShot({ duration: 5, videoAsset: { duration: 5 }, inPoint: 1, outPoint: 4 })];
    const tooFar = trimStoryboardShot(shots, 0, { outPoint: 1.02 });
    expect(tooFar[0].inPoint).toBeCloseTo(0.92);
    expect(tooFar[0].outPoint).toBe(1.02);
    const pastEnd = trimStoryboardShot(shots, 0, { inPoint: 99 });
    expect(pastEnd[0].inPoint).toBe(5);
    expect(pastEnd[0].outPoint).toBe(5);
  });

  it("splits a clip at a source time, keeping the incoming transition on the first half", () => {
    const shots = [createShot({ duration: 4, videoAsset: { duration: 4 }, inPoint: 1, outPoint: 4, transitionIn: "dissolve", transitionDuration: 0.2, captionText: "Whole" })];
    const split = splitStoryboardShot(shots, 0, 2.5);
    expect(split).toHaveLength(2);
    expect(split[0]).toMatchObject({ inPoint: 1, outPoint: 2.5, transitionIn: "dissolve", captionText: "Whole" });
    expect(split[1]).toMatchObject({ inPoint: 2.5, outPoint: 4, transitionIn: "none", transitionDuration: 0, captionText: "" });
    expect(split[1].id).not.toBe(split[0].id);
  });

  it("ripple deletes and moves without renumbering identities", () => {
    const shots = [createShot({ action: "a" }), createShot({ action: "b" }), createShot({ action: "c" })];
    expect(rippleDeleteStoryboardShot(shots, 1).map((shot) => shot.action)).toEqual(["a", "c"]);
    expect(moveStoryboardShot(shots, 2, 0).map((shot) => shot.action)).toEqual(["c", "a", "b"]);
    expect(moveStoryboardShot(shots, 0, 9)).toBe(shots);
  });

  it("replaces one shot without changing its row identity", () => {
    const shots = [createShot({ action: "old" })];
    const next = replaceShot(shots, shots[0].id, { ...shots[0], action: "new" });
    expect(next[0].id).toBe(shots[0].id);
    expect(next[0].action).toBe("new");
  });
});
