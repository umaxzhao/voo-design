import { getCanonicalSource, markEvaluatedFrame } from "./scene-evaluated-frame.js";

export const MOTION_PATHS = Object.freeze({
  modelRotationX: ["model", "rotation", "x"],
  modelRotationY: ["model", "rotation", "y"],
  modelRotationZ: ["model", "rotation", "z"],
  cameraAzimuth: ["model", "camera", "azimuth"],
  cameraElevation: ["model", "camera", "elevation"],
  cameraDistance: ["model", "camera", "distance"],
  cameraFov: ["model", "camera", "fov"],
  metalness: ["model", "metalness"],
  roughness: ["model", "roughness"],
});

const BASE_MOTION_PROPERTIES = ["x", "y", "width", "height", "rotation", "opacity"];

export const MOTION_PROPERTIES = Object.freeze([
  ...BASE_MOTION_PROPERTIES,
  ...Object.keys(MOTION_PATHS),
]);

const EASINGS = new Set(["linear", "hold", "ease-in", "ease-out", "ease-in-out"]);

function parseBezier(value) {
  if (typeof value !== "string") return null;
  const match = /^cubic-bezier\(\s*([+-]?[\d.]+)\s*,\s*([+-]?[\d.]+)\s*,\s*([+-]?[\d.]+)\s*,\s*([+-]?[\d.]+)\s*\)$/.exec(value);
  if (!match) return null;
  const [x1, y1, x2, y2] = match.slice(1).map(Number);
  return [x1, x2].every((x) => Number.isFinite(x) && x >= 0 && x <= 1) &&
    [y1, y2].every((y) => Number.isFinite(y) && Math.abs(y) <= 2) ? [x1, y1, x2, y2] : null;
}

function motionValue(property, value) {
  if (property === "opacity" || property === "metalness" || property === "roughness") return Math.max(0, Math.min(1, value));
  if (property === "width" || property === "height") return Math.max(1, value);
  if (property === "cameraFov") return Math.max(10, Math.min(150, value));
  if (property === "cameraDistance") return Math.max(0.2, Math.min(100, value));
  if (property === "cameraElevation") return Math.max(-89, Math.min(89, value));
  return value;
}

function withPath(node, path, value) {
  const [head, ...rest] = path;
  return {
    ...node,
    [head]: rest.length ? withPath(node?.[head] ?? {}, rest, value) : value,
  };
}

export function normalizeMotionTracks(tracks) {
  const result = new Map();
  for (const track of Array.isArray(tracks) ? tracks : []) {
    if (!MOTION_PROPERTIES.includes(track?.property) || !Array.isArray(track.keyframes)) continue;
    const frames = result.get(track.property) ?? new Map();
    for (const frame of track.keyframes) {
      if (!Number.isFinite(frame?.time) || frame.time < 0 || !Number.isFinite(frame.value)) continue;
      frames.set(frame.time, {
        time: frame.time,
        value: motionValue(track.property, frame.value),
        easing: EASINGS.has(frame.easing) || parseBezier(frame.easing) ? frame.easing : "linear",
      });
    }
    if (frames.size) result.set(track.property, frames);
  }
  return Array.from(result, ([property, frames]) => ({
    property, keyframes: [...frames.values()].sort((a, b) => a.time - b.time),
  }));
}

export function getMotionTimeline(doc) {
  let last = 0;
  for (const node of doc?.nodes ?? []) {
    for (const track of Array.isArray(node.animations) ? node.animations : []) {
      for (const frame of Array.isArray(track?.keyframes) ? track.keyframes : []) {
        if (Number.isFinite(frame?.time)) last = Math.max(last, frame.time);
      }
    }
  }
  const { duration, fps, loop } = doc?.timeline ?? {};
  return {
    duration: Math.max(last, Number.isFinite(duration) && duration > 0 ? duration : 5),
    fps: Number.isFinite(fps) && fps > 0 ? fps : 30,
    ...(loop === true ? { loop: true } : {}),
  };
}

// The legacy easing functions and cubic-bezier handles use outgoing keyframes.
function ease(progress, easing) {
  if (easing === "hold") return 0;
  if (easing === "ease-in") return progress ** 2;
  if (easing === "ease-out") return 1 - (1 - progress) ** 2;
  if (easing === "ease-in-out") return progress < 0.5 ? 2 * progress ** 2 : 1 - (-2 * progress + 2) ** 2 / 2;
  const points = parseBezier(easing);
  if (!points) return progress;
  const sample = (t, a, b) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  let lower = 0;
  let upper = 1;
  for (let i = 0; i < 24; i += 1) {
    const time = (lower + upper) / 2;
    if (sample(time, points[0], points[2]) < progress) lower = time;
    else upper = time;
  }
  return sample((lower + upper) / 2, points[1], points[3]);
}

export function evaluateMotionTrack(track, time) {
  const frames = track?.keyframes ?? [];
  if (!frames.length) return null;
  if (time <= frames[0].time) return frames[0].value;
  for (let i = 1; i < frames.length; i += 1) {
    const left = frames[i - 1];
    const right = frames[i];
    if (time > right.time) continue;
    if (time === right.time) return right.value;
    const progress = ease((time - left.time) / (right.time - left.time), left.easing);
    return motionValue(track.property, left.value + (right.value - left.value) * progress);
  }
  return frames.at(-1).value;
}

export function changeMotionKeyframe(doc, nodeId, property, time, value) {
  if (!MOTION_PROPERTIES.includes(property) || !Number.isFinite(time) || time < 0 ||
      (value !== null && !Number.isFinite(value))) return doc;
  return { ...doc, nodes: doc.nodes.map((node) => {
    if (node.id !== nodeId || node.locked) return node;
    const tracks = normalizeMotionTracks(node.animations);
    const track = tracks.find((entry) => entry.property === property);
    const frame = track?.keyframes.find((entry) => entry.time === time);
    const otherFrames = (track?.keyframes ?? []).filter((entry) => entry.time !== time);
    const keyframes = value === null ? otherFrames : [...otherFrames, { time, value, easing: frame?.easing ?? "linear" }];
    return { ...node, animations: normalizeMotionTracks([...tracks.filter((entry) => entry.property !== property), { property, keyframes }]) };
  }) };
}

/** Change the interpolation leaving one existing keyframe. */
export function setMotionKeyframeEasing(doc, nodeId, property, time, easing) {
  if (!MOTION_PROPERTIES.includes(property) || !Number.isFinite(time)) return doc;
  if (!EASINGS.has(easing) && !parseBezier(easing)) return doc;
  let changed = false;
  const nodes = doc.nodes.map((node) => {
    if (node.id !== nodeId) return node;
    const tracks = normalizeMotionTracks(node.animations);
    const track = tracks.find((entry) => entry.property === property);
    if (!track?.keyframes.some((frame) => frame.time === time)) return node;
    changed = true;
    return {
      ...node,
      animations: tracks.map((entry) =>
        entry.property !== property
          ? entry
          : {
              ...entry,
              keyframes: entry.keyframes.map((frame) =>
                frame.time === time ? { ...frame, easing } : frame,
              ),
            },
      ),
    };
  });
  return changed ? { ...doc, nodes } : doc;
}

export function evaluateMotionDocument(doc, time) {
  doc = getCanonicalSource(doc) ?? doc;
  if (!Number.isFinite(time) || !doc.nodes.some((node) => node.animations?.length)) return doc;
  return markEvaluatedFrame({
    ...doc,
    nodes: doc.nodes.map((node) => {
      if (!node.animations?.length) return node;
      let frame = { ...node };
      for (const track of node.animations) {
        if (!MOTION_PROPERTIES.includes(track.property)) continue;
        const value = evaluateMotionTrack(track, time);
        if (value === null) continue;
        const path = MOTION_PATHS[track.property];
        frame = path ? withPath(frame, path, value) : { ...frame, [track.property]: value };
      }
      return frame;
    }),
  }, doc);
}


/**
 * Retimes a set of keyframes by one delta. Moving removes each original first;
 * copying leaves it in place. Values and easing travel with the frame so a
 * multi-selection drag stays one document edit.
 */
export function retimeMotionKeyframes(doc, entries, delta, { copy = false } = {}) {
  if (!Array.isArray(entries) || entries.length === 0 || !Number.isFinite(delta)) return doc;
  const round = (time) => Math.round(time * 1e6) / 1e6;
  // Read every source before mutating: a target that lands on another selected
  // frame must not replace the value the later entry still has to carry.
  const sources = entries
    .map((entry) => {
      const node = doc.nodes.find((item) => item.id === entry.nodeId);
      const track = node?.animations?.find((item) => item.property === entry.property);
      const source = track?.keyframes?.find((frame) => frame.time === entry.time);
      return source
        ? { ...entry, value: source.value, easing: source.easing, target: Math.max(0, round(entry.time + delta)) }
        : null;
    })
    .filter(Boolean);
  let next = doc;
  if (!copy) {
    for (const entry of sources) {
      next = changeMotionKeyframe({ ...next, timeline: getMotionTimeline(next) }, entry.nodeId, entry.property, entry.time, null);
    }
  }
  for (const entry of sources) {
    next = changeMotionKeyframe(next, entry.nodeId, entry.property, entry.target, entry.value);
    if (entry.easing) {
      next = setMotionKeyframeEasing(next, entry.nodeId, entry.property, entry.target, entry.easing);
    }
  }
  return next;
}
