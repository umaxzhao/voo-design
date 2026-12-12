/**
 * The Storyboard submit boundary.
 *
 * API (for the UI, the agent tools and the e2e owner):
 *
 * - `confirmShot({ board, shotId, providerId?, modelId?, request?, now? })`
 *   The single trusted human-confirmation step. For `video_model` it calls
 *   `video_submit_guard.authorize(...)` with the shot's immutable version, the
 *   exact request, the quote amount/currency and the durable approval, and
 *   returns a frozen single-use ticket `{ authorizationId, shotId, versionHash,
 *   mode, approval }`. A denial throws an error carrying the guard code.
 *   For `llm_animation` it returns `{ localOnly: true, authorizationId: null }`
 *   and refuses any provider/model: LLM animation never dispatches a video
 *   model.
 * - `submitStoryboardShot({ board, shotId, ticket, providerId?, modelId?,
 *   request?, dispatch, now? })` consumes the ticket exactly once (via
 *   `assertVideoSubmitApproved({ authorizationId })`), writes a receipt and
 *   then calls `dispatch`. A replay, a serialized approval, an undone/redone
 *   board or a reloaded project cannot authorize a second submit.
 * - `submissionGate(board, shotId)` read-only UI/bridge view.
 *
 * Every paid video dispatch, including a local provider, must present a ticket
 * from `confirmShot`; nothing else is accepted.
 */
import {
  VIDEO_GENERATION_MODE,
  assertVideoSubmitApproved,
  authorize,
  recordVideoSubmitTask,
} from "../../shared/providers/video_submit_guard.js";
import {
  BOARD_MODE,
  PRICE_KIND,
  SHOT_STATE,
  boardReducer,
  canSubmitShot,
  estimateBoardCost,
  isApprovalValid,
  stillHashOf,
} from "./storyboard_state.js";

export const STORYBOARD_SUBMIT_ERROR = Object.freeze({
  MODE_REQUIRED: "storyboardModeRequired",
  APPROVAL_REQUIRED: "storyboardApprovalRequired",
  APPROVAL_OUTDATED: "storyboardApprovalOutdated",
  SHOT_MISSING: "storyboardShotMissing",
  GENERATION_IN_FLIGHT: "storyboardGenerationInFlight",
  PROVIDER_REQUIRED: "storyboardProviderRequired",
  LLM_MUST_NOT_SUBMIT_VIDEO: "storyboardLlmMustNotSubmitVideo",
  DISPATCH_FAILED: "storyboardDispatchFailed",
  CONFIRMATION_REQUIRED: "storyboardConfirmationRequired",
});

function submitError(code, detail) {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  return error;
}

function assertSubmittable(board, shotId) {
  const check = canSubmitShot(board, shotId);
  if (check.ok) return check;
  const code =
    check.reason === "modeRequired"
      ? STORYBOARD_SUBMIT_ERROR.MODE_REQUIRED
      : check.reason === "approvalOutdated"
        ? STORYBOARD_SUBMIT_ERROR.APPROVAL_OUTDATED
        : check.reason === "approvalRequired"
          ? STORYBOARD_SUBMIT_ERROR.APPROVAL_REQUIRED
          : check.reason === "alreadyGenerating" || check.reason === "generationInFlight"
            ? STORYBOARD_SUBMIT_ERROR.GENERATION_IN_FLIGHT
            : STORYBOARD_SUBMIT_ERROR.SHOT_MISSING;
  throw submitError(code, check.reason);
}

/** The video request content a ticket is bound to. */
export function videoRequestForShot(shot, board = {}) {
  return {
    prompt: [shot?.motionPrompt, shot?.action].filter(Boolean).join("\n"),
    duration: Number(shot?.duration) || undefined,
    image: shot?.thumbnail ?? undefined,
    aspect: board?.output?.aspect,
    quality: board?.output?.quality,
  };
}

function boardIdOf(board) {
  return board?.id ?? "storyboard";
}

/**
 * Trusted human confirmation. Returns a single-use ticket for one shot.
 * Nothing else in the app may manufacture one.
 */
export function confirmShot({
  board,
  shotId,
  providerId = null,
  modelId = null,
  request = null,
  quote = null,
  now = Date.now(),
} = {}) {
  const check = assertSubmittable(board, shotId);
  const shot = check.shot;
  const approval = board.approvals?.[shot.id];
  if (!approval || !isApprovalValid(board, shot)) {
    throw submitError(STORYBOARD_SUBMIT_ERROR.APPROVAL_OUTDATED);
  }

  if (board.mode === BOARD_MODE.LLM_ANIMATION) {
    if (providerId || modelId) {
      throw submitError(STORYBOARD_SUBMIT_ERROR.LLM_MUST_NOT_SUBMIT_VIDEO, "llm_animation has no provider");
    }
    return Object.freeze({
      authorizationId: null,
      localOnly: true,
      shotId: shot.id,
      versionHash: shot.versionHash,
      mode: board.mode,
      approval,
      confirmedAt: now,
    });
  }

  if (quote && quote.available !== true) {
    throw submitError(quote.reason ?? "quoteUnavailable");
  }
  const amount = quote
    ? quote.amount
    : (approval.quote?.breakdown?.video?.amount ?? approval.quote?.estimatedCredits ?? null);
  const currency = quote?.currency ?? approval.quote?.currency ?? board.pricing?.currency ?? null;
  const result = authorize({
    boardId: boardIdOf(board),
    shotId: shot.id,
    versionHash: shot.versionHash,
    mode: board.mode,
    kind: PRICE_KIND.VIDEO,
    amount,
    currency,
    approval,
    providerId,
    modelId,
    request,
    now,
  });
  if (!result?.allowed) {
    throw submitError(result?.code ?? STORYBOARD_SUBMIT_ERROR.CONFIRMATION_REQUIRED, result?.reason);
  }
  return Object.freeze({
    authorizationId: result.authorizationId,
    localOnly: false,
    shotId: shot.id,
    versionHash: shot.versionHash,
    mode: board.mode,
    approval,
    confirmedAt: now,
  });
}

function receiptId(now) {
  return `storyboard-receipt-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Submits one confirmed shot. The ticket is consumed synchronously before
 * `dispatch` runs, so a double click, replay or automatic retry cannot submit
 * twice. A failed dispatch settles the receipt as failed and is never retried
 * automatically.
 */
export async function submitStoryboardShot({
  board,
  shotId,
  ticket,
  providerId = null,
  modelId = null,
  request = null,
  dispatch,
  now = Date.now(),
} = {}) {
  const check = assertSubmittable(board, shotId);
  const shot = check.shot;
  if (typeof dispatch !== "function") {
    throw submitError(STORYBOARD_SUBMIT_ERROR.DISPATCH_FAILED, "dispatch is required");
  }
  if (!ticket || ticket.shotId !== shot.id || ticket.versionHash !== shot.versionHash) {
    throw submitError(STORYBOARD_SUBMIT_ERROR.APPROVAL_OUTDATED);
  }
  if (!isApprovalValid(board, shot)) {
    throw submitError(STORYBOARD_SUBMIT_ERROR.APPROVAL_OUTDATED);
  }

  let guardRecord = null;
  if (board.mode === BOARD_MODE.LLM_ANIMATION) {
    if (!ticket.localOnly || ticket.authorizationId) {
      throw submitError(STORYBOARD_SUBMIT_ERROR.LLM_MUST_NOT_SUBMIT_VIDEO);
    }
    if (providerId || modelId) {
      throw submitError(STORYBOARD_SUBMIT_ERROR.LLM_MUST_NOT_SUBMIT_VIDEO, "llm_animation has no provider");
    }
  } else {
    if (ticket.localOnly || !ticket.authorizationId) {
      throw submitError(STORYBOARD_SUBMIT_ERROR.CONFIRMATION_REQUIRED);
    }
    // Consumes the authorization: a second call with the same ticket is
    // rejected as an unknown authorization, never re-submitted.
    guardRecord = assertVideoSubmitApproved({
      authorizationId: ticket.authorizationId,
      providerId,
      modelId,
      request,
      storyboard: { shotId: shot.id, versionHash: shot.versionHash },
      now,
    });
  }

  const kind = board.mode === BOARD_MODE.LLM_ANIMATION ? PRICE_KIND.LLM : PRICE_KIND.VIDEO;
  const estimate = estimateBoardCost(board);
  const part = estimate[kind];
  const receipt = {
    id: receiptId(now),
    approvalId: ticket.approval?.approvalId ?? ticket.authorizationId ?? null,
    shotId: shot.id,
    versionHash: shot.versionHash,
    mode: board.mode,
    kind,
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
    authorizationId: ticket.authorizationId ?? null,
  };
  const next = boardReducer(board, { type: "submit", shotId: shot.id, receipt }, now);
  try {
    const result = await dispatch({ board: next, shot, receipt, mode: board.mode });
    if (guardRecord?.authorizationId) {
      recordVideoSubmitTask(guardRecord.authorizationId, result?.taskId ?? null);
    }
    return { board: next, receipt, taskId: result?.taskId ?? null, result };
  } catch (error) {
    const failed = boardReducer(next, { type: "generation_failed", receiptId: receipt.id }, now);
    error.code ??= STORYBOARD_SUBMIT_ERROR.DISPATCH_FAILED;
    error.board = failed;
    error.receipt = receipt;
    throw error;
  }
}

/** Whether a shot can be submitted right now, for the UI and the bridge. */
export function submissionGate(board, shotId) {
  const check = canSubmitShot(board, shotId);
  return {
    ok: check.ok,
    reason: check.reason,
    shotId,
    mode: board?.mode ?? null,
    state: (board?.shots ?? []).find((shot) => shot.id === shotId)?.state ?? SHOT_STATE.DRAFT,
    estimate: check.estimate ?? estimateBoardCost(board),
    stillHash: stillHashOf((board?.shots ?? []).find((shot) => shot.id === shotId) ?? null),
  };
}
