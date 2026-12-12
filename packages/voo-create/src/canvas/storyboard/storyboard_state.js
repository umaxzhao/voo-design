/**
 * Storyboard board state: the seven shot states, version-bound human
 * approvals, per-kind pricing and the receipt/recovery records that make a
 * generation safe to resume after a reload.
 *
 * Pure data and reducers: no React, no store, no provider. The live spending
 * authority stays in the submit guard; this module only keeps the durable
 * history and the document state. A serialized approval is evidence that a
 * human approved a specific immutable shot version, never permission to spend:
 * every dispatch still has to present a live, single-use guard ticket.
 */
import {
  isRenderableShot,
  normalizeShot,
  shotPlayableDuration,
  totalDuration,
} from "./storyboard_model.js";
import { DEFAULT_VIDEO_OUTPUT } from "./video_output_presets.js";

export const STORYBOARD_BOARD_SCHEMA = "voo.storyboard.board";
export const STORYBOARD_BOARD_VERSION = 2;

/** The only shot states the Storyboard UI and bridge expose. */
export const SHOT_STATE = Object.freeze({
  DRAFT: "draft",
  READY: "ready",
  APPROVED: "approved",
  GENERATING: "generating",
  COMPLETED: "completed",
  OUTDATED: "outdated",
  FAILED: "failed",
});

export const SHOT_STATES = Object.freeze(Object.values(SHOT_STATE));

export const BOARD_MODE = Object.freeze({
  VIDEO_MODEL: "video_model",
  LLM_ANIMATION: "llm_animation",
});

export const BOARD_MODES = Object.freeze(Object.values(BOARD_MODE));

export const PRICE_KIND = Object.freeze({
  IMAGE: "image",
  VIDEO: "video",
  LLM: "llm",
});

const HISTORY_LIMIT = 50;
const RECEIPT_LIMIT = 200;
const APPROVAL_HISTORY_LIMIT = 200;

/** Stable JSON with sorted keys, so equal content always fingerprints equally. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/** 64-bit FNV-1a as hex: deterministic in every runtime, sync and cheap. */
export function stableHash(value) {
  const text = typeof value === "string" ? value : canonicalJson(value);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const clampArray = (value, limit) => (Array.isArray(value) ? value.slice(-limit) : []);
const finiteOrNull = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);

function validMode(value) {
  return BOARD_MODES.includes(value) ? value : null;
}

/** One price entry. Missing or unknown prices are explicit, never zero. */
export function normalizePriceEntry(entry, { unit = "per shot" } = {}) {
  if (!isObject(entry)) {
    return { available: false, amount: null, unit, reason: "unavailable" };
  }
  const amount = finiteOrNull(entry.amount);
  // A legacy price may only carry an amount; an explicit available:false wins.
  const available = entry.available !== false && amount !== null && amount >= 0;
  return {
    available,
    amount: available ? amount : null,
    unit: typeof entry.unit === "string" && entry.unit ? entry.unit : unit,
    reason: available
      ? null
      : typeof entry.reason === "string" && entry.reason
        ? entry.reason
        : "unavailable",
  };
}

/** Pricing table: image, video and LLM stay separate so an unknown LLM cost
 * can never be mistaken for a free video. */
export function normalizePricing(raw = {}) {
  const source = isObject(raw) ? raw : {};
  return {
    currency: typeof source.currency === "string" && source.currency ? source.currency : "USD",
    image: normalizePriceEntry(source.image, { unit: "per still" }),
    video: normalizePriceEntry(source.video, { unit: "per second" }),
    llm: normalizePriceEntry(source.llm, { unit: "per shot" }),
    quotedAt: Number.isFinite(source.quotedAt) ? source.quotedAt : null,
  };
}

export const EMPTY_PRICING = Object.freeze(normalizePricing());

/** Content hash of the still that will be approved and sent as first frame. */
export function stillHashOf(shot) {
  return stableHash({
    thumbnail: shot?.thumbnail ?? null,
    keyframeId: shot?.keyframeId ?? null,
    keyframeSignature: shot?.keyframeSignature ?? null,
    assetHash: shot?.videoAsset?.assetHash ?? shot?.assetHash ?? null,
  });
}

/** References by content hash, sorted, so order alone never changes a version. */
export function referenceHashesOf(shot) {
  const raw = shot?.references ?? shot?.referenceImages ?? [];
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((reference) =>
      typeof reference === "string"
        ? { role: "reference", hash: stableHash(reference) }
        : {
            role: typeof reference?.role === "string" ? reference.role : "reference",
            hash: stableHash(reference?.hash ?? reference?.value ?? reference),
          },
    )
    .sort((a, b) => a.role.localeCompare(b.role) || a.hash.localeCompare(b.hash));
}

/** Everything that changes the generated pixels for one shot. */
export function shotContentIdentity(shot, board = {}) {
  return {
    id: shot?.id ?? null,
    action: shot?.action ?? "",
    imagePrompt: shot?.imagePrompt ?? "",
    motionPrompt: shot?.motionPrompt ?? "",
    dialogue: shot?.dialogue ?? "",
    duration: shot?.duration ?? null,
    shotSize: shot?.shotSize ?? null,
    angle: shot?.angle ?? null,
    cameraMove: shot?.cameraMove ?? null,
    moveSpeed: shot?.moveSpeed ?? null,
    inPoint: shot?.inPoint ?? 0,
    outPoint: shot?.outPoint ?? null,
    fit: shot?.fit ?? "cover",
    caption: [
      shot?.captionText ?? "",
      shot?.captionFont ?? "",
      shot?.captionSize ?? 36,
      shot?.captionColor ?? "#ffffff",
      shot?.captionPosition ?? "bottom",
      shot?.captionBackground !== false,
    ],
    transitionIn: shot?.transitionIn ?? "none",
    transitionDuration: shot?.transitionDuration ?? 0,
    volume: shot?.volume ?? 1,
    muted: shot?.muted === true,
    fadeIn: shot?.fadeIn ?? 0,
    fadeOut: shot?.fadeOut ?? 0,
    subtitleIn: shot?.subtitleIn ?? null,
    subtitleOut: shot?.subtitleOut ?? null,
    still: stillHashOf(shot),
    references: referenceHashesOf(shot),
    mode: board?.mode ?? null,
    output: [board?.output?.aspect ?? null, board?.output?.quality ?? null],
  };
}

/** The immutable version an approval or a receipt is bound to. */
export function shotVersionHash(shot, board = {}) {
  return stableHash(shotContentIdentity(shot, board));
}

export function paramsHashOf(shot, board = {}) {
  const identity = shotContentIdentity(shot, board);
  const { still, references, ...params } = identity;
  return stableHash(params);
}

/** Map a legacy shot state (v1 had generated/approved) onto the seven states. */
export function normalizeShotState(state, shot = {}, approvalValid = false) {
  if (SHOT_STATES.includes(state)) {
    if (state === SHOT_STATE.APPROVED && !approvalValid) {
      return shot?.videoAsset?.url ? SHOT_STATE.COMPLETED : SHOT_STATE.READY;
    }
    return state;
  }
  switch (state) {
    case "generated":
      return shot?.videoAsset?.url ? SHOT_STATE.COMPLETED : SHOT_STATE.READY;
    case "approved":
      return approvalValid ? SHOT_STATE.APPROVED : shot?.videoAsset?.url ? SHOT_STATE.COMPLETED : SHOT_STATE.READY;
    case "generating":
      // A reload cannot resume a provider job: fail closed, never re-spend.
      return SHOT_STATE.FAILED;
    case "failed":
      return SHOT_STATE.FAILED;
    default:
      return isRenderableShot(shot) ? SHOT_STATE.READY : SHOT_STATE.DRAFT;
  }
}

/** One approval record: durable history, never spending authority. */
export function normalizeApproval(raw) {
  if (!isObject(raw) || typeof raw.shotId !== "string" || !raw.shotId) return null;
  if (typeof raw.versionHash !== "string" || !raw.versionHash) return null;
  const quote = isObject(raw.quote) ? raw.quote : {};
  return {
    shotId: raw.shotId,
    versionHash: raw.versionHash,
    stillHash: typeof raw.stillHash === "string" ? raw.stillHash : null,
    paramsHash: typeof raw.paramsHash === "string" ? raw.paramsHash : null,
    referenceHashes: Array.isArray(raw.referenceHashes) ? raw.referenceHashes : [],
    mode: validMode(raw.mode),
    quote: {
      scope: typeof quote.scope === "string" ? quote.scope : "shot",
      estimatedCredits: finiteOrNull(quote.estimatedCredits),
      unknownReason: typeof quote.unknownReason === "string" ? quote.unknownReason : null,
      currency: typeof quote.currency === "string" ? quote.currency : "USD",
      breakdown: isObject(quote.breakdown)
        ? {
            image: normalizePriceEntry(quote.breakdown.image),
            video: normalizePriceEntry(quote.breakdown.video),
            llm: normalizePriceEntry(quote.breakdown.llm),
          }
        : null,
    },
    approvedAt: Number.isFinite(raw.approvedAt) ? raw.approvedAt : Date.now(),
  };
}

/** A fresh approval for the shot's current immutable version. */
export function createApproval({ board, shot, quote = null, approvedAt = Date.now() } = {}) {
  if (!shot) return null;
  const versionHash = shotVersionHash(shot, board);
  const pricing = board?.pricing ?? EMPTY_PRICING;
  const estimate = estimateBoardCost(board ?? { shots: [shot], pricing, mode: board?.mode });
  const guardQuote = quote ?? {
    scope: `${board?.mode ?? "unset"}:${shot.id}`,
    estimatedCredits: estimate.total.available ? estimate.total.amount : null,
    unknownReason: estimate.total.available ? null : estimate.total.reason ?? "unavailable",
    currency: pricing.currency,
    breakdown: { image: estimate.image, video: estimate.video, llm: estimate.llm },
  };
  return normalizeApproval({
    shotId: shot.id,
    versionHash,
    stillHash: stillHashOf(shot),
    paramsHash: paramsHashOf(shot, board),
    referenceHashes: referenceHashesOf(shot),
    mode: board?.mode ?? null,
    quote: guardQuote,
    approvedAt,
  });
}

/** An approval is valid only for the exact current version of its shot. */
export function isApprovalValid(board, shot) {
  const approval = board?.approvals?.[shot?.id];
  if (!approval || !shot) return false;
  return (
    approval.shotId === shot.id &&
    approval.versionHash === shotVersionHash(shot, board)
  );
}

export function approvalView(board, shot) {
  const approval = board?.approvals?.[shot?.id] ?? null;
  if (!approval) return null;
  return {
    valid: isApprovalValid(board, shot),
    stillHash: approval.stillHash,
    versionHash: approval.versionHash,
    approvedAt: approval.approvedAt,
    mode: approval.mode,
    quote: approval.quote,
  };
}

function normalizeReceipt(raw) {
  if (!isObject(raw) || typeof raw.id !== "string" || !raw.id) return null;
  return {
    id: raw.id,
    approvalId: typeof raw.approvalId === "string" ? raw.approvalId : null,
    shotId: typeof raw.shotId === "string" ? raw.shotId : null,
    versionHash: typeof raw.versionHash === "string" ? raw.versionHash : null,
    mode: validMode(raw.mode),
    kind: [PRICE_KIND.IMAGE, PRICE_KIND.VIDEO, PRICE_KIND.LLM].includes(raw.kind)
      ? raw.kind
      : PRICE_KIND.VIDEO,
    submittedAt: Number.isFinite(raw.submittedAt) ? raw.submittedAt : null,
    settledAt: Number.isFinite(raw.settledAt) ? raw.settledAt : null,
    outcome: ["completed", "failed", "cancelled", "stale", "submitting"].includes(raw.outcome)
      ? raw.outcome
      : "submitting",
    providerTaskId: typeof raw.providerTaskId === "string" ? raw.providerTaskId : null,
    cost: isObject(raw.cost)
      ? {
          currency: typeof raw.cost.currency === "string" ? raw.cost.currency : "USD",
          estimated: finiteOrNull(raw.cost.estimated),
          actual: finiteOrNull(raw.cost.actual),
          unknownReason: typeof raw.cost.unknownReason === "string" ? raw.cost.unknownReason : null,
        }
      : null,
    authorizationId: typeof raw.authorizationId === "string" ? raw.authorizationId : null,
  };
}

function normalizeBoardShot(raw, board) {
  const shot = normalizeShot(raw);
  const approval = board.approvals?.[shot.id] ?? null;
  const approvalValid = Boolean(
    approval && approval.shotId === shot.id && approval.versionHash === shotVersionHash(shot, board),
  );
  let state = normalizeShotState(raw?.state, shot, approvalValid);
  // A stored approval that no longer matches the shot version is historical
  // evidence of an edit, never a live approval: report OUTDATED like the
  // reducer's refreshShot/invalidateAllApprovals paths instead of COMPLETED.
  if (approval && !approvalValid && [SHOT_STATE.APPROVED, SHOT_STATE.COMPLETED].includes(raw?.state)) {
    state = SHOT_STATE.OUTDATED;
  }
  const versionHash = shotVersionHash(shot, board);
  const receipt = (board.receipts ?? [])
    .filter((item) => item.shotId === shot.id && item.versionHash === versionHash)
    .at(-1);
  // A generating shot without a matching receipt cannot be resumed.
  if (state === SHOT_STATE.GENERATING && !receipt) state = SHOT_STATE.FAILED;
  return {
    ...shot,
    state,
    versionHash,
    receiptId: receipt?.id ?? null,
  };
}

function normalizeApprovalMap(raw) {
  const map = {};
  if (!isObject(raw)) return map;
  for (const [shotId, value] of Object.entries(raw)) {
    const approval = normalizeApproval(value);
    if (approval && approval.shotId === shotId) map[shotId] = approval;
  }
  return map;
}

/** A board from any persisted shape, including a v1 shot list. */
export function normalizeBoard(raw = {}, { id = null, now = Date.now() } = {}) {
  const source = isObject(raw) ? raw : {};
  const legacy = Array.isArray(source) ? { shots: source } : source;
  const mode = validMode(legacy.mode);
  const output = isObject(legacy.output)
    ? {
        aspect: typeof legacy.output.aspect === "string" ? legacy.output.aspect : DEFAULT_VIDEO_OUTPUT.aspect,
        quality:
          typeof legacy.output.quality === "string" ? legacy.output.quality : DEFAULT_VIDEO_OUTPUT.quality,
      }
    : { ...DEFAULT_VIDEO_OUTPUT };
  const base = {
    schema: STORYBOARD_BOARD_SCHEMA,
    version: STORYBOARD_BOARD_VERSION,
    id: typeof legacy.id === "string" && legacy.id ? legacy.id : id,
    mode,
    modeChosen: legacy.modeChosen === true || mode !== null,
    output,
    pricing: normalizePricing(legacy.pricing),
    approvals: normalizeApprovalMap(legacy.approvals),
    approvalHistory: clampArray(legacy.approvalHistory, APPROVAL_HISTORY_LIMIT)
      .map(normalizeApproval)
      .filter(Boolean),
    receipts: clampArray(legacy.receipts, RECEIPT_LIMIT).map(normalizeReceipt).filter(Boolean),
    recovery: {
      pending: clampArray(legacy.recovery?.pending, RECEIPT_LIMIT)
        .map(normalizeReceipt)
        .filter(Boolean),
    },
    shots: Array.isArray(legacy.shots) ? legacy.shots : [],
    updatedAt: Number.isFinite(legacy.updatedAt) ? legacy.updatedAt : now,
  };
  base.shots = base.shots.map((shot) => normalizeBoardShot(shot, base));
  return base;
}

export function createBoard({
  id = null,
  mode = null,
  modeChosen = false,
  output = DEFAULT_VIDEO_OUTPUT,
  pricing = null,
  shots = [],
  now = Date.now(),
} = {}) {
  return normalizeBoard(
    {
      id,
      mode,
      modeChosen: modeChosen || mode !== null,
      output,
      pricing: pricing ?? EMPTY_PRICING,
      shots,
      updatedAt: now,
    },
    { id, now },
  );
}

/** Cost estimate for the current board. Image, video and LLM stay separate. */
export function estimateBoardCost(board = {}) {
  const pricing = normalizePricing(board.pricing);
  const shots = board.shots ?? [];
  const mode = validMode(board.mode);
  const needs = { image: [], video: [], llm: [] };
  for (const shot of shots) {
    const state = shot.state;
    if ([SHOT_STATE.GENERATING, SHOT_STATE.COMPLETED].includes(state)) continue;
    const hasStill = Boolean(shot.thumbnail || shot.keyframeId || shot.videoAsset?.assetHash || shot.assetHash);
    if (!hasStill && state !== SHOT_STATE.APPROVED) needs.image.push(shot.id);
    if (mode === BOARD_MODE.VIDEO_MODEL && state === SHOT_STATE.APPROVED) {
      needs.video.push(shot.id);
    }
    if (mode === BOARD_MODE.LLM_ANIMATION && state === SHOT_STATE.APPROVED) {
      needs.llm.push(shot.id);
    }
  }
  const entry = (kind) => {
    const price = pricing[kind];
    const ids = needs[kind];
    if (ids.length === 0) return { available: true, amount: 0, currency: pricing.currency, unit: price.unit, reason: null, shots: [] };
    if (!price.available) {
      return { available: false, amount: null, currency: pricing.currency, unit: price.unit, reason: price.reason, shots: ids };
    }
    const seconds = ids.reduce((sum, id) => {
      const shot = shots.find((item) => item.id === id);
      return sum + (Number(shot?.duration) || 0);
    }, 0);
    const quantity = kind === PRICE_KIND.VIDEO && seconds > 0 ? seconds : ids.length;
    return { available: true, amount: price.amount * quantity, currency: pricing.currency, unit: price.unit, reason: null, shots: ids };
  };
  const image = entry(PRICE_KIND.IMAGE);
  const video = entry(PRICE_KIND.VIDEO);
  const llm = entry(PRICE_KIND.LLM);
  const parts = [image, video, llm].filter((part) => part.shots.length > 0);
  const unavailable = parts.find((part) => !part.available);
  const total = unavailable
    ? { available: false, amount: null, currency: pricing.currency, reason: unavailable.reason }
    : {
        available: true,
        amount: parts.reduce((sum, part) => sum + part.amount, 0),
        currency: pricing.currency,
        reason: null,
      };
  return { currency: pricing.currency, image, video, llm, total, quotedAt: pricing.quotedAt };
}

/** Whether one shot may be submitted. An approval alone never dispatches. */
export function canSubmitShot(board, shotId) {
  const shot = (board.shots ?? []).find((item) => item.id === shotId);
  if (!shot) return { ok: false, reason: "shotMissing" };
  if (!board.modeChosen || !board.mode) return { ok: false, reason: "modeRequired" };
  if (shot.state === SHOT_STATE.GENERATING) return { ok: false, reason: "alreadyGenerating" };
  if (shot.state !== SHOT_STATE.APPROVED) return { ok: false, reason: "approvalRequired" };
  if (!isApprovalValid(board, shot)) return { ok: false, reason: "approvalOutdated" };
  if ((board.shots ?? []).some((item) => item.state === SHOT_STATE.GENERATING)) {
    return { ok: false, reason: "generationInFlight" };
  }
  const estimate = estimateBoardCost(board);
  return { ok: true, reason: null, shot, estimate };
}

function moveApprovalToHistory(board, shotId, now) {
  const approval = board.approvals?.[shotId];
  if (!approval) return board;
  const { [shotId]: _removed, ...rest } = board.approvals;
  return {
    ...board,
    approvals: rest,
    approvalHistory: clampArray([...(board.approvalHistory ?? []), approval], APPROVAL_HISTORY_LIMIT),
    updatedAt: now,
  };
}

function invalidateAllApprovals(board, now) {
  let next = board;
  for (const shotId of Object.keys(board.approvals ?? {})) {
    next = moveApprovalToHistory(next, shotId, now);
  }
  return {
    ...next,
    shots: next.shots.map((shot) =>
      [SHOT_STATE.APPROVED, SHOT_STATE.COMPLETED].includes(shot.state)
        ? { ...shot, state: SHOT_STATE.OUTDATED }
        : shot,
    ),
    updatedAt: now,
  };
}

function withShot(board, shotId, update) {
  return (board.shots ?? []).map((shot) => (shot.id === shotId ? update(shot) : shot));
}

/** Reprice one shot after any edit, invalidating only that shot. */
function refreshShot(board, shot, now) {
  const versionHash = shotVersionHash(shot, board);
  if (versionHash === shot.versionHash) return { ...shot, versionHash };
  let state = shot.state;
  if ([SHOT_STATE.APPROVED, SHOT_STATE.GENERATING, SHOT_STATE.COMPLETED].includes(state)) {
    state = SHOT_STATE.OUTDATED;
  }
  const receipt = (board.receipts ?? [])
    .filter((item) => item.shotId === shot.id && item.versionHash === versionHash)
    .at(-1);
  return {
    ...shot,
    state: state === SHOT_STATE.GENERATING && !receipt ? SHOT_STATE.FAILED : state,
    versionHash,
    receiptId: receipt?.id ?? null,
    updatedAt: now,
  };
}

/** One pure board transition. Returns the same board when nothing changed. */
export function boardReducer(board, action = {}, now = Date.now()) {
  const current = board;
  switch (action.type) {
    case "set_mode": {
      const mode = validMode(action.mode);
      if (!mode || mode === current.mode) return current;
      const invalidated = invalidateAllApprovals(current, now);
      return { ...invalidated, mode, modeChosen: true, pricing: normalizePricing({ ...current.pricing, quotedAt: null }) };
    }
    case "set_output": {
      const aspect = action.output?.aspect ?? current.output.aspect;
      const quality = action.output?.quality ?? current.output.quality;
      if (aspect === current.output.aspect && quality === current.output.quality) return current;
      const invalidated = invalidateAllApprovals(current, now);
      return { ...invalidated, output: { aspect, quality } };
    }
    case "set_pricing":
      return { ...current, pricing: normalizePricing(action.pricing), updatedAt: now };
    case "shot_patch": {
      const index = action.index;
      const shot = action.shotId
        ? current.shots.find((item) => item.id === action.shotId)
        : current.shots[index];
      if (!shot) return current;
      const patched = normalizeShot({ ...shot, ...action.patch, id: shot.id });
      const refreshed = refreshShot(current, { ...patched, state: shot.state }, now);
      let next = { ...current, shots: withShot(current, shot.id, () => refreshed), updatedAt: now };
      if (refreshed.versionHash !== shot.versionHash) {
        next = moveApprovalToHistory(next, shot.id, now);
      }
      return next;
    }
    case "shot_add": {
      const shot = normalizeShot(action.shot ?? {});
      const boardNext = { ...current, shots: [...current.shots] };
      const position = Number.isInteger(action.index)
        ? Math.max(0, Math.min(current.shots.length, action.index))
        : current.shots.length;
      const normalized = normalizeBoardShot({ ...shot, state: SHOT_STATE.DRAFT }, boardNext);
      boardNext.shots.splice(position, 0, normalized);
      return { ...boardNext, updatedAt: now };
    }
    case "shot_remove": {
      const shot = current.shots[action.index];
      if (!shot) return current;
      const next = moveApprovalToHistory(current, shot.id, now);
      return {
        ...next,
        shots: next.shots.filter((item) => item.id !== shot.id),
        updatedAt: now,
      };
    }
    case "shot_move": {
      const from = action.from;
      const to = action.to;
      if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return current;
      if (from < 0 || to < 0 || from >= current.shots.length || to >= current.shots.length) return current;
      const shots = [...current.shots];
      const [moved] = shots.splice(from, 1);
      shots.splice(to, 0, moved);
      return { ...current, shots, updatedAt: now };
    }
    case "shots_replace": {
      const previous = new Map((current.shots ?? []).map((shot) => [shot.id, shot]));
      const nextShots = (action.shots ?? []).map((shot) => normalizeShot(shot));
      const keptIds = new Set(nextShots.map((shot) => shot.id));
      let next = current;
      for (const shotId of Object.keys(current.approvals ?? {})) {
        if (!keptIds.has(shotId)) next = moveApprovalToHistory(next, shotId, now);
      }
      const boardNext = { ...next, shots: nextShots };
      boardNext.shots = boardNext.shots.map((shot) => {
        const before = previous.get(shot.id);
        const normalized = normalizeBoardShot(shot, boardNext);
        // A live generation can outlive an edit of its shot. Its late answer
        // settles as stale; the shot must read outdated (or ready), never
        // failed, or the retry panel would claim the provider failed.
        const inFlight = (current.receipts ?? []).some(
          (receipt) => receipt.id === before?.receiptId && receipt.outcome === "submitting",
        );
        if (
          normalized.state === SHOT_STATE.FAILED &&
          before?.state === SHOT_STATE.GENERATING &&
          inFlight
        ) {
          return {
            ...normalized,
            state: boardNext.approvals?.[shot.id] ? SHOT_STATE.OUTDATED : SHOT_STATE.READY,
          };
        }
        return normalized;
      });
      return { ...boardNext, updatedAt: now };
    }
    case "approve": {
      const shot = current.shots[action.index];
      if (!shot || !current.modeChosen || !current.mode) return current;
      const approval = createApproval({ board: current, shot, approvedAt: now });
      return {
        ...current,
        approvals: { ...current.approvals, [shot.id]: approval },
        shots: withShot(current, shot.id, (item) => ({ ...item, state: SHOT_STATE.APPROVED })),
        updatedAt: now,
      };
    }
    case "unapprove": {
      // The taskbar retires an approval by shot id; index stays supported for
      // callers that only know the display order.
      const shot = action.shotId
        ? current.shots.find((item) => item.id === action.shotId)
        : current.shots[action.index];
      if (!shot) return current;
      const next = moveApprovalToHistory(current, shot.id, now);
      return {
        ...next,
        shots: withShot(next, shot.id, (item) => ({
          ...item,
          state: item.videoAsset?.url ? SHOT_STATE.COMPLETED : SHOT_STATE.READY,
        })),
      };
    }
    case "submit": {
      const shot = current.shots.find((item) => item.id === action.shotId);
      const receipt = normalizeReceipt(action.receipt);
      if (!shot || !receipt || receipt.shotId !== shot.id) return current;
      return {
        ...current,
        receipts: clampArray([...current.receipts, receipt], RECEIPT_LIMIT),
        recovery: { pending: [...current.recovery.pending, receipt] },
        shots: withShot(current, shot.id, (item) => ({
          ...item,
          state: SHOT_STATE.GENERATING,
          receiptId: receipt.id,
        })),
        updatedAt: now,
      };
    }
    case "generation_result": {
      const receipt = current.receipts.find((item) => item.id === action.receiptId);
      const shot = current.shots.find((item) => item.id === receipt?.shotId);
      if (!receipt || !shot) return current;
      const stale = shot.receiptId !== receipt.id || shot.versionHash !== receipt.versionHash;
      const settled = {
        ...receipt,
        settledAt: now,
        outcome: stale ? "stale" : "completed",
        providerTaskId: action.taskId ?? receipt.providerTaskId,
        cost: action.cost ? { ...receipt.cost, ...action.cost } : receipt.cost,
      };
      return {
        ...current,
        receipts: current.receipts.map((item) => (item.id === settled.id ? settled : item)),
        recovery: { pending: current.recovery.pending.filter((item) => item.id !== settled.id) },
        shots: stale
          ? current.shots
          : withShot(current, shot.id, (item) => ({
              ...item,
              state: SHOT_STATE.COMPLETED,
              receiptId: receipt.id,
              videoAsset: action.asset ?? item.videoAsset,
              assetHash: action.assetHash ?? item.assetHash,
              generatedAt: now,
              model: action.model ?? item.model,
              duration: action.duration ?? item.duration,
            })),
        updatedAt: now,
      };
    }
    case "generation_failed": {
      const receipt = current.receipts.find((item) => item.id === action.receiptId);
      const shot = current.shots.find((item) => item.id === receipt?.shotId);
      if (!receipt || !shot) return current;
      const stale = shot.receiptId !== receipt.id || shot.versionHash !== receipt.versionHash;
      const settled = { ...receipt, settledAt: now, outcome: stale ? "stale" : "failed" };
      return {
        ...current,
        receipts: current.receipts.map((item) => (item.id === settled.id ? settled : item)),
        recovery: { pending: current.recovery.pending.filter((item) => item.id !== settled.id) },
        shots: stale
          ? current.shots
          : withShot(current, shot.id, (item) => ({ ...item, state: SHOT_STATE.FAILED })),
        updatedAt: now,
      };
    }
    case "cancel": {
      const shot = current.shots[action.index];
      if (!shot) return current;
      const receipt = current.receipts.find((item) => item.id === shot.receiptId);
      return {
        ...current,
        receipts: receipt
          ? current.receipts.map((item) =>
              item.id === receipt.id ? { ...item, settledAt: now, outcome: "cancelled" } : item,
            )
          : current.receipts,
        recovery: { pending: current.recovery.pending.filter((item) => item.id !== receipt?.id) },
        shots: withShot(current, shot.id, (item) => ({
          ...item,
          state: item.videoAsset?.url ? SHOT_STATE.COMPLETED : SHOT_STATE.READY,
          receiptId: null,
        })),
        updatedAt: now,
      };
    }
    default:
      return current;
  }
}

/** Atomic undo/redo: each entry is a whole board snapshot. */
export function createBoardHistory(board) {
  return { past: [], present: board, future: [] };
}

export function applyBoardAction(history, action, now = Date.now()) {
  const next = boardReducer(history.present, action, now);
  if (next === history.present) return history;
  return {
    past: clampArray([...history.past, history.present], HISTORY_LIMIT),
    present: next,
    future: [],
  };
}

export function undoBoard(history) {
  const previous = history.past.at(-1);
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, HISTORY_LIMIT),
  };
}

export function redoBoard(history) {
  const next = history.future[0];
  if (!next) return history;
  return {
    past: clampArray([...history.past, history.present], HISTORY_LIMIT),
    present: next,
    future: history.future.slice(1),
  };
}

/** Bridge view: ordered real stills, timing, approvals, pricing, submission. */
export function boardView(board, { srt = null } = {}) {
  const estimate = estimateBoardCost(board);
  const latestReceipt = (board.receipts ?? []).at(-1) ?? null;
  return {
    boardId: board.id,
    mode: board.mode,
    modeChosen: board.modeChosen,
    effectiveMode: board.mode,
    output: board.output,
    count: board.shots.length,
    totalSeconds: totalDuration(board.shots),
    shots: board.shots.map((shot, index) => ({
      index,
      id: shot.id,
      state: shot.state,
      versionHash: shot.versionHash,
      duration: shot.duration,
      playableDuration: shotPlayableDuration(shot),
      shotSize: shot.shotSize,
      angle: shot.angle,
      cameraMove: shot.cameraMove,
      moveSpeed: shot.moveSpeed,
      action: shot.action,
      still: shot.thumbnail ?? null,
      references: referenceHashesOf(shot),
      approval: approvalView(board, shot),
      quote: estimate,
      hasVideo: Boolean(shot.videoAsset?.url),
      assetHash: shot.assetHash ?? shot.videoAsset?.assetHash ?? null,
    })),
    pricing: board.pricing,
    estimate,
    submission: latestReceipt
      ? {
          state: latestReceipt.outcome,
          shotId: latestReceipt.shotId,
          taskId: latestReceipt.providerTaskId,
          startedAt: latestReceipt.submittedAt,
        }
      : { state: "idle", shotId: null, taskId: null, startedAt: null },
    recoveryPending: board.recovery.pending.length,
    canUndo: false,
    canRedo: false,
    srt,
  };
}

/**
 * Document form: strips object URLs (they die on reload), keeps asset ids and
 * hashes, and turns in-flight generations into recovery entries. Old assets
 * stay referenced so invalidation never deletes what was already paid for.
 */
export function serializeBoardForDocument(board) {
  const normalized = normalizeBoard(board);
  const pending = normalized.shots
    .filter((shot) => shot.state === SHOT_STATE.GENERATING)
    .map((shot) => normalized.receipts.find((item) => item.id === shot.receiptId))
    .filter(Boolean);
  return {
    ...normalized,
    recovery: { pending: [...normalized.recovery.pending, ...pending] },
    shots: normalized.shots.map((shot) => ({
      ...shot,
      videoAsset: shot.videoAsset
        ? { ...shot.videoAsset, url: null }
        : null,
    })),
  };
}

/**
 * Document restore. Pending receipts become failed evidence; nothing is
 * resubmitted and no approval is reauthorized by loading a project.
 */
export function deserializeBoardFromDocument(raw, { now = Date.now() } = {}) {
  if (!isObject(raw)) return null;
  const board = normalizeBoard(raw, { now });
  const pendingIds = new Set((raw.recovery?.pending ?? []).map((item) => item?.id).filter(Boolean));
  const receipts = board.receipts.map((receipt) =>
    pendingIds.has(receipt.id) && receipt.outcome === "submitting"
      ? { ...receipt, outcome: "failed", settledAt: now }
      : receipt,
  );
  const shots = board.shots.map((shot) => {
    if (shot.state !== SHOT_STATE.GENERATING) return shot;
    const receipt = receipts.find((item) => item.id === shot.receiptId);
    return {
      ...shot,
      state: receipt?.outcome === "completed" ? SHOT_STATE.COMPLETED : SHOT_STATE.FAILED,
      receiptId: null,
    };
  });
  return {
    ...board,
    shots,
    receipts,
    recovery: { pending: [] },
  };
}

/** Every asset id/hash a board still references, so cleanup can be conservative. */
export function boardAssetRefs(board) {
  const refs = new Set();
  for (const shot of board?.shots ?? []) {
    const assetId = shot.videoAsset?.assetId;
    const hash = shot.videoAsset?.assetHash ?? shot.assetHash;
    if (assetId) refs.add(assetId);
    if (hash) refs.add(hash);
  }
  return [...refs];
}
