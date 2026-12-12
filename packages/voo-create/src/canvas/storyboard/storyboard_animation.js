/**
 * Declarative animation for Storyboard shots.
 *
 * A shot's animation is plain data authored by the Agent plan:
 *
 *   { tracks: [{ property: "x", keyframes: [{ time: 0, value: 0, easing: "ease-out" }] }] }
 *
 * It is validated here before it may touch the editable Motion timeline, so a
 * plan can never smuggle code, an unknown property or a keyframe outside the
 * shot into the document. Applying it writes ordinary Motion keyframes through
 * the editor's own `changeMotionKeyframe`, which means the result is the same
 * timeline a person edits by hand: draggable, retimable and undoable.
 */
import {
  MOTION_PROPERTIES,
  changeMotionKeyframe,
  evaluateMotionTrack,
  getMotionTimeline,
  normalizeMotionTracks,
  setMotionKeyframeEasing,
} from "../editor/scene-motion.js";

export const STORYBOARD_ANIMATION_SCHEMA = "voo.storyboard.animation";
export const STORYBOARD_ANIMATION_VERSION = 1;

/** 2D transform properties a storyboard still can animate. */
export const ANIMATION_PROPERTIES = Object.freeze(["x", "y", "width", "height", "rotation", "opacity"]);

export const ANIMATION_EASINGS = Object.freeze(["linear", "hold", "ease-in", "ease-out", "ease-in-out"]);

export const ANIMATION_LIMITS = Object.freeze({
  tracks: 6,
  keyframesPerTrack: 24,
  timePrecision: 3,
});

export const STORYBOARD_ANIMATION_ERROR = Object.freeze({
  INVALID: "storyboardAnimationInvalid",
  PROPERTY: "storyboardAnimationProperty",
  TIME: "storyboardAnimationTime",
  VALUE: "storyboardAnimationValue",
  TOO_MANY: "storyboardAnimationTooMany",
  NODE_MISSING: "storyboardAnimationNodeMissing",
  NO_MOTION: "storyboardAnimationNoMotion",
});

export class StoryboardAnimationError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "StoryboardAnimationError";
    this.code = code;
  }
}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const roundTime = (value) => Math.round(value * 10 ** ANIMATION_LIMITS.timePrecision) / 10 ** ANIMATION_LIMITS.timePrecision;
const fail = (code, detail) => {
  throw new StoryboardAnimationError(code, detail);
};

function valueRange(property) {
  if (property === "opacity") return [0, 1];
  if (property === "width" || property === "height") return [1, 100000];
  if (property === "rotation") return [-3600, 3600];
  return [-100000, 100000];
}

/** Stable JSON with sorted keys, so equal plans fingerprint equally. */
export function canonicalAnimationJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalAnimationJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalAnimationJson(value[key])}`).join(",")}}`;
}

/**
 * Validates and normalizes declarative animation. Returns a frozen object with
 * rounded times and canonical track order, or throws a coded error.
 */
export function normalizeDeclarativeAnimation(raw, { duration } = {}) {
  if (raw == null) return null;
  if (!isObject(raw)) fail(STORYBOARD_ANIMATION_ERROR.INVALID, "animation must be an object");
  const shotDuration = Number(duration);
  if (!Number.isFinite(shotDuration) || shotDuration <= 0) {
    fail(STORYBOARD_ANIMATION_ERROR.INVALID, "a positive shot duration is required");
  }
  if (raw.schema !== undefined && raw.schema !== STORYBOARD_ANIMATION_SCHEMA) {
    fail(STORYBOARD_ANIMATION_ERROR.INVALID, `unsupported schema ${JSON.stringify(raw.schema)}`);
  }
  if (raw.version !== undefined && raw.version !== STORYBOARD_ANIMATION_VERSION) {
    fail(STORYBOARD_ANIMATION_ERROR.INVALID, `unsupported version ${JSON.stringify(raw.version)}`);
  }
  if (!Array.isArray(raw.tracks)) fail(STORYBOARD_ANIMATION_ERROR.INVALID, '"tracks" must be an array');
  if (raw.tracks.length > ANIMATION_LIMITS.tracks) {
    fail(STORYBOARD_ANIMATION_ERROR.TOO_MANY, `at most ${ANIMATION_LIMITS.tracks} tracks`);
  }
  const seen = new Set();
  const tracks = raw.tracks.map((track, trackIndex) => {
    if (!isObject(track)) fail(STORYBOARD_ANIMATION_ERROR.INVALID, `tracks[${trackIndex}] must be an object`);
    const { property } = track;
    if (!ANIMATION_PROPERTIES.includes(property) || !MOTION_PROPERTIES.includes(property)) {
      fail(STORYBOARD_ANIMATION_ERROR.PROPERTY, `tracks[${trackIndex}].property ${JSON.stringify(property)}`);
    }
    if (seen.has(property)) fail(STORYBOARD_ANIMATION_ERROR.PROPERTY, `duplicate track ${property}`);
    seen.add(property);
    if (!Array.isArray(track.keyframes) || track.keyframes.length === 0) {
      fail(STORYBOARD_ANIMATION_ERROR.INVALID, `tracks[${trackIndex}].keyframes must be a non-empty array`);
    }
    if (track.keyframes.length > ANIMATION_LIMITS.keyframesPerTrack) {
      fail(STORYBOARD_ANIMATION_ERROR.TOO_MANY, `at most ${ANIMATION_LIMITS.keyframesPerTrack} keyframes for ${property}`);
    }
    const [min, max] = valueRange(property);
    let previous = -Infinity;
    const keyframes = track.keyframes.map((frame, frameIndex) => {
      if (!isObject(frame)) fail(STORYBOARD_ANIMATION_ERROR.INVALID, `tracks[${trackIndex}].keyframes[${frameIndex}] must be an object`);
      const time = roundTime(Number(frame.time));
      if (!Number.isFinite(time) || time < 0 || time > shotDuration) {
        fail(STORYBOARD_ANIMATION_ERROR.TIME, `${property} keyframe time must be within 0..${shotDuration}`);
      }
      if (time <= previous) fail(STORYBOARD_ANIMATION_ERROR.TIME, `${property} keyframe times must increase`);
      previous = time;
      const value = Number(frame.value);
      if (!Number.isFinite(value) || value < min || value > max) {
        fail(STORYBOARD_ANIMATION_ERROR.VALUE, `${property} value must be a number in ${min}..${max}`);
      }
      const easing = frame.easing ?? "linear";
      if (!ANIMATION_EASINGS.includes(easing)) {
        fail(STORYBOARD_ANIMATION_ERROR.INVALID, `${property} easing ${JSON.stringify(easing)}`);
      }
      return { time, value, easing };
    });
    return { property, keyframes };
  });
  tracks.sort((left, right) => ANIMATION_PROPERTIES.indexOf(left.property) - ANIMATION_PROPERTIES.indexOf(right.property));
  return Object.freeze({
    schema: STORYBOARD_ANIMATION_SCHEMA,
    version: STORYBOARD_ANIMATION_VERSION,
    tracks: Object.freeze(tracks.map((track) => Object.freeze({ ...track, keyframes: Object.freeze(track.keyframes) }))),
  });
}

/** Content signature binding an animation to a shot version and approval. */
export function animationSignature(animation) {
  if (!animation) return null;
  return canonicalAnimationJson({
    schema: animation.schema ?? STORYBOARD_ANIMATION_SCHEMA,
    version: animation.version ?? STORYBOARD_ANIMATION_VERSION,
    tracks: animation.tracks,
  });
}

/**
 * Attaches animation to a shot and binds it into the shot identity: the still
 * hash already covers `keyframeSignature`, so an approval or a guard ticket for
 * the old keyframes can never authorize the new ones.
 */
export function bindAnimationToShot(shot, animation) {
  const signature = animationSignature(animation);
  return {
    ...shot,
    animation,
    animationSignature: signature,
    keyframeSignature: signature,
  };
}

/** True when at least one track actually changes value over time. */
export function hasAnimationMotion(animation) {
  return (animation?.tracks ?? []).some((track) => new Set(track.keyframes.map((frame) => frame.value)).size > 1);
}

export function animationDuration(animation) {
  let last = 0;
  for (const track of animation?.tracks ?? []) {
    for (const frame of track.keyframes) last = Math.max(last, frame.time);
  }
  return last;
}

/** All transform values at one shot-local time; unanimated properties are absent. */
export function sampleAnimation(animation, time) {
  const values = {};
  if (!Number.isFinite(time)) return values;
  for (const track of animation?.tracks ?? []) {
    const value = evaluateMotionTrack({ property: track.property, keyframes: track.keyframes }, time);
    if (value !== null) values[track.property] = value;
  }
  return values;
}

/**
 * Writes the animation into a node's Motion timeline with the editor's own
 * keyframe API. Returns the new document and what was applied.
 */
export function applyAnimationToTimeline(doc, { nodeId, animation } = {}) {
  const node = doc?.nodes?.find((item) => item.id === nodeId);
  if (!node) fail(STORYBOARD_ANIMATION_ERROR.NODE_MISSING, String(nodeId));
  const normalized = animation?.tracks
    ? normalizeDeclarativeAnimation(animation, { duration: Math.max(1, animationDuration(animation) || 1) })
    : animation;
  if (!normalized) fail(STORYBOARD_ANIMATION_ERROR.INVALID, "animation is required");
  let next = doc;
  let keyframes = 0;
  for (const track of normalized.tracks) {
    for (const frame of track.keyframes) {
      next = changeMotionKeyframe(next, nodeId, track.property, frame.time, frame.value);
      next = setMotionKeyframeEasing(next, nodeId, track.property, frame.time, frame.easing);
      keyframes += 1;
    }
  }
  const timeline = getMotionTimeline(next);
  const duration = Math.max(timeline.duration, animationDuration(normalized));
  next = { ...next, timeline: { ...timeline, duration } };
  return {
    doc: next,
    applied: {
      nodeId,
      signature: animationSignature(normalized),
      tracks: normalized.tracks.map((track) => track.property),
      keyframes,
      duration,
    },
  };
}

/** Reads the node's Motion tracks back as declarative animation. */
export function readAnimationFromTimeline(doc, nodeId) {
  const node = doc?.nodes?.find((item) => item.id === nodeId);
  if (!node) return null;
  const tracks = normalizeMotionTracks(node.animations)
    .filter((track) => ANIMATION_PROPERTIES.includes(track.property))
    .map((track) => ({
      property: track.property,
      keyframes: track.keyframes.map((frame) => ({ time: frame.time, value: frame.value, easing: frame.easing })),
    }));
  if (!tracks.length) return null;
  return Object.freeze({
    schema: STORYBOARD_ANIMATION_SCHEMA,
    version: STORYBOARD_ANIMATION_VERSION,
    tracks: tracks.map((track) => Object.freeze({ ...track, keyframes: Object.freeze(track.keyframes) })),
  });
}

/** Compact description for the Agent's result payload. */
export function describeAnimation(animation) {
  if (!animation) return null;
  return {
    signature: animationSignature(animation),
    duration: animationDuration(animation),
    moving: hasAnimationMotion(animation),
    tracks: (animation.tracks ?? []).map((track) => ({
      property: track.property,
      keyframes: track.keyframes.length,
      from: track.keyframes[0]?.value ?? null,
      to: track.keyframes.at(-1)?.value ?? null,
    })),
  };
}
