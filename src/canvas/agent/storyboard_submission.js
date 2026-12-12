/**
 * Preflight for one Storyboard shot submission.
 *
 * This module never submits a job and never creates spending authority. It
 * resolves the actually selected provider/model and builds the immutable
 * request and price quote that the review UI shows and that the later submit
 * must repeat byte for byte. A quote is only usable when its total is known:
 * a per-token rate is not a total, and an unknown or expired price stays
 * explicitly unavailable instead of silently authorizing a charge.
 */
import { loadCachedCloudCatalog } from "../../shared/cloud_models_catalog.js";
import { BOARD_MODE } from "../storyboard/storyboard_state.js";
import { videoRequestForShot } from "../storyboard/storyboard_submit.js";
import { resolveVideoRoute } from "./video_generation.js";

export const SUBMISSION_PREFLIGHT_ERROR = Object.freeze({
  SHOT_MISSING: "storyboardShotMissing",
  MODE_REQUIRED: "storyboardModeRequired",
  NO_MODEL: "generateVideoNoModel",
});

/** A cached price older than this is not evidence of the current charge. */
export const PRICE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function preflightError(code, detail) {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  return error;
}

const unavailable = (currency, reason) => ({
  available: false,
  amount: null,
  currency,
  reason,
});

function numericCredits(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

/**
 * Total video price for one shot from the provider catalogue.
 *
 * A per-second price is multiplied by the approved shot duration; a token or
 * per-image rate cannot be turned into a total here and is reported as
 * unavailable with an explicit reason.
 */
export function quoteVideoSubmission({
  model,
  durationSeconds,
  catalog,
  currency = "credits",
  now = Date.now(),
  maxAgeMs = PRICE_MAX_AGE_MS,
} = {}) {
  if (!catalog || !Array.isArray(catalog.items)) return unavailable(currency, "catalogUnavailable");
  const cachedAt = Number.isFinite(Number(catalog.cachedAt)) ? Number(catalog.cachedAt) : null;
  // Without a timestamp the price age is unknown, so it is not evidence.
  if (cachedAt === null) return unavailable(currency, "priceAgeUnknown");
  if (now - cachedAt > maxAgeMs) return unavailable(currency, "priceExpired");
  const item = catalog.items.find((entry) => entry?.id === model);
  if (!item) return unavailable(currency, "modelNotPriced");

  const unit = String(item.priceUnit ?? "").toLowerCase();
  const credits = numericCredits(item.priceCredits);
  if (credits === 0 || unit === "free") {
    return { available: true, amount: 0, currency, reason: null };
  }
  if (credits === null) return unavailable(currency, "perTokenRateIsNotTotal");
  if (unit === "second" || unit === "sec") {
    const duration = Number(durationSeconds);
    if (!Number.isFinite(duration) || duration <= 0) return unavailable(currency, "durationUnknown");
    return {
      available: true,
      amount: Math.round(credits * duration * 10000) / 10000,
      currency,
      reason: null,
    };
  }
  // A token, image-batch or million-token rate is a rate, never the total.
  return unavailable(currency, "perTokenRateIsNotTotal");
}

/**
 * Resolves the exact request and quote for one shot. The request is built from
 * the board's shot content, never from caller arguments, so the review and the
 * later submit bind the same immutable shot version.
 */
export async function prepareStoryboardSubmission({
  board,
  shotId,
  resolveRoute = resolveVideoRoute,
  readCatalog = loadCachedCloudCatalog,
  now = Date.now(),
} = {}) {
  const shot = (board?.shots ?? []).find((item) => item.id === shotId);
  if (!shot) throw preflightError(SUBMISSION_PREFLIGHT_ERROR.SHOT_MISSING, String(shotId));
  if (!board?.modeChosen || !board?.mode) {
    throw preflightError(SUBMISSION_PREFLIGHT_ERROR.MODE_REQUIRED);
  }
  const currency = board?.pricing?.currency ?? "credits";
  if (board.mode === BOARD_MODE.LLM_ANIMATION) {
    // LLM animation is a local render: no provider, no model, no video job.
    return {
      mode: board.mode,
      providerId: null,
      modelId: null,
      request: null,
      quote: unavailable(currency, "llmAnimationLocalCost"),
    };
  }
  const route = await resolveRoute();
  if (!route?.providerId || !route?.modelId) {
    throw preflightError(
      SUBMISSION_PREFLIGHT_ERROR.NO_MODEL,
      route?.providerId ? `noModelConfiguredFor:${route.providerId}` : undefined,
    );
  }
  const request = { model: route.modelId, ...videoRequestForShot(shot, board) };
  return {
    mode: board.mode,
    providerId: route.providerId,
    modelId: route.modelId,
    request,
    quote: quoteVideoSubmission({
      model: route.modelId,
      durationSeconds: shot.duration,
      catalog: readCatalog(),
      currency,
      now,
    }),
  };
}
