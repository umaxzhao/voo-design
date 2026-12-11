import { describe, expect, it } from "vitest";
import { retimeMotionKeyframes } from "../../src/canvas/editor/scene-motion.js";

const doc = {
  width: 100, height: 100,
  nodes: [{
    id: "n", kind: "rect", x: 0, y: 0, width: 10, height: 10,
    animations: [
      { property: "opacity", keyframes: [
        { time: 0, value: 0 }, { time: 1, value: 0.5, easing: "ease-in" }, { time: 2, value: 1 },
      ] },
    ],
  }],
};
const times = (d) => d.nodes[0].animations[0].keyframes.map((f) => f.time).sort((a, b) => a - b);
const frames = (d) => d.nodes[0].animations[0].keyframes;

describe("retimeMotionKeyframes", () => {
  it("moves every selected keyframe by one delta", () => {
    const next = retimeMotionKeyframes(doc, [
      { nodeId: "n", property: "opacity", time: 0 },
      { nodeId: "n", property: "opacity", time: 1 },
    ], 0.5);
    expect(times(next)).toEqual([0.5, 1.5, 2]);
    expect(frames(next).find((f) => f.time === 0.5)?.value).toBe(0);
    expect(frames(next).find((f) => f.time === 1.5)).toMatchObject({ value: 0.5, easing: "ease-in" });
  });

  it("copies instead of moving when asked", () => {
    const next = retimeMotionKeyframes(doc, [{ nodeId: "n", property: "opacity", time: 1 }], 0.5, { copy: true });
    expect(times(next)).toEqual([0, 1, 1.5, 2]);
    expect(frames(next).find((f) => f.time === 1.5 && f.value === 0.5)).toBeTruthy();
  });

  it("keeps each frame's value when a target lands on another selected frame", () => {
    const pair = {
      ...doc,
      nodes: [{ ...doc.nodes[0], animations: [{ property: "opacity", keyframes: [
        { time: 0, value: 0 }, { time: 1, value: 0.5 },
      ] }] }],
    };
    const next = retimeMotionKeyframes(pair, [
      { nodeId: "n", property: "opacity", time: 0 },
      { nodeId: "n", property: "opacity", time: 1 },
    ], 1);
    expect(times(next)).toEqual([1, 2]);
    expect(frames(next).find((f) => f.time === 1)?.value).toBe(0);
    expect(frames(next).find((f) => f.time === 2)?.value).toBe(0.5);
  });

  it("never retimes below zero", () => {
    const next = retimeMotionKeyframes(doc, [{ nodeId: "n", property: "opacity", time: 0 }], -1);
    expect(times(next)).toEqual([0, 1, 2]);
  });
});
