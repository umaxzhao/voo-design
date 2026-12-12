/**
 * Storyboard shot model and prompt compilation.
 *
 * Pure data and string work — no React, no store, no host calls — so the
 * shot vocabulary, the LLM split contract and the per-shot prompts can be
 * pinned by node:test. The storyboard node, its editor and the executor all
 * read the vocabulary from here, so a shot size added once shows up in the
 * picker, the split contract and the compiled prompt together.
 *
 * Camera terms are compiled in English on purpose: image and video models
 * are trained on English cinematography vocabulary regardless of the UI
 * language, while the shot's own wording (action, prompts, dialogue) is sent
 * as the user wrote it.
 */
import { extractJsonReply } from "../../shared/json-reply.js";

export const STORYBOARD_MAX_SHOTS = 24;

/**
 * Shot states. The first five are the legacy v1 vocabulary; the seven-state
 * Storyboard state module uses the same strings and adds ready/completed/
 * outdated. Keeping one list here means a persisted shot always normalizes.
 */
export const SHOT_STATES = Object.freeze([
  "draft",
  "ready",
  "approved",
  "generating",
  "completed",
  "outdated",
  "failed",
  "generated",
]);
export const STORYBOARD_DEFAULT_SHOT_COUNT = 6;
export const STORYBOARD_DEFAULT_TOTAL_DURATION = 30;
export const STORYBOARD_ASPECT_RATIOS = ["16:9", "9:16", "1:1", "4:3", "21:9"];

/** Framing, widest to tightest. */
export const SHOT_SIZES = {
  extremeWide: "extreme wide shot",
  wide: "wide shot",
  full: "full shot",
  medium: "medium shot",
  mediumClose: "medium close-up",
  closeUp: "close-up",
  extremeCloseUp: "extreme close-up",
};

export const CAMERA_ANGLES = {
  eyeLevel: "eye-level",
  high: "high angle",
  low: "low angle",
  birdsEye: "bird's-eye view",
  wormsEye: "worm's-eye view",
  overShoulder: "over-the-shoulder",
  pov: "point-of-view",
  dutch: "dutch angle",
};

export const CAMERA_MOVES = {
  static: "static camera",
  pushIn: "camera pushes in",
  pullOut: "camera pulls out",
  panLeft: "camera pans left",
  panRight: "camera pans right",
  tiltUp: "camera tilts up",
  tiltDown: "camera tilts down",
  truckLeft: "camera trucks left",
  truckRight: "camera trucks right",
  orbit: "camera orbits the subject",
  craneUp: "camera cranes up",
  craneDown: "camera cranes down",
  follow: "tracking shot following the subject",
  handheld: "handheld camera",
  zoomIn: "camera zooms in",
  zoomOut: "camera zooms out",
};

/** Speed is folded into the move phrase; a still or handheld camera has none. */
export const MOVE_SPEEDS = { slow: "slowly", normal: "", fast: "quickly" };
const SPEEDLESS_MOVES = new Set(["static", "handheld"]);

const SHOT_DEFAULTS = Object.freeze({
  duration: 5,
  shotSize: "medium",
  angle: "eyeLevel",
  cameraMove: "static",
  moveSpeed: "normal",
  action: "",
  imagePrompt: "",
  motionPrompt: "",
  dialogue: "",
  keyframeId: null,
  state: "draft",
  thumbnail: null,
  videoAsset: null,
  model: null,
  promptSummary: "",
  assetHash: null,
  generatedAt: null,
  retryCount: 0,
  inPoint: 0,
  outPoint: null,
  fit: "cover",
  captionText: "",
  captionFont: "",
  captionSize: 36,
  captionColor: "#ffffff",
  captionPosition: "bottom",
  captionBackground: true,
  transitionIn: "none",
  transitionDuration: 0,
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
  subtitleIn: null,
  subtitleOut: null,
});

const TEXT_FIELDS = ["action", "imagePrompt", "motionPrompt", "dialogue"];

let shotCounter = 0;

/** A fresh, stable shot id. Ids survive reordering, so results map back by id. */
export function createShotId() {
  shotCounter += 1;
  return `shot-${Date.now().toString(36)}-${shotCounter}`;
}

function pickEnum(value, table, fallback) {
  return typeof value === "string" && Object.hasOwn(table, value)
    ? value
    : fallback;
}

function positiveInteger(value, fallback) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= 1 ? number : fallback;
}

/**
 * Coerces any shot-like object into the stored shape. Unknown enum values
 * fall back to defaults instead of throwing: the split output comes from an
 * LLM, and one invented camera term must not discard the whole storyboard.
 */
export function normalizeShot(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const shot = {
    id: typeof source.id === "string" && source.id ? source.id : createShotId(),
    duration: positiveInteger(source.duration, SHOT_DEFAULTS.duration),
    shotSize: pickEnum(source.shotSize, SHOT_SIZES, SHOT_DEFAULTS.shotSize),
    angle: pickEnum(source.angle, CAMERA_ANGLES, SHOT_DEFAULTS.angle),
    cameraMove: pickEnum(
      source.cameraMove,
      CAMERA_MOVES,
      SHOT_DEFAULTS.cameraMove,
    ),
    moveSpeed: pickEnum(source.moveSpeed, MOVE_SPEEDS, SHOT_DEFAULTS.moveSpeed),
    keyframeId:
      typeof source.keyframeId === "string" && source.keyframeId
        ? source.keyframeId
        : null,
    keyframeSignature:
      typeof source.keyframeSignature === "string"
        ? source.keyframeSignature
        : null,
    state: SHOT_STATES.includes(source.state) ? source.state : "draft",
    thumbnail:
      typeof source.thumbnail === "string" && source.thumbnail
        ? source.thumbnail
        : null,
    videoAsset:
      source.videoAsset && typeof source.videoAsset === "object"
        ? source.videoAsset
        : null,
    model: typeof source.model === "string" ? source.model : null,
    promptSummary:
      typeof source.promptSummary === "string" ? source.promptSummary : "",
    assetHash: typeof source.assetHash === "string" ? source.assetHash : null,
    generatedAt: Number.isFinite(source.generatedAt) ? source.generatedAt : null,
    retryCount: Number.isFinite(source.retryCount) ? source.retryCount : 0,
    inPoint: Number.isFinite(source.inPoint) ? Math.max(0, source.inPoint) : 0,
    outPoint: Number.isFinite(source.outPoint) ? Math.max(0, source.outPoint) : null,
    fit: source.fit === "contain" ? "contain" : "cover",
    captionText: typeof source.captionText === "string" ? source.captionText : "",
    captionFont: typeof source.captionFont === "string" ? source.captionFont : "",
    captionSize: Number.isFinite(source.captionSize) ? source.captionSize : 36,
    captionColor: typeof source.captionColor === "string" ? source.captionColor : "#ffffff",
    captionPosition: ["top", "center", "bottom"].includes(source.captionPosition) ? source.captionPosition : "bottom",
    captionBackground: source.captionBackground !== false,
    transitionIn: source.transitionIn === "dissolve" ? "dissolve" : "none",
    transitionDuration: Number.isFinite(source.transitionDuration) ? Math.max(0, source.transitionDuration) : 0,
    volume: Number.isFinite(source.volume) ? Math.min(1, Math.max(0, source.volume)) : 1,
    muted: source.muted === true,
    fadeIn: Number.isFinite(source.fadeIn) ? Math.max(0, source.fadeIn) : 0,
    fadeOut: Number.isFinite(source.fadeOut) ? Math.max(0, source.fadeOut) : 0,
    subtitleIn: Number.isFinite(source.subtitleIn) ? Math.max(0, source.subtitleIn) : null,
    subtitleOut: Number.isFinite(source.subtitleOut) ? Math.max(0, source.subtitleOut) : null,
  };
  for (const field of TEXT_FIELDS) {
    shot[field] = typeof source[field] === "string" ? source[field].trim() : "";
  }
  return shot;
}

export function createShot(overrides = {}) {
  return normalizeShot({ ...SHOT_DEFAULTS, ...overrides, id: createShotId() });
}

/**
 * Rescales shot durations so they add up to `total` seconds, keeping each
 * shot's share. Every shot keeps at least one second. Largest remainders
 * distribute the remaining seconds without losing time to rounding.
 */
export function distributeDurations(shots, total) {
  const target = Math.round(Number(total));
  if (!Number.isFinite(target) || target < 1 || shots.length === 0) {
    return shots;
  }
  const remaining = Math.max(target, shots.length) - shots.length;
  const weights = shots.map((shot) => Math.max(0, Number(shot.duration) || 0));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const shares = weights.map(
    (weight) =>
      (remaining * (weightTotal > 0 ? weight : 1)) /
      (weightTotal > 0 ? weightTotal : shots.length),
  );
  const scaled = shots.map((shot, index) => ({
    ...shot,
    duration: 1 + Math.floor(shares[index]),
  }));
  const extras =
    remaining - shares.reduce((sum, share) => sum + Math.floor(share), 0);
  const order = shares
    .map((share, index) => ({ index, remainder: share - Math.floor(share) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let index = 0; index < extras; index += 1) {
    scaled[order[index].index].duration += 1;
  }
  return scaled;
}

export function totalDuration(shots = []) {
  return shots.reduce((sum, shot) => sum + (Number(shot?.duration) || 0), 0);
}

/** Minimum retained length for a split or trim, in source seconds. */
export const MIN_SHOT_SECONDS = 0.1;

function sourceRange(shot) {
  const source = Number(shot?.videoAsset?.duration);
  const max = Number.isFinite(source) && source > 0 ? source : Infinity;
  const start = Math.min(max, Math.max(0, Number(shot?.inPoint) || 0));
  const end = Math.min(
    max,
    Math.max(start, shot?.outPoint != null ? Number(shot.outPoint) : max),
  );
  return { start, end, max };
}

/** Clamp one trim edit without ever producing a negative or zero-length clip. */
export function trimStoryboardShot(shots, index, patch = {}) {
  return (shots ?? []).map((shot, i) => {
    if (i !== index) return shot;
    const { start, end, max } = sourceRange(shot);
    let inPoint = patch.inPoint !== undefined ? Number(patch.inPoint) : start;
    let outPoint = patch.outPoint !== undefined ? Number(patch.outPoint) : end;
    if (!Number.isFinite(inPoint)) inPoint = start;
    if (!Number.isFinite(outPoint)) outPoint = end;
    inPoint = Math.min(max, Math.max(0, inPoint));
    outPoint = Math.min(max, Math.max(0, outPoint));
    if (outPoint - inPoint < MIN_SHOT_SECONDS) {
      if (patch.inPoint !== undefined) outPoint = Math.min(max, inPoint + MIN_SHOT_SECONDS);
      else inPoint = Math.max(0, outPoint - MIN_SHOT_SECONDS);
    }
    return {
      ...shot,
      inPoint,
      outPoint: Number.isFinite(outPoint) ? outPoint : null,
      state: shot.state === "approved" ? "generated" : shot.state,
    };
  });
}

/** Split one clip at a source time, keeping the incoming transition on the first half. */
export function splitStoryboardShot(shots, index, sourceTime) {
  const list = shots ?? [];
  const shot = list[index];
  if (!shot) return list;
  const { start, end } = sourceRange(shot);
  const at = Math.min(
    end - MIN_SHOT_SECONDS,
    Math.max(start + MIN_SHOT_SECONDS, Number(sourceTime)),
  );
  if (!(at > start && at < end)) return list;
  const first = { ...shot, outPoint: at, state: "generated" };
  const second = normalizeShot({
    ...shot,
    id: createShotId(),
    inPoint: at,
    outPoint: end,
    transitionIn: "none",
    transitionDuration: 0,
    captionText: "",
    state: "generated",
    retryCount: 0,
  });
  return [...list.slice(0, index), first, second, ...list.slice(index + 1)];
}

/** Ripple delete: later shots move left because the timeline is sequential. */
export function rippleDeleteStoryboardShot(shots, index) {
  return (shots ?? []).filter((_, i) => i !== index);
}

/** Track move (single timeline track, so this is a stable reorder). */
export function moveStoryboardShot(shots, from, to) {
  const list = [...(shots ?? [])];
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) {
    return shots;
  }
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  return list;
}

/** Camera direction as one phrase, e.g. "close-up, low angle, camera pushes in slowly". */
export function cameraPhrase(shot) {
  const move = CAMERA_MOVES[shot.cameraMove] ?? CAMERA_MOVES.static;
  const speed = SPEEDLESS_MOVES.has(shot.cameraMove)
    ? ""
    : (MOVE_SPEEDS[shot.moveSpeed] ?? "");
  return [
    SHOT_SIZES[shot.shotSize] ?? SHOT_SIZES.medium,
    CAMERA_ANGLES[shot.angle] ?? CAMERA_ANGLES.eyeLevel,
    speed ? `${move} ${speed}` : move,
  ].join(", ");
}

/** Still-frame prompt for one shot's keyframe. The still has no camera move. */
export function compileKeyframePrompt(shot, board = {}) {
  const framing = [
    SHOT_SIZES[shot.shotSize] ?? SHOT_SIZES.medium,
    CAMERA_ANGLES[shot.angle] ?? CAMERA_ANGLES.eyeLevel,
  ].join(", ");
  return [
    shot.imagePrompt || shot.action,
    `Framing: ${framing}.`,
    board.style?.trim() ? `Style: ${board.style.trim()}.` : "",
    board.aspectRatio ? `Aspect ratio: ${board.aspectRatio}.` : "",
    "One single cinematic film frame. No text, captions, borders or split panels.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Motion prompt for one shot's video, in the timeline form the director-style
 * ComfyUI nodes compile to: a header naming the shot and its length, the
 * camera direction, then the content.
 */
export function compileShotVideoPrompt(shot, index, count, board = {}) {
  return [
    `[Shot ${index + 1}/${count} · ${shot.duration}s] ${cameraPhrase(shot)}.`,
    shot.action,
    shot.motionPrompt,
    shot.dialogue ? `Dialogue: "${shot.dialogue}"` : "",
    board.style?.trim() ? `Style: ${board.style.trim()}.` : "",
    "Start from the first reference image as the opening frame.",
  ]
    .filter(Boolean)
    .join("\n");
}

const enumList = (table) => Object.keys(table).join(" | ");

/** The instruction sent to the chat model to split a story into shots. */
export function buildSplitPrompt({
  story,
  shotCount,
  totalSeconds,
  style,
  aspectRatio,
}) {
  const count = Math.min(
    positiveInteger(shotCount, STORYBOARD_DEFAULT_SHOT_COUNT),
    STORYBOARD_MAX_SHOTS,
  );
  const seconds = positiveInteger(
    totalSeconds,
    STORYBOARD_DEFAULT_TOTAL_DURATION,
  );
  return [
    "You are a film director breaking a story into a shot list for AI image and video generation.",
    `Split the story below into exactly ${count} shots whose durations add up to ${seconds} seconds.`,
    style?.trim() ? `Visual style: ${style.trim()}.` : "",
    aspectRatio ? `Aspect ratio: ${aspectRatio}.` : "",
    "Vary framing and camera work between consecutive shots. Keep character identity, wardrobe and setting consistent across shots.",
    "Write action, imagePrompt, motionPrompt and dialogue in the same language as the story.",
    "Reply with JSON only, no preamble and no code fence, in exactly this shape:",
    '{"shots":[{"duration":5,"shotSize":"medium","angle":"eyeLevel","cameraMove":"pushIn","moveSpeed":"slow","action":"what happens","imagePrompt":"a detailed still-frame description","motionPrompt":"how subjects and camera move","dialogue":""}]}',
    `shotSize: ${enumList(SHOT_SIZES)}`,
    `angle: ${enumList(CAMERA_ANGLES)}`,
    `cameraMove: ${enumList(CAMERA_MOVES)}`,
    `moveSpeed: ${enumList(MOVE_SPEEDS)}`,
    `<story>\n${story}\n</story>`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Parses the chat model's split reply into stored shots. Throws a coded error
 * when the reply holds no usable shot list; tolerates code fences, a bare
 * array, prose around the JSON and invented enum values.
 */
export function parseSplitReply(text, { totalSeconds } = {}) {
  const json = extractJsonReply(text);
  let parsed = null;
  try {
    parsed = json ? JSON.parse(json) : null;
  } catch {
    parsed = null;
  }
  const list = Array.isArray(parsed) ? parsed : parsed?.shots;
  if (!Array.isArray(list)) {
    throw Object.assign(new Error("storyboardParse"), {
      code: "storyboardParse",
    });
  }
  const shots = list
    .slice(0, STORYBOARD_MAX_SHOTS)
    .map((raw) => normalizeShot({ ...raw, id: undefined, keyframeId: null }))
    .filter((shot) => shot.action || shot.imagePrompt || shot.motionPrompt);
  if (shots.length === 0) {
    throw Object.assign(new Error("storyboardParse"), {
      code: "storyboardParse",
    });
  }
  return distributeDurations(shots, totalSeconds);
}

/** Shots that still need a keyframe, in board order. */
export function shotsMissingKeyframes(shots = []) {
  return shots.filter((shot) => !shot.keyframeId);
}

/** A shot is worth rendering when it says something. */
export function isRenderableShot(shot) {
  return Boolean(shot?.action || shot?.imagePrompt || shot?.motionPrompt);
}

/** Caption fields that change the rendered pixels and therefore the cache. */
export function shotCaptionSignature(shot) {
  return JSON.stringify([
    shot?.captionText ?? "",
    shot?.captionFont ?? "",
    shot?.captionSize ?? 36,
    shot?.captionColor ?? "#ffffff",
    shot?.captionPosition ?? "bottom",
    shot?.captionBackground !== false,
  ]);
}

/** One-line record of what a shot asked for, kept with its generated asset. */
export function shotPromptSummary(shot, max = 140) {
  return [shot?.action, shot?.motionPrompt]
    .filter(Boolean)
    .join(" · ")
    .slice(0, max);
}

/** Subtitle window relative to the trimmed shot, clamped after trim/split. */
export function subtitleRange(shot) {
  const duration = shotPlayableDuration(shot);
  const start = Math.min(duration, Math.max(0, Number(shot?.subtitleIn) || 0));
  const end = Math.min(
    duration,
    Math.max(
      start,
      shot?.subtitleOut != null && Number.isFinite(Number(shot.subtitleOut))
        ? Number(shot.subtitleOut)
        : duration,
    ),
  );
  return { start, end, duration };
}

/** Trimmed length of a shot, clamped to its real clip when one is attached. */
export function shotPlayableDuration(shot) {
  const source = Number(shot?.videoAsset?.duration);
  if (!(Number.isFinite(source) && source > 0)) {
    return Math.max(0.001, Number(shot?.duration) || 0);
  }
  const max = source;
  const start = Math.min(max, Math.max(0, Number(shot?.inPoint) || 0));
  const end = Math.min(
    max,
    Math.max(
      start,
      shot?.outPoint != null && Number.isFinite(Number(shot.outPoint))
        ? Number(shot.outPoint)
        : max,
    ),
  );
  const trimmed = end - start;
  return trimmed > 0 ? trimmed : Math.max(0.001, Number(shot?.duration) || 0);
}

/** Replace one shot while keeping its stable id. */
export function replaceShot(shots, id, next) {
  return (shots ?? []).map((shot) =>
    shot.id === id ? normalizeShot({ ...next, id: shot.id }) : shot,
  );
}

/** Move one shot through draft → generated → approved. */
export function setShotState(shots, id, state) {
  if (!SHOT_STATES.includes(state)) return shots;
  return (shots ?? []).map((shot) =>
    shot.id === id ? { ...shot, state } : shot,
  );
}

/** Every shot must be reviewed and approved before the final assembly. */
export function storyboardReady(shots) {
  return (
    Boolean(shots?.length) &&
    shots.every(
      (shot) =>
        Boolean(shot.videoAsset?.url) &&
        ["approved", "completed", "generated"].includes(shot.state),
    )
  );
}

/** The single video prompt sent after the whole board is approved. */
export function compileStoryboardPrompt(shots, board = {}) {
  return (shots ?? [])
    .map((shot, index) =>
      [
        compileShotVideoPrompt(shot, index, shots.length, board),
        shot.imagePrompt ? `Keyframe: ${shot.imagePrompt}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}
