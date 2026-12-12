/**
 * One line of next-step copy for a signed-out visitor, by machine code.
 * `null` means nothing is invented: the raw message stays as it came.
 */
const GUEST_HINT = {
  // Connection
  networkInterrupted: "agent.guestHint.network",
  agentNetworkError: "agent.guestHint.network",
  providerNetworkError: "agent.guestHint.network",
  // Capacity
  tooManyRequests: "agent.guestHint.busy",
  providerQuota: "agent.guestHint.busy",
  providerUpstreamTimeout: "agent.guestHint.busy",
  providerServerBusy: "agent.guestHint.unavailable",
  providerChannelUnavailable: "agent.guestHint.unavailable",
  agentHttpError: "agent.guestHint.unavailable",
  "localBackend.unreachable": "agent.guestHint.unavailable",
  // Reply stopped early: nothing was lost, so retry is the next step.
  streamInterrupted: "agent.guestHint.retry",
  agentStreamStalled: "agent.guestHint.retry",
  agentNoCanvasContent: "agent.guestHint.retry",
  // The request itself needs a different shape.
  agentContextOverflow: "agent.guestHint.context",
  agentStepLimit: "agent.guestHint.steps",
  // Credits: the sign-in button sits next to this line.
  insufficientCredits: "agent.guestHint.credits",
  // Codes the backend itself emits (provider_credentials.providerErrorCode).
  modelNotPriced: "agent.guestHint.model",
  upstreamNotConfigured: "agent.guestHint.unavailable",
  // Model choice / setup
  providerModelNotFound: "agent.guestHint.model",
  providerNotConfigured: "agent.guestHint.model",
  providerKeyRequired: "agent.guestHint.setup",
  providerKeyRequiredForBaseUrlChange: "agent.guestHint.setup",
  agentNotConfigured: "agent.guestHint.setup",
  providerUnauthorized: "agent.guestHint.signIn",
  notSignedIn: "agent.guestHint.signIn",
  loginRequired: "agent.guestHint.signIn",
  // The request needs a different shape or another surface
  providerModerationBlocked: "agent.guestHint.blocked",
  "agent.connection.desktopOnly": "agent.guestHint.desktop",
  // Media generation shares the same wording as chat.
  generateImageFailed: "agent.guestHint.retry",
  generateImageNoResult: "agent.guestHint.retry",
  generateImageTimeout: "agent.guestHint.busy",
  mediaGenerationIncomplete: "agent.guestHint.retry",
  mediaCollectionIncomplete: "agent.guestHint.retry",
  noImage: "agent.guestHint.retry",
  noVideo: "agent.guestHint.retry",
  jobTimeout: "agent.guestHint.busy",
  videoDurationInvalid: "agent.guestHint.video",
  videoDurationUnsupported: "agent.guestHint.video",
  // Not retryable as-is: the input, format or setup must change.
  emptyPrompt: "agent.guestHint.adjust",
  noText: "agent.guestHint.adjust",
  textUnsupported: "agent.guestHint.adjust",
  layoutParse: "agent.guestHint.adjust",
  layoutNoHtml: "agent.guestHint.adjust",
  layoutModuleLoad: "agent.guestHint.adjust",
  layoutReferenceMissing: "agent.guestHint.adjust",
  layoutReferenceUnreadable: "agent.guestHint.adjust",
  layoutReferenceVisionRequired: "agent.guestHint.model",
  providerUnsupportedMedia: "agent.guestHint.format",
  providerTransparentFormatRequired: "agent.guestHint.format",
  providerModelRequired: "agent.guestHint.model",
  providerInvalidBaseUrl: "agent.guestHint.setup",
  providerHostDenied: "agent.guestHint.setup",
  providerUnsupported: "agent.guestHint.setup",
  providerStorageUnavailable: "agent.guestHint.setup",
  // Retryable provider failures
  providerRequestFailed: "agent.guestHint.retry",
  replyIncomplete: "agent.guestHint.retry",
  staleReply: "agent.guestHint.retry",
  layerMaskNotReady: "agent.guestHint.retry",
  providerInvalidResponse: "agent.guestHint.retry",
  providerJobFailed: "agent.guestHint.retry",
  providerNoResult: "agent.guestHint.retry",
  mediaUploadNetworkError: "agent.guestHint.network",
  providerTimeout: "agent.guestHint.busy",
  quotaExceeded: "agent.guestHint.busy",
  noRepaintRouteAvailable: "agent.guestHint.unavailable",
  localModelUnavailable: "agent.guestHint.unavailable",
  "localBackend.blockedByHttps": "agent.guestHint.unavailable",
  "cli.notInstalled": "agent.guestHint.unavailable",
  "cli.bridgeDisconnected": "agent.guestHint.unavailable",
  "cli.connectionClosed": "agent.guestHint.unavailable",
  "cli.failed": "agent.guestHint.unavailable",
};

/**
 * Codes that only mean "your credits are gone" whichever surface raised them:
 * a chat turn, an image render or a priced-model check. They share one line so
 * the visitor reads the same next step everywhere; other media failures keep
 * their retry/busy hint, where "quota used up" would simply be untrue.
 */
const CREDITS_HINT_CODES = new Set([
  "insufficientCredits",
  "providerQuota",
  "modelNotPriced",
]);

export function guestHintKey(errorCode) {
  if (CREDITS_HINT_CODES.has(errorCode)) return "agent.guestHint.credits";
  return GUEST_HINT[errorCode] ?? null;
}

/**
 * Hints whose next step is a VOO account: the trial is over, or the route
 * needs a sign-in. Every surface that shows them must offer that action too,
 * or the line is a dead end.
 */
export const ACCOUNT_REQUIRED_HINTS = new Set([
  "agent.guestHint.credits",
  "agent.guestHint.signIn",
  // Its copy names sign-in ("Retry shortly, or sign in for another route"),
  // so every surface showing it must offer that action too.
  "agent.guestHint.unavailable",
]);

/** Whether the hint for `errorCode` ends in "sign in". */
export function guestHintNeedsAccount(errorCode) {
  const key = guestHintKey(errorCode);
  return key != null && ACCOUNT_REQUIRED_HINTS.has(key);
}

/**
 * Hints whose next step is Settings: the model is gone, or the route has no
 * key. The model list lives under Settings → Providers, so every surface
 * showing one of these must offer that action too, or the line is a dead end.
 */
export const MODEL_SETTINGS_HINTS = new Set([
  "agent.guestHint.model",
  "agent.guestHint.setup",
]);

/** Whether the hint for `errorCode` ends in "open Settings". */
export function guestHintNeedsModelSettings(errorCode) {
  const key = guestHintKey(errorCode);
  return key != null && MODEL_SETTINGS_HINTS.has(key);
}

