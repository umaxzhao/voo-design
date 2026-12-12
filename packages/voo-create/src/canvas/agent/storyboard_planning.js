/**
 * Storyboard planning and post-generation review for the agent.
 *
 * Planning is declarative: the agent writes the script and shot composition,
 * this module keeps stable shot ids, aspect, duration, references and
 * continuity anchors, and every revision is marked as requiring the user's
 * approval again. Stills are never generated here; they go through the
 * existing image path with its separate image-cost approval.
 *
 * Post-check compares generated shots with the approved board and reports per
 * dimension whether the evidence came from the actual video, a still/frame, or
 * was unavailable. It only flags shots: resubmission stays a user decision.
 */
import {
  STORYBOARD_ASPECT_RATIOS,
  STORYBOARD_MAX_SHOTS,
  distributeDurations,
} from "../storyboard/storyboard_model.js";
import {
  animationDuration,
  animationSignature,
  describeAnimation,
  normalizeDeclarativeAnimation,
} from "../storyboard/storyboard_animation.js";

/** Ordered stages for a complex video brief. */
export const STORYBOARD_PLAN_STAGES = Object.freeze([
  "script",
  "composition",
  "references",
  "stills",
  "approval",
]);

/** The user picks one explicitly; this module never switches silently. */
export const STORYBOARD_MODES = Object.freeze(["llm_animation", "video_model"]);

/** Dimensions compared after generation. */
export const STORYBOARD_POSTCHECK_DIMENSIONS = Object.freeze([
  "subject",
  "framing",
  "brand",
  "motion",
  "extraObjects",
  "continuity",
  "duration",
]);

/** Where a check's evidence came from. */
export const STORYBOARD_POSTCHECK_STATUS = Object.freeze({
  VIDEO: "actual-video",
  FRAME: "frame",
  UNAVAILABLE: "unavailable",
});

/** Allowed duration drift before a shot is flagged. */
export const DURATION_TOLERANCE_SECONDS = 0.5;

/** Short agent-facing guidance, appended to the storyboard tool description. */
export const STORYBOARD_PLANNING_GUIDANCE =
  "For a complex video brief, plan before generating: script, shot composition and reference assets first, then stills through the existing image tool only after separate image-cost approval, and stop for user approval before any clip generation. The user must choose the mode explicitly (llm_animation or video_model); never switch silently and never submit paid media in llm_animation. Target edits by stable shot id, aspect ratio, duration, references and continuity impact. After clips exist, compare each shot with the approved board and flag mismatches; receipts are evidence only, so never resubmit a shot automatically.";

const isPositiveNumber = (value) => Number.isFinite(Number(value)) && Number(value) > 0;

function planningError(code, message) {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

function uniqueStrings(values = []) {
  const seen = new Set();
  const result = [];
  for (const value of values ?? []) {
    const text = String(value ?? "").trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

function normalizeText(value) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Token containment: "NOIR bottle" matches "black NOIR bottle", "bottle" does not match "gold cap". */
function textMatches(expected, observed) {
  const left = normalizeText(expected);
  const right = normalizeText(observed);
  if (!left) return true;
  if (!right) return false;
  if (right === left || right.includes(left) || left.includes(right)) return true;
  const tokens = left.split(/[^a-z0-9\u4e00-\u9fff]+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => right.includes(token));
}

function isEmptyExpectation(value) {
  return Array.isArray(value) ? value.length === 0 : !normalizeText(value);
}

export function normalizeAspectRatio(value, fallback = "16:9") {
  const text = String(value ?? "").trim();
  return STORYBOARD_ASPECT_RATIOS.includes(text) ? text : fallback;
}

/** Coerces one planned shot while keeping its stable id. */
export function normalizePlanShot(raw = {}, index = 0) {
  const source = raw && typeof raw === "object" ? raw : {};
  const expectSource = source.expect && typeof source.expect === "object" ? source.expect : {};
  const pickText = (key) => {
    const value = expectSource[key] ?? source[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const duration = isPositiveNumber(source.duration)
    ? Math.max(1, Math.round(Number(source.duration)))
    : 5;
  const animation = source.animation
    ? normalizeDeclarativeAnimation(source.animation, { duration })
    : null;
  return {
    id:
      typeof source.id === "string" && source.id.trim()
        ? source.id.trim()
        : `shot-${index + 1}`,
    duration,
    animation,
    animationSignature: animationSignature(animation),
    action: typeof source.action === "string" ? source.action.trim() : "",
    imagePrompt: typeof source.imagePrompt === "string" ? source.imagePrompt.trim() : "",
    motionPrompt: typeof source.motionPrompt === "string" ? source.motionPrompt.trim() : "",
    references: uniqueStrings(source.references),
    expect: {
      subject: pickText("subject"),
      framing: pickText("framing"),
      brand: pickText("brand"),
      motion: pickText("motion"),
      objects: uniqueStrings(expectSource.objects ?? source.objects),
      continuity: uniqueStrings(expectSource.continuity ?? source.continuity),
    },
  };
}

function assertUniqueShotIds(shots) {
  const seen = new Set();
  for (const shot of shots) {
    if (seen.has(shot.id)) {
      throw planningError("SHOT_ID_DUPLICATE", `Duplicate shot id ${shot.id}`);
    }
    seen.add(shot.id);
  }
}

/** Union of every shot's continuity anchors, in first-seen order. */
export function continuityAnchors(shots = []) {
  return uniqueStrings(shots.flatMap((shot) => shot?.expect?.continuity ?? []));
}

function stageStatus(id, { brief, shots, references }) {
  switch (id) {
    case "script":
      return shots.length ? "done" : brief ? "ready" : "pending";
    case "composition":
      return shots.length ? "done" : "pending";
    case "references":
      return references.length ? "done" : shots.length ? "next" : "pending";
    case "stills":
      return "requires-image-cost-approval";
    case "approval":
      return "stop-for-user-approval";
    default:
      return "pending";
  }
}

function stagesFor({ brief, shots, references }) {
  return STORYBOARD_PLAN_STAGES.map((id) => ({
    id,
    status: stageStatus(id, { brief, shots, references }),
  }));
}

function nextStageFor({ shots, references }) {
  if (!shots.length) return "script";
  if (!references.length) return "references";
  return "stills";
}

/**
 * Builds a plan from a brief and (optionally) the agent's shot script.
 * Nothing is generated and nothing is charged.
 */
export function buildStoryboardPlan(options = {}) {
  const brief = typeof options.brief === "string" ? options.brief.trim() : "";
  const aspectRatio = normalizeAspectRatio(options.aspectRatio);
  const references = uniqueStrings(options.references);
  const style = typeof options.style === "string" ? options.style.trim() : "";
  const requestedMode = options.mode ?? options.motionSource;
  const mode = STORYBOARD_MODES.includes(requestedMode) ? requestedMode : null;
  const requestedTotal = Number(options.totalSeconds);

  let shots = (Array.isArray(options.shots) ? options.shots : [])
    .slice(0, STORYBOARD_MAX_SHOTS)
    .map(normalizePlanShot);
  assertUniqueShotIds(shots);
  if (shots.length && isPositiveNumber(requestedTotal)) {
    shots = distributeDurations(shots, requestedTotal);
  }

  const totalSeconds = shots.length
    ? shots.reduce((sum, shot) => sum + shot.duration, 0)
    : isPositiveNumber(requestedTotal)
      ? Math.round(requestedTotal)
      : 0;
  const stages = stagesFor({ brief, shots, references });

  return {
    brief,
    aspectRatio,
    totalSeconds,
    style,
    mode,
    modeChosen: Boolean(mode),
    modeChoices: [...STORYBOARD_MODES],
    references,
    shots,
    continuity: continuityAnchors(shots),
    stages,
    nextStage: nextStageFor({ shots, references }),
    requiresUserApproval: true,
    imageCostApproval: "separate",
    autoGenerate: false,
    stopAfter: "approval",
  };
}

/** Added/removed continuity anchors between two revisions. */
export function continuityImpact(before = [], after = []) {
  const previous = uniqueStrings(before);
  const next = uniqueStrings(after);
  const added = next.filter(
    (anchor) => !previous.some((old) => textMatches(anchor, old)),
  );
  const removed = previous.filter(
    (anchor) => !next.some((current) => textMatches(anchor, current)),
  );
  return { added, removed, changed: added.length + removed.length > 0 };
}

/**
 * Applies one targeted revision by stable shot id (or a board-level field).
 * Returns the next plan plus what changed; approval is required again.
 */
export function reviseStoryboardPlan(plan, edit = {}) {
  const source = plan && typeof plan === "object" ? plan : {};
  const next = {
    ...source,
    aspectRatio: normalizeAspectRatio(source.aspectRatio),
    references: uniqueStrings(source.references),
    shots: (source.shots ?? []).map(normalizePlanShot),
  };
  assertUniqueShotIds(next.shots);

  const changes = [];
  const invalidated = new Set();
  const targetId =
    typeof edit.targetId === "string"
      ? edit.targetId
      : typeof edit.id === "string"
        ? edit.id
        : null;
  const targetIndex = targetId
    ? next.shots.findIndex((shot) => shot.id === targetId)
    : -1;
  if (targetId && targetIndex < 0) {
    throw planningError("SHOT_NOT_FOUND", `No shot with stable id ${targetId}`);
  }
  const target = targetIndex >= 0 ? next.shots[targetIndex] : null;
  const beforeAnchors = target
    ? [...target.expect.continuity]
    : continuityAnchors(next.shots);
  const totalBefore = next.shots.reduce((sum, shot) => sum + shot.duration, 0);

  const record = (field, from, to) => {
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    changes.push({ field, from, to });
  };

  if (edit.aspectRatio !== undefined) {
    const aspectRatio = normalizeAspectRatio(edit.aspectRatio);
    record("aspectRatio", next.aspectRatio, aspectRatio);
    next.aspectRatio = aspectRatio;
    next.shots.forEach((shot) => invalidated.add(shot.id));
  }
  if (edit.mode !== undefined || edit.motionSource !== undefined) {
    const requestedMode = edit.mode ?? edit.motionSource;
    const mode = STORYBOARD_MODES.includes(requestedMode) ? requestedMode : null;
    record("mode", next.mode ?? null, mode);
    next.mode = mode;
    next.modeChosen = Boolean(mode);
  }
  if (typeof edit.style === "string") {
    record("style", next.style ?? "", edit.style.trim());
    next.style = edit.style.trim();
  }

  if (target) {
    if (edit.duration !== undefined && isPositiveNumber(edit.duration)) {
      const duration = Math.max(1, Math.round(Number(edit.duration)));
      record(`shots.${target.id}.duration`, target.duration, duration);
      if (target.animation && animationDuration(target.animation) > duration) {
        throw planningError(
          "ANIMATION_EXCEEDS_DURATION",
          `Shot ${target.id} animation runs to ${animationDuration(target.animation)}s; revise the animation before shortening the shot to ${duration}s`,
        );
      }
      target.duration = duration;
    }
    if (edit.animation !== undefined || edit.removeAnimation === true) {
      const animation = edit.removeAnimation
        ? null
        : normalizeDeclarativeAnimation(edit.animation, { duration: target.duration });
      record(
        `shots.${target.id}.animation`,
        describeAnimation(target.animation),
        describeAnimation(animation),
      );
      target.animation = animation;
      target.animationSignature = animationSignature(animation);
      invalidated.add(target.id);
    }
    if (Array.isArray(edit.references)) {
      record(`shots.${target.id}.references`, target.references, uniqueStrings(edit.references));
      target.references = uniqueStrings(edit.references);
    }
    if (Array.isArray(edit.addReferences)) {
      target.references = uniqueStrings([...target.references, ...edit.addReferences]);
    }
    if (Array.isArray(edit.removeReferences)) {
      const remove = new Set(edit.removeReferences.map(normalizeText));
      target.references = target.references.filter(
        (reference) => !remove.has(normalizeText(reference)),
      );
    }
    for (const key of ["subject", "framing", "brand", "motion"]) {
      if (typeof edit[key] === "string") {
        const value = edit[key].trim();
        record(`shots.${target.id}.${key}`, target.expect[key], value);
        target.expect[key] = value;
      }
    }
    if (Array.isArray(edit.objects)) {
      record(`shots.${target.id}.objects`, target.expect.objects, uniqueStrings(edit.objects));
      target.expect.objects = uniqueStrings(edit.objects);
    }
    if (Array.isArray(edit.continuity)) {
      record(
        `shots.${target.id}.continuity`,
        target.expect.continuity,
        uniqueStrings(edit.continuity),
      );
      target.expect.continuity = uniqueStrings(edit.continuity);
    }
    for (const key of ["action", "imagePrompt", "motionPrompt"]) {
      if (typeof edit[key] === "string") {
        record(`shots.${target.id}.${key}`, target[key], edit[key].trim());
        target[key] = edit[key].trim();
      }
    }
    invalidated.add(target.id);
  } else {
    if (Array.isArray(edit.references)) {
      record("references", next.references, uniqueStrings(edit.references));
      next.references = uniqueStrings(edit.references);
    }
    if (Array.isArray(edit.addReferences)) {
      next.references = uniqueStrings([...next.references, ...edit.addReferences]);
    }
    if (Array.isArray(edit.removeReferences)) {
      const remove = new Set(edit.removeReferences.map(normalizeText));
      next.references = next.references.filter(
        (reference) => !remove.has(normalizeText(reference)),
      );
    }
    if (typeof edit.brief === "string") {
      record("brief", next.brief, edit.brief.trim());
      next.brief = edit.brief.trim();
    }
  }

  const afterAnchors = target
    ? [...target.expect.continuity]
    : continuityAnchors(next.shots);
  next.totalSeconds = next.shots.reduce((sum, shot) => sum + shot.duration, 0);
  next.continuity = continuityAnchors(next.shots);
  next.stages = stagesFor({
    brief: next.brief,
    shots: next.shots,
    references: next.references,
  });
  next.nextStage = nextStageFor({ shots: next.shots, references: next.references });
  next.modeChosen = Boolean(next.mode);

  return {
    plan: next,
    changes,
    continuityImpact: continuityImpact(beforeAnchors, afterAnchors),
    durationImpact: {
      before: totalBefore,
      after: next.totalSeconds,
      changed: totalBefore !== next.totalSeconds,
    },
    invalidatedShotIds: [...invalidated],
    requiresUserApproval: true,
    resubmit: false,
  };
}

function normalizeCapabilities(capabilities = {}) {
  const video =
    capabilities.video === true ||
    capabilities.actualVideo === true ||
    capabilities.clip === true;
  const frames =
    video ||
    capabilities.frames === true ||
    capabilities.frame === true ||
    capabilities.stills === true;
  return { video, frames };
}

function finding(dimension, status, expected, observed, detail = "") {
  return {
    dimension,
    status,
    expected,
    observed,
    ...(detail ? { detail } : {}),
  };
}

/**
 * Capability-gated comparison of generated shots with the approved board.
 * Never resubmits: a mismatch only flags the shot.
 */
export function compareGeneratedShots({
  plan,
  generated = [],
  capabilities = {},
  observations = {},
  durationTolerance = DURATION_TOLERANCE_SECONDS,
} = {}) {
  const boardShots = (Array.isArray(plan) ? plan : (plan?.shots ?? [])).map(
    normalizePlanShot,
  );
  const { video: canVideo, frames: canFrames } = normalizeCapabilities(capabilities);
  const generatedById = new Map();
  (generated ?? []).forEach((item, index) => {
    const id =
      typeof item?.id === "string" && item.id
        ? item.id
        : boardShots[index]?.id;
    if (id) generatedById.set(id, item);
  });

  const shots = boardShots.map((board) => {
    const generatedShot = generatedById.get(board.id) ?? null;
    const observed = observations?.[board.id] ?? {};
    const videoObservation =
      generatedShot?.hasVideo && canVideo ? (observed.video ?? null) : null;
    const frameObservation =
      canFrames && (generatedShot?.hasVideo || generatedShot?.thumbnail)
        ? (observed.frame ?? null)
        : null;
    const checks = {};
    const unchecked = {};
    const findings = [];

    const markUnavailable = (dimension, reason) => {
      checks[dimension] = STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE;
      unchecked[dimension] = reason;
    };
    const mark = (dimension, status, expected, observedValue, mismatch) => {
      if (observedValue == null) {
        markUnavailable(dimension, "The observation did not include this field.");
        return;
      }
      checks[dimension] = status;
      if (mismatch) {
        findings.push(finding(dimension, status, expected, observedValue));
      }
    };

    if (!generatedShot) {
      findings.push(
        finding(
          "clip",
          STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE,
          board.id,
          null,
          "No generated shot for this board shot.",
        ),
      );
      for (const dimension of STORYBOARD_POSTCHECK_DIMENSIONS) {
        markUnavailable(dimension, "No generated media for this shot.");
      }
      return { id: board.id, flagged: true, checks, unchecked, findings };
    }

    // Approval history is evidence for reconciliation, never spending authority.
    const approvalVersion = generatedShot.approval?.versionHash ?? null;
    if (
      generatedShot.approval &&
      (generatedShot.approval.valid === false ||
        (approvalVersion && generatedShot.versionHash && approvalVersion !== generatedShot.versionHash))
    ) {
      findings.push(
        finding(
          "approval",
          STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE,
          generatedShot.versionHash ?? null,
          approvalVersion,
          "Approval is not valid for the current shot version; it cannot authorize spending.",
        ),
      );
    }

    for (const dimension of ["subject", "framing", "brand", "extraObjects", "continuity"]) {
      const expected =
        dimension === "extraObjects"
          ? board.expect.objects
          : dimension === "continuity"
            ? board.expect.continuity
            : board.expect[dimension];
      if (isEmptyExpectation(expected)) {
        const status = videoObservation
          ? STORYBOARD_POSTCHECK_STATUS.VIDEO
          : frameObservation
            ? STORYBOARD_POSTCHECK_STATUS.FRAME
            : STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE;
        checks[dimension] = status;
        if (status === STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE) {
          unchecked[dimension] = "No media evidence for this shot.";
        } else {
          unchecked[dimension] = "The board has no expectation for this check.";
        }
        continue;
      }
      const source = videoObservation ?? frameObservation;
      if (!source) {
        markUnavailable(
          dimension,
          "No usable video or frame evidence for this shot.",
        );
        continue;
      }
      const status = videoObservation
        ? STORYBOARD_POSTCHECK_STATUS.VIDEO
        : STORYBOARD_POSTCHECK_STATUS.FRAME;
      if (dimension === "extraObjects") {
        if (!Array.isArray(source.objects)) {
          markUnavailable(dimension, "The observation did not include objects.");
          continue;
        }
        const observedObjects = uniqueStrings(source.objects);
        const extras = observedObjects.filter(
          (item) => !expected.some((wanted) => textMatches(wanted, item)),
        );
        mark(dimension, status, expected, observedObjects, extras.length > 0);
        if (extras.length) {
          findings.at(-1).detail = `Unexpected objects: ${extras.join(", ")}`;
        }
      } else if (dimension === "continuity") {
        if (!Array.isArray(source.continuity)) {
          markUnavailable(dimension, "The observation did not include continuity.");
          continue;
        }
        const observedAnchors = uniqueStrings(source.continuity);
        const missing = expected.filter(
          (anchor) => !observedAnchors.some((seen) => textMatches(anchor, seen)),
        );
        mark(dimension, status, expected, observedAnchors, missing.length > 0);
        if (missing.length) {
          findings.at(-1).detail = `Missing continuity: ${missing.join(", ")}`;
        }
      } else {
        const observedValue = source[dimension];
        mark(
          dimension,
          status,
          expected,
          observedValue,
          !textMatches(expected, observedValue),
        );
      }
    }

    if (isEmptyExpectation(board.expect.motion)) {
      checks.motion = videoObservation
        ? STORYBOARD_POSTCHECK_STATUS.VIDEO
        : STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE;
      unchecked.motion = videoObservation
        ? "The board has no motion expectation."
        : "Motion requires actual video evidence.";
    } else if (!videoObservation) {
      markUnavailable(
        "motion",
        "Motion requires actual video evidence; stills cannot prove it.",
      );
    } else {
      mark(
        "motion",
        STORYBOARD_POSTCHECK_STATUS.VIDEO,
        board.expect.motion,
        videoObservation.motion,
        !textMatches(board.expect.motion, videoObservation.motion),
      );
    }

    const actualDuration =
      isPositiveNumber(generatedShot.duration) &&
      (generatedShot.hasVideo || generatedShot.durationSource === "clip")
        ? Number(generatedShot.duration)
        : null;
    if (actualDuration == null) {
      markUnavailable("duration", "Actual clip duration is not available.");
    } else {
      const status = generatedShot.hasVideo
        ? STORYBOARD_POSTCHECK_STATUS.VIDEO
        : STORYBOARD_POSTCHECK_STATUS.FRAME;
      checks.duration = status;
      const drift = Math.abs(actualDuration - board.duration);
      if (drift > durationTolerance) {
        findings.push(
          finding(
            "duration",
            status,
            board.duration,
            actualDuration,
            `Drift ${drift.toFixed(2)}s exceeds ${durationTolerance}s.`,
          ),
        );
      }
    }

    return {
      id: board.id,
      flagged: findings.length > 0,
      checks,
      unchecked,
      findings,
    };
  });

  const allChecks = shots.flatMap((shot) => Object.values(shot.checks));
  const count = (status) => allChecks.filter((value) => value === status).length;
  return {
    capabilities: { video: canVideo, frames: canFrames },
    shots,
    summary: {
      shots: shots.length,
      flagged: shots.filter((shot) => shot.flagged).length,
      videoChecks: count(STORYBOARD_POSTCHECK_STATUS.VIDEO),
      frameChecks: count(STORYBOARD_POSTCHECK_STATUS.FRAME),
      unavailableChecks: count(STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE),
    },
    resubmit: false,
    autoResubmit: false,
    spendingAuthority: false,
    receiptsAreEvidenceOnly: true,
  };
}
