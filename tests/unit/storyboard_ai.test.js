import { describe, expect, it, vi } from "vitest";
import { regenerateStoryboardShot, splitStoryboard } from "../../src/canvas/storyboard/storyboard_ai.js";
import { createShot } from "../../src/canvas/storyboard/storyboard_model.js";

const reply = JSON.stringify({
  shots: [
    { duration: 2, action: "Wide establishing shot", imagePrompt: "City at dawn", motionPrompt: "Slow push in" },
    { duration: 3, action: "Runner enters", imagePrompt: "Runner close up", motionPrompt: "Track the runner" },
  ],
});

describe("AI storyboard calls", () => {
  it("sends the split contract and parses the returned shots", async () => {
    const complete = vi.fn(async () => reply);
    const shots = await splitStoryboard({
      story: "A runner crosses the city.",
      shotCount: 2,
      totalSeconds: 5,
      complete,
    });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0]).toContain("exactly 2 shots");
    expect(shots).toHaveLength(2);
    expect(shots.map((shot) => shot.duration)).toEqual([2, 3]);
  });

  it("rewrites one shot but preserves review state and thumbnail", async () => {
    const shot = createShot({ action: "Old action", duration: 4 });
    shot.state = "approved";
    shot.thumbnail = "data:image/png;base64,abc";
    const next = await regenerateStoryboardShot({
      shot,
      complete: async () => reply,
    });
    expect(next.id).toBe(shot.id);
    expect(next.state).toBe("approved");
    expect(next.thumbnail).toBe(shot.thumbnail);
    expect(next.action).toContain("Wide establishing shot");
  });
});
