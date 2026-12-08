import { afterEach, describe, expect, it } from "vitest";
import { applyAutoKeyframes, setAutoKeyEnabled } from "../../src/canvas/components/editor_properties/motion_auto_key.js";

afterEach(() => setAutoKeyEnabled(false));

const engine = {
  getDocument: () => ({
    nodes: [{ id: "n", x: 10, opacity: 1 }],
    timeline: { duration: 5, fps: 30 },
  }),
  getMotionPreviewTime: () => 1,
};

describe("auto keyframe mode", () => {
  it("folds motion properties into the same node patch", () => {
    setAutoKeyEnabled(true);
    const patch = applyAutoKeyframes(engine, "n", { x: 50, fill: "#ffffff" });
    expect(patch.x).toBe(50);
    expect(patch.fill).toBe("#ffffff");
    expect(patch.animations[0].property).toBe("x");
    expect(patch.animations[0].keyframes[0]).toMatchObject({ time: 1, value: 50 });
  });

  it("leaves patches untouched when disabled or non-motion", () => {
    setAutoKeyEnabled(false);
    expect(applyAutoKeyframes(engine, "n", { x: 50 })).toEqual({ x: 50 });
    setAutoKeyEnabled(true);
    expect(applyAutoKeyframes(engine, "n", { fill: "#ffffff" })).toEqual({ fill: "#ffffff" });
  });
});
