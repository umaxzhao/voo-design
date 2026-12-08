import { describe, expect, it } from "vitest";
import { changeMotionKeyframe, evaluateMotionDocument, getMotionTimeline, setMotionKeyframeEasing } from "../../src/canvas/editor/scene-motion.js";
import { createDocument, createRectNode, deserialiseDocument, serialiseDocument } from "../../src/canvas/editor/scene_model.js";

describe("design canvas motion timeline", () => {
  it("scrubs from the canonical document and restores keyframes from a saved design", () => {
    const shape = createRectNode({ x: 20, y: 20, width: 50, height: 40 });
    const doc = { ...createDocument(600, 400), nodes: [shape], timeline: { duration: 5, fps: 30 } };
    const withStart = changeMotionKeyframe(doc, shape.id, "x", 0, 20);
    const animated = changeMotionKeyframe(withStart, shape.id, "x", 2, 100);
    const preview = evaluateMotionDocument(animated, 1);
    expect(preview.nodes[0].x).toBe(60);
    expect(evaluateMotionDocument(preview, 2).nodes[0].x).toBe(100);
    expect(animated.nodes[0].x).toBe(20);
    expect(() => serialiseDocument(preview)).toThrow(/evaluated/);
    const reopened = deserialiseDocument(serialiseDocument(animated));
    expect(evaluateMotionDocument(reopened, 1).nodes[0].x).toBe(60);
    expect(getMotionTimeline(reopened)).toEqual({ duration: 5, fps: 30 });
  });

  it("changes the easing that leaves a keyframe without touching its time or value", () => {
    const shape = createRectNode({ x: 20, y: 20, width: 50, height: 40 });
    const doc = { ...createDocument(600, 400), nodes: [shape], timeline: { duration: 5, fps: 30 } };
    let animated = changeMotionKeyframe(doc, shape.id, "x", 0, 20);
    animated = changeMotionKeyframe(animated, shape.id, "x", 2, 100);
    expect(evaluateMotionDocument(animated, 1).nodes[0].x).toBe(60);
    const eased = setMotionKeyframeEasing(animated, shape.id, "x", 0, "ease-in");
    expect(eased.nodes[0].animations[0].keyframes[0]).toEqual({ time: 0, value: 20, easing: "ease-in" });
    expect(evaluateMotionDocument(eased, 1).nodes[0].x).toBe(40);
    expect(setMotionKeyframeEasing(eased, shape.id, "x", 9, "hold")).toBe(eased);
  });

  it("extends a legacy timeline to retain keyframes beyond the saved duration", () => {
    const shape = createRectNode({ x: 0, y: 0, width: 50, height: 40 });
    const doc = { ...createDocument(600, 400), nodes: [shape], timeline: { duration: 2, fps: 30 } };
    const saved = serialiseDocument(changeMotionKeyframe(doc, shape.id, "opacity", 4, 0.5));
    const result = deserialiseDocument({ ...saved, timeline: { duration: 2 } });
    expect(getMotionTimeline(result).duration).toBe(4);
    expect(result.nodes[0].animations[0].keyframes).toEqual([{ time: 4, value: 0.5, easing: "linear" }]);
  });
});
