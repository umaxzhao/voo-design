/**
 * The `llm_animation` render path: a Storyboard made of stills plus declarative
 * keyframes is painted locally, frame by frame, and encoded with the existing
 * local assembly. No video provider or model is ever contacted, so this path
 * can never spend media money.
 *
 * A `localOnly` ticket from `confirmShot` reaches the renderer exactly once:
 * consumption happens in trusted app memory before a frame is drawn, and the
 * durable receipt is written for the same shot version. Undo, redo, a reload or
 * a serialized approval cannot re-render an approved version; a new render
 * needs a new human approval.
 */
import { fitVideoRect, videoOutputDimensions, DEFAULT_VIDEO_OUTPUT } from "./video_output_presets.js";
import { assembleStoryboardMp4 } from "./storyboard_assembly.js";
import { buildStoryboardSrt } from "./storyboard_srt.js";
import {
  BOARD_MODE,
  PRICE_KIND,
  boardReducer,
  estimateBoardCost,
  isApprovalValid,
} from "./storyboard_state.js";
import { normalizeShot } from "./storyboard_model.js";
import {
  animationDuration,
  animationSignature,
  normalizeDeclarativeAnimation,
  sampleAnimation,
} from "./storyboard_animation.js";

export const LLM_ANIMATION_ERROR = Object.freeze({
  MODE_REQUIRED: "storyboardLlmRenderModeRequired",
  PROVIDER_FORBIDDEN: "storyboardLlmMustNotSubmitVideo",
  TICKET_REQUIRED: "storyboardLlmTicketRequired",
  TICKET_USED: "storyboardLlmTicketUsed",
  APPROVAL_OUTDATED: "storyboardApprovalOutdated",
  SHOT_MISSING: "storyboardShotMissing",
  STILL_REQUIRED: "storyboardLlmStillRequired",
  EMPTY: "storyboardLlmEmpty",
});

function llmError(code, detail) {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  return error;
}

/** Trusted app memory for this session: one render per approval. */
const consumedLocalTickets = new Set();

/** Test-only: forget consumed tickets between isolated cases. */
export function resetLocalAnimationTickets() {
  consumedLocalTickets.clear();
}

function localTicketKey(shot, ticket) {
  const approvalId = ticket?.approval?.approvalId ?? ticket?.approvalId ?? null;
  return `${shot.id}:${shot.versionHash}:${approvalId ?? ticket?.confirmedAt ?? "unknown"}`;
}

/**
 * Validates and consumes a `localOnly` ticket. Returns the board with a
 * `submitting` receipt; throws when the ticket is not local-only, carries an
 * authorization id, targets another shot version, or was already consumed.
 */
export function consumeLocalAnimationTicket({ board, shotId, ticket, now = Date.now() } = {}) {
  if (board?.mode !== BOARD_MODE.LLM_ANIMATION) {
    throw llmError(LLM_ANIMATION_ERROR.MODE_REQUIRED, String(board?.mode ?? "none"));
  }
  if (!ticket || ticket.localOnly !== true || ticket.authorizationId != null) {
    throw llmError(LLM_ANIMATION_ERROR.PROVIDER_FORBIDDEN, "a localOnly ticket without authorization is required");
  }
  const shot = (board.shots ?? []).find((item) => item.id === shotId);
  if (!shot) throw llmError(LLM_ANIMATION_ERROR.SHOT_MISSING, String(shotId));
  if (ticket.shotId !== shot.id || ticket.versionHash !== shot.versionHash) {
    throw llmError(LLM_ANIMATION_ERROR.APPROVAL_OUTDATED);
  }
  if (!isApprovalValid(board, shot)) throw llmError(LLM_ANIMATION_ERROR.APPROVAL_OUTDATED);
  if (shot.animation && shot.keyframeSignature !== animationSignature(shot.animation)) {
    throw llmError(
      LLM_ANIMATION_ERROR.APPROVAL_OUTDATED,
      "the shot identity does not bind its animation; bind it before approval",
    );
  }

  const key = localTicketKey(shot, ticket);
  // The durable receipt only blocks an in-flight render; a finished local
  // render is free and reproducible, so the same human approval may render
  // it again after a reload. The in-memory set is the exactly-once guard for
  // this session: undo, redo or a serialized board cannot reuse it.
  const inFlight = (board.receipts ?? []).some(
    (receipt) =>
      receipt.shotId === shot.id &&
      receipt.versionHash === shot.versionHash &&
      receipt.outcome === "submitting",
  );
  if (consumedLocalTickets.has(key) || inFlight) {
    throw llmError(LLM_ANIMATION_ERROR.TICKET_USED, "this approval was already rendered");
  }
  consumedLocalTickets.add(key);

  const estimate = estimateBoardCost(board);
  const part = estimate[PRICE_KIND.LLM] ?? { available: false, amount: null, reason: "unavailable" };
  const receipt = {
    id: `storyboard-local-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    approvalId: ticket.approval?.approvalId ?? null,
    shotId: shot.id,
    versionHash: shot.versionHash,
    mode: board.mode,
    kind: PRICE_KIND.LLM,
    submittedAt: now,
    settledAt: null,
    outcome: "submitting",
    providerTaskId: null,
    cost: {
      currency: estimate.currency,
      estimated: part.available ? part.amount : null,
      actual: null,
      unknownReason: part.available ? null : part.reason ?? "unavailable",
    },
    authorizationId: null,
  };
  return {
    board: boardReducer(board, { type: "submit", shotId: shot.id, receipt }, now),
    receipt,
    shot,
    key,
  };
}

/** Records a finished local movie on the shot. */
export function settleLocalAnimationRender({
  board,
  receiptId,
  movie,
  assetUrl,
  assetHash = null,
  now = Date.now(),
} = {}) {
  return boardReducer(
    board,
    {
      type: "generation_result",
      receiptId,
      taskId: null,
      asset: {
        url: assetUrl,
        assetHash,
        mimeType: "video/mp4",
        kind: "local-animation",
        width: movie?.width ?? null,
        height: movie?.height ?? null,
        duration: movie?.duration ?? null,
      },
      assetHash,
      duration: movie?.duration ?? null,
      model: "local",
    },
    now,
  );
}

/** Records a failed local render; the approval stays consumed. */
export function failLocalAnimationRender({ board, receiptId, now = Date.now() } = {}) {
  return boardReducer(board, { type: "generation_failed", receiptId }, now);
}

const stillCache = new Map();

async function loadStill(src) {
  if (stillCache.has(src)) return stillCache.get(src);
  const promise = (async () => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
  })();
  stillCache.set(src, promise);
  try {
    return await promise;
  } catch (error) {
    stillCache.delete(src);
    throw error;
  }
}

/**
 * Default frame painter: the shot's still, fitted to the output, transformed by
 * the animation sampled at the shot-local time. Values are the same numbers the
 * editable Motion timeline evaluates.
 */
export async function drawAnimatedStillFrame(context, shot, localFrame, _globalFrame, info = {}) {
  const width = info.width ?? context.canvas.width;
  const height = info.height ?? context.height ?? context.canvas.height;
  const fps = info.fps ?? 30;
  const image = await loadStill(shot.thumbnail);
  const base = fitVideoRect(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
    width,
    height,
    shot.fit === "contain" ? "contain" : "cover",
  );
  const localTime = Math.max(0, localFrame / fps);
  const values = sampleAnimation(shot.animation, localTime);
  const scaleX = values.width != null ? values.width / base.width : 1;
  const scaleY = values.height != null ? values.height / base.height : 1;
  const opacity = Math.min(1, Math.max(0, values.opacity ?? 1));
  const rotation = ((values.rotation ?? 0) * Math.PI) / 180;
  const centerX = base.x + base.width / 2 + (values.x ?? 0);
  const centerY = base.y + base.height / 2 + (values.y ?? 0);
  context.save();
  context.globalAlpha = opacity;
  context.translate(centerX, centerY);
  context.rotate(rotation);
  context.scale(scaleX || 1, scaleY || 1);
  context.drawImage(image, -base.width / 2, -base.height / 2, base.width, base.height);
  context.restore();
}

/**
 * Renders the whole board locally to an MP4. Every shot must carry a still and
 * may carry declarative animation; no provider, model or network is used.
 */
export async function renderLlmAnimationMovie({
  board,
  output = null,
  fps = 30,
  drawFrame = drawAnimatedStillFrame,
  resolveAnimation = null,
  isPaused = null,
  signal,
  onProgress,
  retries = 2,
  encodedCache = null,
} = {}) {
  if (board?.mode !== BOARD_MODE.LLM_ANIMATION) {
    throw llmError(LLM_ANIMATION_ERROR.MODE_REQUIRED, String(board?.mode ?? "none"));
  }
  const sourceShots = board.shots ?? [];
  if (!sourceShots.length) throw llmError(LLM_ANIMATION_ERROR.EMPTY);
  const shots = sourceShots.map((raw, index) => {
    const shot = normalizeShot(raw);
    if (!shot.thumbnail) {
      throw llmError(LLM_ANIMATION_ERROR.STILL_REQUIRED, shot.id ?? String(index));
    }
    // The editable Motion timeline is the source of truth; a plan animation
    // already attached to the shot is accepted when the timeline is not read.
    const declared = raw.animation ?? resolveAnimation?.(raw) ?? null;
    const animation = declared
      ? normalizeDeclarativeAnimation(declared, { duration: shot.duration })
      : null;
    if (animation && animationDuration(animation) > shot.duration) {
      throw llmError(LLM_ANIMATION_ERROR.STILL_REQUIRED, `animation exceeds shot ${shot.id}`);
    }
    return { ...shot, animation };
  });
  const preset = {
    aspect: output?.aspect ?? board.output?.aspect ?? DEFAULT_VIDEO_OUTPUT.aspect,
    quality: output?.quality ?? board.output?.quality ?? DEFAULT_VIDEO_OUTPUT.quality,
  };
  const { width, height } = videoOutputDimensions(preset.aspect, preset.quality);
  const assembled = await assembleStoryboardMp4({
    shots,
    width,
    height,
    fps,
    isPaused,
    drawFrame,
    retries,
    encodedCache,
    onProgress,
    signal,
  });
  const srt = buildStoryboardSrt(shots, { fps: assembled.fps ?? fps });
  return {
    mode: BOARD_MODE.LLM_ANIMATION,
    provider: null,
    model: null,
    mediaSubmissions: 0,
    blob: assembled.blob,
    filename: `storyboard-${board.id ?? "local"}.mp4`,
    srt,
    srtFilename: `storyboard-${board.id ?? "local"}.srt`,
    duration: assembled.duration,
    frames: assembled.frames,
    width: assembled.width,
    height: assembled.height,
    fps: assembled.fps,
    videoCodec: assembled.videoCodec,
    partial: Boolean(assembled.failedShot),
    completedShots: assembled.completedShots,
    failedShot: assembled.failedShot,
    failedError: assembled.failedError,
  };
}
