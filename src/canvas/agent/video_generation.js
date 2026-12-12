/**
 * Agent video generation entry point.
 *
 * The agent never owns a provider ticket. It reads the open Storyboard board,
 * preflights the exact selected provider/model, request and price, and asks
 * the trusted Storyboard UI to review the shot. The UI creates the live
 * authorization after the human confirms; only that path may dispatch a
 * provider job. This keeps Codex able to plan and request review without ever
 * granting MCP spending, and the LLM animation path never creates a video job.
 */

import { AGENT_SETTING } from "./agent-settings.js";
import { getSetting } from "../../shared/settings.js";
import { MODEL_ROUTE_ID } from "../../shared/model-routes.js";
import { resolveCanvasModelRoute } from "../model_route_resolver.js";
import { BOARD_MODE } from "../storyboard/storyboard_state.js";
import {
  SUBMISSION_PREFLIGHT_ERROR,
  prepareStoryboardSubmission,
} from "./storyboard_submission.js";

/** Duration used when neither the caller nor the clip reports one. */
export const DEFAULT_VIDEO_SHOT_DURATION = 5;

export const VIDEO_GENERATION_ERROR = Object.freeze({
  NO_MODEL: "generateVideoNoModel",
  NO_STORYBOARD: "generateVideoNoStoryboard",
  FAILED: "generateVideoFailed",
  TIMEOUT: "generateVideoTimeout",
  NO_RESULT: "generateVideoNoResult",
  INSERT_FAILED: "generateVideoInsertFailed",
  CANCELLED: "generateVideoCancelled",
  SHOT_MISSING: "generateVideoShotMissing",
  STILL_MISSING: "generateVideoStillMissing",
  MODE_REQUIRED: "generateVideoModeRequired",
  REVIEW_REQUIRED: "generateVideoReviewRequired",
  QUOTE_UNAVAILABLE: "generateVideoQuoteUnavailable",
});

function videoError(code, detail, extra = {}) {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  Object.assign(error, extra);
  return error;
}

/**
 * The video provider/model the user chose, or the first executable video route.
 * Returns null when no adapter can run video, so the tool can refuse instead of
 * submitting to a provider that has no video path.
 */
export async function resolveVideoRoute({
  readSetting = getSetting,
  resolve = resolveCanvasModelRoute,
} = {}) {
  const providerId = readSetting(AGENT_SETTING.VIDEO_PROVIDER_ID) || null;
  const modelId = readSetting(AGENT_SETTING.VIDEO_MODEL_ID) || null;
  if (providerId) {
    // An explicit provider choice is never traded for another provider. With no
    // model the preflight blocks (NO_MODEL) instead of resolving a remote route.
    return { providerId, modelId };
  }
  const route = await resolve(MODEL_ROUTE_ID.VIDEO_GENERATION);
  if (!route?.providerId || !route?.modelId) return null;
  return { providerId: route.providerId, modelId: route.modelId };
}

/**
 * Duration and pixel size of a clip, read through a detached video element.
 * Resolves null when the platform cannot decode the source; the caller then
 * falls back to an explicit duration instead of blocking the insert.
 */
export function probeVideoMetadata(url, { createVideo = null, timeoutMs = 10_000 } = {}) {
  const makeVideo = createVideo ??
    (typeof document !== "undefined" ? () => document.createElement("video") : null);
  if (typeof makeVideo !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    let video;
    try {
      video = makeVideo();
    } catch {
      return finish(null);
    }
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      finish({
        duration: Number(video.duration) || null,
        width: video.videoWidth || null,
        height: video.videoHeight || null,
      });
      try {
        video.removeAttribute?.("src");
        video.load?.();
      } catch {
        // Releasing the element is best-effort.
      }
    };
    video.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    video.src = url;
  });
}

/**
 * Adds a generated clip to the open Storyboard as a new shot. Kept for the
 * post-confirmation app path; the agent tool itself never calls a provider.
 */
export async function insertVideoShot({
  url,
  duration,
  width = null,
  height = null,
  bridge = globalThis.window?.__vooStoryboard,
} = {}) {
  if (!bridge?.edit) {
    throw videoError(VIDEO_GENERATION_ERROR.NO_STORYBOARD);
  }
  const result = await bridge.edit({
    op: "add",
    videoUrl: url,
    duration,
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
  });
  return {
    inserted: true,
    shots: result?.shots ?? null,
    canUndo: result?.canUndo ?? null,
  };
}

/** The still a shot will actually send as its approved first frame. */
export function approvedStillOf(shot) {
  return (
    shot?.thumbnail ??
    shot?.keyframeId ??
    shot?.videoAsset?.assetHash ??
    shot?.assetHash ??
    shot?.approval?.stillHash ??
    null
  );
}

/** Normalizes the bridge/board read into the board fields preflight needs. */
export function normalizeSubmissionBoard(raw) {
  if (!raw?.shots) return null;
  const source = raw.board ?? raw;
  const shots = source.shots.map((shot, index) => ({
    ...shot,
    index: Number.isInteger(shot.index) ? shot.index : index,
  }));
  const approvals =
    source.approvals ??
    Object.fromEntries(
      shots
        .filter((shot) => shot.approval)
        .map((shot) => [
          shot.id,
          {
            shotId: shot.id,
            versionHash: shot.approval.versionHash ?? shot.versionHash ?? null,
            stillHash: shot.approval.stillHash ?? null,
            paramsHash: shot.approval.paramsHash ?? null,
            referenceHashes: shot.approval.referenceHashes ?? [],
            mode: shot.approval.mode ?? source.mode ?? null,
            quote: shot.approval.quote ?? shot.quote ?? {},
            approvedAt: shot.approval.approvedAt ?? null,
          },
        ]),
    );
  return {
    id: source.id ?? source.boardId ?? "storyboard",
    mode: source.mode ?? null,
    modeChosen: source.modeChosen ?? source.mode != null,
    output: source.output ?? {},
    pricing: source.pricing ?? {},
    approvals,
    shots,
  };
}

async function readBoard(bridge) {
  if (!bridge) throw videoError(VIDEO_GENERATION_ERROR.NO_STORYBOARD);
  const raw =
    typeof bridge.readBoard === "function"
      ? await bridge.readBoard()
      : typeof bridge.read === "function"
        ? await bridge.read()
        : await bridge.edit({ op: "read" });
  const board = normalizeSubmissionBoard(raw);
  if (!board) throw videoError(VIDEO_GENERATION_ERROR.NO_STORYBOARD);
  return board;
}

function selectShot(board, shotId) {
  if (shotId) {
    const shot = board.shots.find((item) => item.id === shotId);
    if (!shot) throw videoError(VIDEO_GENERATION_ERROR.SHOT_MISSING, String(shotId));
    return shot;
  }
  const approved = board.shots.filter(
    (shot) => shot.state === "approved" || shot.approval?.valid === true,
  );
  if (approved.length === 1) return approved[0];
  if (board.shots.length === 1) return board.shots[0];
  throw videoError(
    VIDEO_GENERATION_ERROR.SHOT_MISSING,
    approved.length ? "multipleApprovedShots" : "noApprovedShot",
  );
}

/**
 * Preflights one shot and asks the Storyboard UI to review it. No provider is
 * called and no spending authority is created here.
 *
 * The request, image, shot version, mode and quote all come from the board's
 * approved shot. Arguments may only select the shot; prompt/duration/image/
 * quote arguments are never trusted.
 */
export async function generateVideo(args = {}, context = {}) {
  const bridge = context.bridge ?? globalThis.window?.__vooStoryboard;
  if (!bridge?.edit) throw videoError(VIDEO_GENERATION_ERROR.NO_STORYBOARD);
  const board = context.board
    ? normalizeSubmissionBoard(context.board)
    : await readBoard(bridge);
  const shot = selectShot(board, args.shotId);
  if (!board.modeChosen || !board.mode) {
    throw videoError(VIDEO_GENERATION_ERROR.MODE_REQUIRED);
  }
  if (board.mode !== BOARD_MODE.VIDEO_MODEL && board.mode !== BOARD_MODE.LLM_ANIMATION) {
    throw videoError(VIDEO_GENERATION_ERROR.MODE_REQUIRED, String(board.mode));
  }
  const still = approvedStillOf(shot);
  if (!still) throw videoError(VIDEO_GENERATION_ERROR.STILL_MISSING, shot.id);

  const preflight = await (context.prepare ?? prepareStoryboardSubmission)({
    board,
    shotId: shot.id,
    ...(context.preflightOptions ?? {}),
  });

  if (board.mode === BOARD_MODE.LLM_ANIMATION) {
    // Local planner/renderer path: no provider, no model, no video job.
    return {
      ok: true,
      status: "llmAnimation",
      shotId: shot.id,
      versionHash: shot.versionHash ?? null,
      providerId: null,
      modelId: null,
      request: null,
      quote: preflight.quote,
      videoJobs: 0,
    };
  }

  if (!preflight.quote?.available) {
    throw videoError(
      VIDEO_GENERATION_ERROR.QUOTE_UNAVAILABLE,
      preflight.quote?.reason ?? "unknown",
      { quote: preflight.quote, shotId: shot.id },
    );
  }

  const review = typeof bridge.requestReview === "function"
    ? await bridge.requestReview({
        shotId: shot.id,
        versionHash: shot.versionHash ?? null,
        providerId: preflight.providerId,
        modelId: preflight.modelId,
        quote: preflight.quote,
      })
    : null;
  if (review?.submitted) {
    // The trusted UI submitted after a human confirmation; the agent did not.
    return { ok: true, status: "submitted", shotId: shot.id, submission: review.submission ?? null };
  }
  return {
    ok: true,
    status: "reviewRequired",
    shotId: shot.id,
    versionHash: shot.versionHash ?? null,
    providerId: preflight.providerId,
    modelId: preflight.modelId,
    request: preflight.request,
    quote: preflight.quote,
    gate: review?.gate ?? null,
  };
}

export const VIDEO_TOOL_SCHEMAS = Object.freeze([
  {
    type: "function",
    function: {
      name: "generate_video",
      description:
        "Prepare one Storyboard shot for a video generation and open the Storyboard review UI. The exact approved still, shot version, request, mode and price come from the open board; the human confirms there and only the trusted app submits the provider job. Never submits on its own. The LLM animation path never creates a video job.",
      parameters: {
        type: "object",
        properties: {
          shotId: {
            type: "string",
            description: "Stable id of the approved shot; omitted when exactly one shot is approved.",
          },
        },
        required: [],
      },
    },
  },
]);

export const VIDEO_TOOL_EXECUTORS = Object.freeze({
  generate_video: generateVideo,
});
