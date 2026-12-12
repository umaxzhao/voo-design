/**
 * One guarded boundary for every paid video submit.
 *
 * The UI, the agent tool, shortcuts, batch runs and retries all end in
 * `submitRegisteredProviderJob`. Before that call reaches a provider adapter it
 * must present an approval record that is:
 *  - created only after the user approved the current immutable shot version,
 *  - bound to the exact provider, model, path, request content and references,
 *  - single use, so a double click, replay or automatic retry cannot resubmit,
 *  - short lived, so a stale approval cannot authorize a later job.
 *
 * Approval *history* is persisted by the Storyboard state owner. This module
 * holds only the live spending authority (one in-memory ticket per approval).
 */

export const VIDEO_GENERATION_MODE = Object.freeze({
  VIDEO_MODEL: "video_model",
  LLM_ANIMATION: "llm_animation",
});

export const VIDEO_SUBMIT_ERROR = Object.freeze({
  APPROVAL_REQUIRED: "videoApprovalRequired",
  APPROVAL_UNTRUSTED: "videoApprovalUntrusted",
  APPROVAL_EXPIRED: "videoApprovalExpired",
  APPROVAL_REPLAYED: "videoApprovalReplayed",
  APPROVAL_MISMATCH: "videoApprovalMismatch",
  REFERENCE_UNSUPPORTED: "videoReferenceUnsupported",
  PATH_UNKNOWN: "videoPathUnknown",
  LLM_ANIMATION_NOT_VIDEO: "llmAnimationMustNotSubmitVideo",
  QUOTE_REQUIRED: "videoQuoteRequired",
});

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const APPROVAL_ORIGIN = "storyboard-user-confirmation";

/** Live, single-use approvals by id. Consuming one deletes it. */
const liveApprovals = new Map();
const consumedApprovals = new Set();
/** Submit receipts for reconciliation: approvalId -> { taskId, status, at }. */
const submitLedger = new Map();

/**
 * Reference support per upstream. Unknown providers support none: a request
 * that carries references fails closed instead of silently sending text only.
 */
export const VIDEO_REFERENCE_SUPPORT = Object.freeze({
  ark: Object.freeze({ first_frame: true, last_frame: false, multi: false }),
  google: Object.freeze({ first_frame: false, last_frame: false, multi: false }),
  "302ai": Object.freeze({ first_frame: true, last_frame: false, multi: false }),
  dashscope: Object.freeze({ first_frame: true, last_frame: false, multi: false }),
  local: Object.freeze({ first_frame: false, last_frame: false, multi: false }),
});

function guardError(code, detail) {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  return error;
}

/** Stable JSON with sorted keys, so equal content always fingerprints equally. */
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

/** 64-bit FNV-1a as hex: deterministic in every runtime, sync and cheap. */
function fnv1a(text) {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

/** References carried by a request, normalized to roles the providers know. */
export function normalizeVideoReferences(request = {}) {
  const references = [];
  const push = (role, value) => {
    if (value === undefined || value === null || value === "") return;
    if (typeof value !== "string") throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, `reference ${role} is not a string`);
    references.push({ role, value });
  };
  push("first_frame", request.image ?? request.first_frame ?? request.image_url);
  push("last_frame", request.last_frame);
  if (Array.isArray(request.reference_images)) {
    request.reference_images.forEach((value) => push("multi", value));
  }
  return references;
}

function referenceHashes(references) {
  return references.map(({ role, value }) => ({ role, hash: fnv1a(value) }));
}

/** The content an approval is bound to. References enter by hash, not bytes. */
export function videoRequestFingerprint({ providerId, modelId, request = {} }) {
  const references = referenceHashes(normalizeVideoReferences(request));
  const parameters = { ...request };
  for (const key of ["image", "first_frame", "image_url", "last_frame", "reference_images"]) {
    delete parameters[key];
  }
  return fnv1a(canonical({ providerId, modelId, parameters, references }));
}

function assertGenerationPath(generationMode) {
  if (generationMode === VIDEO_GENERATION_MODE.LLM_ANIMATION) {
    throw guardError(VIDEO_SUBMIT_ERROR.LLM_ANIMATION_NOT_VIDEO);
  }
  if (generationMode !== VIDEO_GENERATION_MODE.VIDEO_MODEL) {
    throw guardError(VIDEO_SUBMIT_ERROR.PATH_UNKNOWN, String(generationMode));
  }
}

function assertQuote(quote) {
  if (!quote || typeof quote !== "object" || !quote.scope) {
    throw guardError(VIDEO_SUBMIT_ERROR.QUOTE_REQUIRED);
  }
  const priced = Number.isFinite(Number(quote.estimatedCredits));
  if (!priced && !quote.unknownReason) {
    throw guardError(VIDEO_SUBMIT_ERROR.QUOTE_REQUIRED, "quote has no estimate or unknown reason");
  }
}

function assertReferencesSupported(providerId, references) {
  const support = VIDEO_REFERENCE_SUPPORT[providerId] ?? {};
  for (const { role } of references) {
    if (!support[role]) {
      throw guardError(
        VIDEO_SUBMIT_ERROR.REFERENCE_UNSUPPORTED,
        `${providerId} does not support ${role}`,
      );
    }
  }
}

/**
 * Creates the live, single-use approval after the user confirmed the shot.
 * Callers must pass the immutable shot version and the exact request that will
 * be submitted; the returned record is frozen.
 */
export function createVideoApproval({
  providerId,
  modelId,
  request = {},
  generationMode,
  shotId = null,
  shotVersion = null,
  assetHash = null,
  quote,
  approvedAt = Date.now(),
  ttlMs = DEFAULT_TTL_MS,
} = {}) {
  if (!providerId || !modelId) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "provider and model are required");
  }
  assertGenerationPath(generationMode);
  assertQuote(quote);
  const references = normalizeVideoReferences(request);
  assertReferencesSupported(providerId, references);
  const approvalId = `vsa-${fnv1a(canonical({
    providerId, modelId, generationMode, shotId, shotVersion, assetHash,
    fingerprint: videoRequestFingerprint({ providerId, modelId, request }),
    approvedAt, nonce: Math.random(),
  }))}`;
  const record = Object.freeze({
    approvalId,
    origin: APPROVAL_ORIGIN,
    providerId,
    modelId,
    generationMode,
    shotId,
    shotVersion,
    assetHash,
    duration: Number.isFinite(Number(request.duration)) ? Number(request.duration) : null,
    parameters: Object.freeze(canonical(request)),
    references: Object.freeze(referenceHashes(references)),
    quote: Object.freeze({
      scope: String(quote.scope),
      estimatedCredits: Number.isFinite(Number(quote.estimatedCredits)) ? Number(quote.estimatedCredits) : null,
      unknownReason: quote.unknownReason ? String(quote.unknownReason) : null,
    }),
    approvedAt,
    expiresAt: approvedAt + (Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS),
  });
  liveApprovals.set(approvalId, record);
  return record;
}

function assertApprovalRecord(approval) {
  if (!approval || typeof approval !== "object" || !approval.approvalId) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED);
  }
  if (approval.origin !== APPROVAL_ORIGIN || !Object.isFrozen(approval)) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_UNTRUSTED);
  }
  if (consumedApprovals.has(approval.approvalId)) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_REPLAYED, approval.approvalId);
  }
  const live = liveApprovals.get(approval.approvalId);
  if (!live || live !== approval) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED, "approval is not live");
  }
  return live;
}

/**
 * Validates one submit and consumes its approval synchronously. A second call
 * with the same approval (double click, replay, retry) is rejected.
 */
export function assertVideoSubmitApproved({
  providerId,
  modelId,
  request = {},
  approval,
  authorizationId,
  storyboard,
  now = Date.now(),
} = {}) {
  if (authorizationId) {
    return consumeAuthorization({ authorizationId, providerId, modelId, request, storyboard, now });
  }
  const record = assertApprovalRecord(approval);
  if (now > record.expiresAt) {
    liveApprovals.delete(record.approvalId);
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_EXPIRED, record.approvalId);
  }
  assertGenerationPath(record.generationMode);
  if (record.providerId !== providerId || record.modelId !== modelId) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "provider or model changed");
  }
  const references = normalizeVideoReferences(request);
  assertReferencesSupported(providerId, references);
  const expected = videoRequestFingerprint({ providerId, modelId, request });
  const actual = videoRequestFingerprint({
    providerId: record.providerId,
    modelId: record.modelId,
    request: JSON.parse(record.parameters),
  });
  if (expected !== actual) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "request content changed");
  }
  liveApprovals.delete(record.approvalId);
  consumedApprovals.add(record.approvalId);
  submitLedger.set(record.approvalId, {
    approvalId: record.approvalId,
    fingerprint: expected,
    shotId: record.shotId,
    shotVersion: record.shotVersion,
    assetHash: record.assetHash,
    providerId,
    modelId,
    quotedCredits: record.quote.estimatedCredits,
    actualCredits: null,
    taskId: null,
    status: "submitting",
    submittedAt: now,
  });
  return record;
}

/** Records the provider task id for an already consumed approval. */
export function recordVideoSubmitTask(approvalId, taskId, status = "submitted") {
  const entry = submitLedger.get(approvalId);
  if (!entry) return null;
  const next = { ...entry, taskId: taskId ?? entry.taskId, status };
  submitLedger.set(approvalId, next);
  return next;
}

/** Records the provider-reported actual cost when it is known. */
export function recordVideoSubmitActual(approvalId, actualCredits) {
  const entry = submitLedger.get(approvalId);
  if (!entry) return null;
  const next = {
    ...entry,
    actualCredits: Number.isFinite(Number(actualCredits)) ? Number(actualCredits) : null,
    estimateVsActualUnknown: !Number.isFinite(Number(actualCredits)),
  };
  submitLedger.set(approvalId, next);
  return next;
}

/** Read-only receipt used to reconcile an uncertain delivery after a reload. */
export function readVideoSubmitReceipt(approvalId) {
  const entry = submitLedger.get(approvalId);
  return entry ? Object.freeze({ ...entry }) : null;
}

/**
 * Live authorizations created by `authorize`, keyed by authorization id.
 * Storyboard receipts carry the id; a persisted approval alone never does.
 */
const liveAuthorizations = new Map();

function deny(code, reason) {
  return { allowed: false, code, reason };
}

/**
 * Storyboard submit contract: one authorization per immutable shot version.
 * Returns `{ allowed: true, authorizationId }` only when the approval matches
 * the current shot version and the explicit path is a video-model path.
 */
export function authorize({
  boardId,
  shotId,
  versionHash,
  mode,
  kind = "video",
  amount = null,
  currency = null,
  approval,
  providerId = null,
  modelId = null,
  request = null,
  now = Date.now(),
  ttlMs = DEFAULT_TTL_MS,
} = {}) {
  if (!boardId || !shotId || !versionHash) {
    return deny(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "board, shot and version are required");
  }
  if (mode === VIDEO_GENERATION_MODE.LLM_ANIMATION) {
    return deny(VIDEO_SUBMIT_ERROR.LLM_ANIMATION_NOT_VIDEO, "LLM animation never submits a video job");
  }
  if (mode !== VIDEO_GENERATION_MODE.VIDEO_MODEL) {
    return deny(VIDEO_SUBMIT_ERROR.PATH_UNKNOWN, String(mode));
  }
  if (kind !== "video") {
    return deny(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, `kind ${kind} is not a video submit`);
  }
  if (!approval || approval.shotId !== shotId || approval.versionHash !== versionHash) {
    return deny(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "approval is not for the current shot version");
  }
  if (approval.mode !== undefined && approval.mode !== mode) {
    return deny(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "approval mode changed");
  }
  const quote = approval.quote;
  if (!quote || typeof quote !== "object") {
    return deny(VIDEO_SUBMIT_ERROR.QUOTE_REQUIRED, "approval has no quote");
  }
  const priced = amount !== null && amount !== undefined && Number.isFinite(Number(amount));
  if (!priced && !quote.video?.reason && !quote.total?.reason) {
    return deny(VIDEO_SUBMIT_ERROR.QUOTE_REQUIRED, "amount is unknown without a reason");
  }
  if (priced && currency && quote.currency && quote.currency !== currency) {
    return deny(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "quote currency changed");
  }
  let fingerprint = null;
  if (providerId && modelId && request) {
    try {
      fingerprint = videoRequestFingerprint({ providerId, modelId, request });
    } catch (error) {
      return deny(error?.code ?? VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, error?.message ?? "bad request");
    }
  }
  const authorizationId = `vsz-${fnv1a(canonical({
    boardId, shotId, versionHash, mode, kind, amount, currency,
    approvalAt: approval.approvedAt ?? null, fingerprint, now, nonce: Math.random(),
  }))}`;
  liveAuthorizations.set(authorizationId, Object.freeze({
    authorizationId,
    boardId,
    shotId,
    versionHash,
    mode,
    kind,
    amount: priced ? Number(amount) : null,
    currency: currency ?? quote.currency ?? null,
    providerId,
    modelId,
    fingerprint,
    approval: Object.freeze({ ...approval }),
    authorizedAt: now,
    expiresAt: now + (Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS),
  }));
  return { allowed: true, authorizationId };
}

function consumeAuthorization({ authorizationId, providerId, modelId, request, storyboard, now }) {
  const record = liveAuthorizations.get(authorizationId);
  if (!record) throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED, "unknown authorization");
  if (now > record.expiresAt) {
    liveAuthorizations.delete(authorizationId);
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_EXPIRED, authorizationId);
  }
  if (record.mode === VIDEO_GENERATION_MODE.LLM_ANIMATION) {
    throw guardError(VIDEO_SUBMIT_ERROR.LLM_ANIMATION_NOT_VIDEO);
  }
  if (record.mode !== VIDEO_GENERATION_MODE.VIDEO_MODEL) {
    throw guardError(VIDEO_SUBMIT_ERROR.PATH_UNKNOWN, String(record.mode));
  }
  if (storyboard && (storyboard.shotId !== record.shotId || storyboard.versionHash !== record.versionHash)) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "submitted shot is not the authorized version");
  }
  if (record.providerId && (record.providerId !== providerId || record.modelId !== modelId)) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "provider or model changed");
  }
  if (record.fingerprint) {
    let actual;
    try {
      actual = videoRequestFingerprint({ providerId, modelId, request });
    } catch (error) {
      throw guardError(error?.code ?? VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, error?.message);
    }
    if (actual !== record.fingerprint) {
      throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "request content changed");
    }
  }
  liveAuthorizations.delete(authorizationId);
  submitLedger.set(authorizationId, {
    approvalId: authorizationId,
    authorizationId,
    shotId: record.shotId,
    versionHash: record.versionHash,
    providerId,
    modelId,
    quotedCredits: record.amount,
    actualCredits: null,
    taskId: null,
    status: "submitting",
    submittedAt: now,
    // The board layer consumed the ticket for this exact request. The
    // provider boundary may claim the same authorization exactly once, with
    // this fingerprint, instead of consuming it a second time.
    requestFingerprint: record.fingerprint,
    handoffAllowed: Boolean(storyboard),
    providerDispatched: false,
  });
  return record;
}

/**
 * Provider-side hand-off for a ticket the Storyboard submit boundary already
 * consumed. This is not a second authorization: it only confirms that the
 * one consumed authorization is being used for the exact same shot version,
 * provider, model and request, and it can be claimed once. A persisted or
 * serialized receipt has no ledger entry after a reload, so it cannot claim
 * anything; a replay of the same id is rejected after the first claim.
 */
export function takeProviderHandoff({
  authorizationId,
  providerId,
  modelId,
  request = {},
  storyboard,
  now = Date.now(),
} = {}) {
  const entry = authorizationId ? submitLedger.get(authorizationId) : null;
  if (!entry || !entry.handoffAllowed || entry.providerDispatched) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_REQUIRED, "authorization was not consumed by the submit boundary");
  }
  if (entry.status !== "submitting" && entry.status !== "dispatched") {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_REPLAYED, authorizationId);
  }
  if (storyboard && (storyboard.shotId !== entry.shotId || storyboard.versionHash !== entry.versionHash)) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "submitted shot is not the authorized version");
  }
  if (entry.providerId && (entry.providerId !== providerId || entry.modelId !== modelId)) {
    throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "provider or model changed");
  }
  if (entry.requestFingerprint) {
    const actual = videoRequestFingerprint({ providerId, modelId, request });
    if (actual !== entry.requestFingerprint) {
      throw guardError(VIDEO_SUBMIT_ERROR.APPROVAL_MISMATCH, "request content changed");
    }
  }
  const next = { ...entry, providerDispatched: true, status: "dispatched", dispatchedAt: now };
  submitLedger.set(authorizationId, next);
  return Object.freeze({ ...next, handedOff: true });
}

/**
 * The single entry point for a provider-boundary video submit.
 *
 * When the Storyboard submit boundary already consumed the authorization for
 * this exact request, this claims the provider hand-off instead of consuming a
 * second time. Otherwise it consumes the live authorization itself (UI, agent,
 * batch or retry paths). A replayed, serialized or wrong-request id is
 * rejected either way, so exactly one provider request can follow.
 */
export function claimVideoSubmit({
  providerId,
  modelId,
  request = {},
  approval,
  authorizationId,
  storyboard,
  now = Date.now(),
} = {}) {
  const id =
    authorizationId ??
    (typeof approval === "string" ? approval : approval?.authorizationId ?? null);
  const ledger = id ? submitLedger.get(id) : null;
  if (ledger?.handoffAllowed) {
    return takeProviderHandoff({ authorizationId: id, providerId, modelId, request, storyboard, now });
  }
  return assertVideoSubmitApproved({
    providerId,
    modelId,
    request,
    approval,
    authorizationId: id ?? undefined,
    storyboard,
    now,
  });
}

