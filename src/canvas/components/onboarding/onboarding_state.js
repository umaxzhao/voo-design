import { getSetting, setSetting } from "../../../shared/settings.js";

export const ONBOARDING_SEEN_KEY = "voo.onboarding.seen";
export const ONBOARDING_COMPLETED_KEY = "voo.onboarding.completedVersion";
export const ONBOARDING_MODE_KEY = "voo.onboarding.mode";
export const LIGHTWEIGHT_WEB_PLATFORM_KEY = "voo.lightweight.webPlatform";
export const ONBOARDING_AGENT_CHOICE_KEY = "voo.agent.llmProvider";
export const ONBOARDING_MODEL_CHOICE_KEY = "voo.agent.llmModel";
export const ONBOARDING_WORKSPACE_PATH_KEY = "voo.workspace.path";
export const ONBOARDING_WORKSPACE_TYPE_KEY = "voo.workspace.type";
export const ONBOARDING_WORKSPACE_NAME_KEY = "voo.workspace.name";

export const CURRENT_ONBOARDING_VERSION = "2.3.0";

export const ONBOARDING_MODE = Object.freeze({
  LIGHTWEIGHT: "lightweight",
  AGENT: "agent",
  LOCAL: "local",
});

export function getOnboardingMode() {
  return getSetting(ONBOARDING_MODE_KEY) || ONBOARDING_MODE.LOCAL;
}

export const LIGHTWEIGHT_WEB_PLATFORM = Object.freeze({
  VOO_CLOUD: "voo-cloud",
  GEMINI: "gemini",
  CHATGPT: "chatgpt",
  NONE: "none",
});

/** True when the lightweight selection includes VOO Cloud credits mode. */
export function hasLightweightVooCloud(platform) {
  if (Array.isArray(platform)) {
    return platform.includes(LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD);
  }
  return platform === LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD;
}

export const GUIDE_STEP = Object.freeze({
  MODE_SELECT: "mode_select",
  WORKSPACE_SETUP: "workspace_setup",
  AGENT_SELECT: "agent_select",
  LOCAL_DETECT: "local_detect",
  READY: "ready",
});

export const ONBOARDING_STEPS = Object.freeze([
  GUIDE_STEP.MODE_SELECT,
  GUIDE_STEP.WORKSPACE_SETUP,
]);

/** i18n key of each agent's display name (shared with the first-run agent cards). */
export const AGENT_NAME_KEYS = Object.freeze({
  claude: "firstRun.provider.claude",
  codex: "firstRun.provider.codex",
  antigravity: "firstRun.provider.antigravity",
});

export const WORKSPACE_GUIDE_STEPS = ONBOARDING_STEPS;

// Legacy 3-step constant retained for backwards compatibility with existing test suites
export const GUIDE_STEPS = Object.freeze([
  GUIDE_STEP.AGENT_SELECT,
  GUIDE_STEP.LOCAL_DETECT,
  GUIDE_STEP.READY,
]);

/** Returns whether onboarding has been completed for the current version. */
export function isOnboardingCompleted() {
  const version = getSetting(ONBOARDING_COMPLETED_KEY);
  return Boolean(version);
}

/** Dispatches a global event to open the onboarding configuration guide modal. */
export function openOnboardingGuide() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("voo:open-onboarding"));
  }
}

/** Open once for new users and for legacy profiles missing a workspace. */
export function shouldShowOnboarding() {
  if (globalThis.navigator?.webdriver || getSetting(ONBOARDING_SEEN_KEY) === true) return false;
  const path = getSetting(ONBOARDING_WORKSPACE_PATH_KEY);
  return !isOnboardingCompleted() || typeof path !== "string" || !path.trim();
}

export function markOnboardingSeen() {
  return setSetting(ONBOARDING_SEEN_KEY, true);
}

/** Marks onboarding completed. */
export function markOnboardingCompleted(version = CURRENT_ONBOARDING_VERSION) {
  setSetting(ONBOARDING_COMPLETED_KEY, version);
}

/** Resets onboarding status so the guide can be re-run. */
export function resetOnboarding() {
  setSetting(ONBOARDING_COMPLETED_KEY, "");
  setSetting(ONBOARDING_SEEN_KEY, null);
}

