import { describe, expect, it } from "vitest";
import {
  ANIMATION_EASINGS,
  ANIMATION_LIMITS,
  ANIMATION_PROPERTIES,
  STORYBOARD_ANIMATION_ERROR,
  STORYBOARD_ANIMATION_SCHEMA,
  STORYBOARD_ANIMATION_VERSION,
  animationDuration,
  animationSignature,
  applyAnimationToTimeline,
  bindAnimationToShot,
  hasAnimationMotion,
  normalizeDeclarativeAnimation,
  readAnimationFromTimeline,
  sampleAnimation,
} from "../../src/canvas/storyboard/storyboard_animation.js";

const pan = (overrides = {}) => ({
  tracks: [
    {
      property: "x",
      keyframes: [
        { time: 0, value: -120 },
        { time: 2, value: 120, easing: "ease-in-out" },
      ],
    },
    {
      property: "opacity",
      keyframes: [
        { time: 0, value: 0.2 },
        { time: 1.5, value: 1 },
      ],
    },
  ],
  ...overrides,
});

const code = (run) => {
  try {
    run();
  } catch (error) {
    return error.code;
  }
  return null;
};

describe("storyboard declarative animation", () => {
  it("normalizes tracks into canonical order with defaults and rounded times", () => {
    const animation = normalizeDeclarativeAnimation(
      {
        tracks: [
          { property: "opacity", keyframes: [{ time: 0.12349, value: 0.5 }] },
          { property: "x", keyframes: [{ time: 1, value: 10 }] },
        ],
      },
      { duration: 3 },
    );
    expect(animation.schema).toBe(STORYBOARD_ANIMATION_SCHEMA);
    expect(animation.version).toBe(STORYBOARD_ANIMATION_VERSION);
    expect(animation.tracks.map((track) => track.property)).toEqual(["x", "opacity"]);
    expect(animation.tracks[1].keyframes[0]).toEqual({ time: 0.123, value: 0.5, easing: "linear" });
    expect(Object.isFrozen(animation)).toBe(true);
    expect(Object.isFrozen(animation.tracks[0].keyframes)).toBe(true);
  });

  it("returns null for an absent animation", () => {
    expect(normalizeDeclarativeAnimation(null, { duration: 3 })).toBeNull();
    expect(normalizeDeclarativeAnimation(undefined, { duration: 3 })).toBeNull();
  });

  it("requires a positive shot duration", () => {
    expect(code(() => normalizeDeclarativeAnimation(pan(), {}))).toBe(STORYBOARD_ANIMATION_ERROR.INVALID);
    expect(code(() => normalizeDeclarativeAnimation(pan(), { duration: 0 }))).toBe(
      STORYBOARD_ANIMATION_ERROR.INVALID,
    );
  });

  it("rejects an unknown or duplicate property", () => {
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          { tracks: [{ property: "blur", keyframes: [{ time: 0, value: 1 }] }] },
          { duration: 3 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.PROPERTY);
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          {
            tracks: [
              { property: "x", keyframes: [{ time: 0, value: 1 }] },
              { property: "x", keyframes: [{ time: 1, value: 2 }] },
            ],
          },
          { duration: 3 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.PROPERTY);
  });

  it("rejects keyframes outside the shot or out of order", () => {
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          { tracks: [{ property: "x", keyframes: [{ time: 4, value: 1 }] }] },
          { duration: 3 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.TIME);
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          {
            tracks: [
              {
                property: "x",
                keyframes: [
                  { time: 1, value: 0 },
                  { time: 1, value: 10 },
                ],
              },
            ],
          },
          { duration: 3 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.TIME);
  });

  it("rejects values outside the property range", () => {
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          { tracks: [{ property: "opacity", keyframes: [{ time: 0, value: 1.5 }] }] },
          { duration: 3 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.VALUE);
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          { tracks: [{ property: "width", keyframes: [{ time: 0, value: 0 }] }] },
          { duration: 3 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.VALUE);
  });

  it("rejects an unsupported easing and too many tracks or keyframes", () => {
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          { tracks: [{ property: "x", keyframes: [{ time: 0, value: 0, easing: "bounce" }] }] },
          { duration: 3 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.INVALID);
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          { tracks: ANIMATION_PROPERTIES.map((property) => ({ property, keyframes: [{ time: 0, value: 1 }] })) },
          { duration: 3 },
        ),
      ),
    ).toBe(null);
    expect(
      code(() =>
        normalizeDeclarativeAnimation(
          {
            tracks: [
              {
                property: "x",
                keyframes: Array.from({ length: ANIMATION_LIMITS.keyframesPerTrack + 1 }, (_, index) => ({
                  time: index / 10,
                  value: index,
                })),
              },
            ],
          },
          { duration: 10 },
        ),
      ),
    ).toBe(STORYBOARD_ANIMATION_ERROR.TOO_MANY);
  });

  it("fingerprints equal animations equally regardless of track order", () => {
    const left = normalizeDeclarativeAnimation(pan(), { duration: 3 });
    const right = normalizeDeclarativeAnimation(
      { tracks: [...pan().tracks].reverse() },
      { duration: 3 },
    );
    expect(animationSignature(left)).toBe(animationSignature(right));
    expect(animationSignature(null)).toBeNull();
    expect(animationSignature(left)).not.toBe(
      animationSignature(
        normalizeDeclarativeAnimation(
          { tracks: [{ property: "x", keyframes: [{ time: 0, value: 0 }] }] },
          { duration: 3 },
        ),
      ),
    );
  });

  it("reports motion, duration and sampled values", () => {
    const animation = normalizeDeclarativeAnimation(pan(), { duration: 3 });
    expect(hasAnimationMotion(animation)).toBe(true);
    expect(
      hasAnimationMotion(
        normalizeDeclarativeAnimation(
          { tracks: [{ property: "x", keyframes: [{ time: 0, value: 5 }] }] },
          { duration: 3 },
        ),
      ),
    ).toBe(false);
    expect(animationDuration(animation)).toBe(2);
    expect(sampleAnimation(animation, 0)).toEqual({ x: -120, opacity: 0.2 });
    expect(sampleAnimation(animation, 1)).toEqual({ x: 0, opacity: 0.7333333333333334 });
    expect(sampleAnimation(animation, 5)).toEqual({ x: 120, opacity: 1 });
    expect(sampleAnimation(animation, Number.NaN)).toEqual({});
  });

  it("binds the animation into the shot identity", () => {
    const animation = normalizeDeclarativeAnimation(pan(), { duration: 3 });
    const shot = bindAnimationToShot({ id: "s1", duration: 3 }, animation);
    expect(shot.keyframeSignature).toBe(animationSignature(animation));
    expect(shot.animationSignature).toBe(animationSignature(animation));
    expect(shot.animation).toBe(animation);
    expect(shot.id).toBe("s1");
  });

  it("writes ordinary Motion keyframes into the timeline and reads them back", () => {
    const animation = normalizeDeclarativeAnimation(pan(), { duration: 3 });
    const doc = {
      nodes: [{ id: "n1", kind: "image", x: 0, y: 0, width: 640, height: 360 }],
      timeline: { duration: 1, fps: 30 },
    };
    const { doc: animated, applied } = applyAnimationToTimeline(doc, { nodeId: "n1", animation });
    expect(applied).toMatchObject({ nodeId: "n1", tracks: ["x", "opacity"], keyframes: 4, duration: 2 });
    expect(animated.timeline.duration).toBe(2);
    const read = readAnimationFromTimeline(animated, "n1");
    expect(animationSignature(read)).toBe(animationSignature(animation));
    expect(read.tracks[0].keyframes[1].easing).toBe("ease-in-out");
    // The keyframes are the editable timeline's own, not a private structure.
    expect(animated.nodes[0].animations.length).toBe(2);
  });

  it("fails to apply to a missing node", () => {
    const animation = normalizeDeclarativeAnimation(pan(), { duration: 3 });
    expect(code(() => applyAnimationToTimeline({ nodes: [] }, { nodeId: "nope", animation }))).toBe(
      STORYBOARD_ANIMATION_ERROR.NODE_MISSING,
    );
  });

  it("keeps the known easing vocabulary stable", () => {
    expect(ANIMATION_EASINGS).toEqual(["linear", "hold", "ease-in", "ease-out", "ease-in-out"]);
  });
});
