/**
 * What choosing the VOO account path actually writes.
 *
 * The account path is the whole setup for someone who does not want to bring
 * their own providers: the agent runs on VOO credits, so every route a new
 * generation can take is pinned to the **cloud** default and written explicitly.
 * Writing them is the point of this module — the choice becomes visible in
 * Settings, and it does not drift the next time a built-in default moves.
 *
 * The cloud map is deliberately its own table, not `DEFAULT_MODEL_ROUTES`.
 * Since the image routes moved onto the local engine
 * (`docs/plan-qwen21-primary.md`), the built-in default for them is `local` —
 * "everything on VOO's cloud" cannot mean "and the pictures run on your GPU".
 * Deriving from the built-in table made this path pin local by accident; a
 * table of its own can only move when a human moves it.
 *
 * Two things this path deliberately does NOT own:
 *
 *  - Browser-platform sessions (`ciw.disabledSitePlatforms`, see
 *    site_model_settings.jsx). "Everything on VOO's cloud" excludes the sites
 *    VOO drives in the user's own tabs, on the accounts they already have.
 *  - The local-only routes (matting, object selection). Their provider is the
 *    local built-in and a cloud account has nothing to say about them.
 *
 * Both are left exactly as they were, so choosing this path can only add the
 * cloud defaults and can never clear a setting it has no opinion on.
 */
import {
  DEFAULT_API_AUDIO_MODEL_ID,
  DEFAULT_PROVIDER_ID,
  PROVIDER_ID,
} from "../../../shared/providers.js";
import {
  AUTOMATIC_MODEL_ROUTE,
  MODEL_ROUTES_KEY,
  MODEL_ROUTE_ID,
  getStoredModelRoutesAsync,
} from "../../../shared/model-routes.js";
import { getSetting, setSetting } from "../../../shared/settings.js";
import { AGENT_SETTING } from "../../agent/agent-settings.js";
import { getActiveBotModel, setActiveBotModel } from "../../agent/agent-model-selection.js";
import { DEFAULT_AGENT_MODEL } from "../../../shared/agent-defaults.js";

/**
 * Public trial model. The gateway rewrites this id to one free upstream model
 * and never accepts a caller-supplied key.
 */
export const VOO_TRIAL_MODEL_ID = "voo-trial";

/** Accept the bare trial id and its VOO Cloud route. Other providers can reuse the name. */
export function isVooTrialModel(modelId) {
  return modelId === VOO_TRIAL_MODEL_ID || modelId === `${PROVIDER_ID.CREDITS}::${VOO_TRIAL_MODEL_ID}`;
}

/** Default VOO Cloud models applied automatically after signing into VOO Cloud. */
export const VOO_CLOUD_DEFAULT_LLM_MODEL_ID = VOO_TRIAL_MODEL_ID;
export const VOO_CLOUD_DEFAULT_AGENT_MODEL = `${PROVIDER_ID.CREDITS}::${VOO_CLOUD_DEFAULT_LLM_MODEL_ID}`;

/** The next VOO Cloud text model, used only when the catalog actually offers it. */
export const VOO_CLOUD_PREFERRED_LLM_MODEL_ID = "gpt-6.3-astra";

function bareCloudModelId(id) {
  return String(id ?? "").replace(/^credits::/i, "");
}

/**
 * Resolve the VOO Cloud text model without inventing availability.
 *
 * A stored VOO Cloud choice always wins, even when the catalog no longer
 * offers it: silently routing an explicit selection to another model would
 * run something the user did not pick. With a live catalog the preferred
 * model is chosen only when it is present, otherwise the existing default is
 * kept and `state` says the preference is unavailable. Without a catalog
 * (offline) nothing is claimed about availability.
 *
 * @param {{ availableIds?: string[]|null, explicitModel?: string }} [options]
 * @returns {{ modelId: string, state: "explicit"|"preferred"|"unavailable"|"offline", preferredModelId: string, preferredAvailable: boolean|null }}
 */
export function resolveVooCloudModelPreference({ availableIds, explicitModel } = {}) {
  const explicit = bareCloudModelId(explicitModel);
  const ids = Array.isArray(availableIds)
    ? new Set(availableIds.map(bareCloudModelId))
    : null;
  const preferredAvailable = ids
    ? ids.has(VOO_CLOUD_PREFERRED_LLM_MODEL_ID)
    : null;
  const isExplicit =
    Boolean(explicit) &&
    String(explicitModel).startsWith(`${PROVIDER_ID.CREDITS}::`) &&
    explicit !== VOO_CLOUD_DEFAULT_LLM_MODEL_ID &&
    !RETIRED_VOO_CLOUD_AGENT_MODELS.includes(
      `${PROVIDER_ID.CREDITS}::${explicit}`,
    );
  const base = {
    preferredModelId: VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
    preferredAvailable,
  };
  if (isExplicit) return { ...base, modelId: explicit, state: "explicit" };
  if (!ids) {
    return { ...base, modelId: VOO_CLOUD_DEFAULT_LLM_MODEL_ID, state: "offline" };
  }
  if (preferredAvailable) {
    return {
      ...base,
      modelId: VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
      state: "preferred",
    };
  }
  return {
    ...base,
    modelId: VOO_CLOUD_DEFAULT_LLM_MODEL_ID,
    state: "unavailable",
  };
}

/** The `credits::` route for the Cloud default the catalog currently justifies. */
export function vooCloudDefaultAgentModel(availableModelIds) {
  const { modelId } = resolveVooCloudModelPreference({
    availableIds: availableModelIds,
  });
  return `${PROVIDER_ID.CREDITS}::${modelId}`;
}
/**
 * VOO Cloud agent ids that used to be the default and are no longer offered.
 *
 * A stored one is a leftover, not a choice: the picker no longer lists it, so
 * a surface that read it as a deliberate selection would start on a model the
 * visitor cannot even see. Every surface that picks a default treats it like
 * an unset model, and keeps the list here so they cannot drift apart.
 */
export const RETIRED_VOO_CLOUD_AGENT_MODELS = Object.freeze([
  `${PROVIDER_ID.CREDITS}::deepseek-flash`,
]);

export const VOO_CLOUD_DEFAULT_IMAGE_PROVIDER_ID = PROVIDER_ID.GEMINI;
export const VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID = "gemini-nano-banana-3";
/** The image default this module used to write; a 302 route with it is a leftover. */
export const RETIRED_VOO_CLOUD_IMAGE_MODEL_ID = "gpt-image-2.5-sunburst";
export const VOO_CLOUD_DEFAULT_VIDEO_PROVIDER_ID = PROVIDER_ID.VOLCENGINE;
export const VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID = "doubao-seedance-2-5-260628";

/**
 * The route ids the account path pins to the cloud: every route a new
 * generation can take. Repaint, outpaint and selection-repaint are absent on
 * purpose — they inherit `editor-image`, which is pinned here, so they follow
 * it without a second copy of the same decision.
 */
export const ACCOUNT_CLOUD_ROUTE_IDS = Object.freeze([
  MODEL_ROUTE_ID.IMAGE_GENERATION,
  MODEL_ROUTE_ID.VIDEO_GENERATION,
  MODEL_ROUTE_ID.EDITOR_IMAGE,
]);

/**
 * Routes explicitly exempted from the VOO account cloud path, with their rationale.
 *
 * 3D generation is not provided by VOO cloud credit gateway, so the route
 * remains unpinned (Auto) on this path instead of pretending cloud can run it.
 */
export const ACCOUNT_CLOUD_ROUTE_EXEMPTIONS = Object.freeze({
  [MODEL_ROUTE_ID.MODEL_3D_GENERATION]:
    "VOO Cloud credits do not provide a 3D generation model; route remains Auto / unpinned.",
});

/**
 * The provider/model pair each cloud route is pinned to.
 *
 * `DEFAULT_PROVIDER_ID` is the app's cloud gateway (302.AI) — the only
 * provider that serves audio at all — and each route takes that
 * medium's cloud model, which for both image routes is the image catalogue
 * default. Frozen, so a caller cannot mutate the map it is about to write.
 */
export const ACCOUNT_CLOUD_ROUTES = Object.freeze({
  [MODEL_ROUTE_ID.IMAGE_GENERATION]: Object.freeze({
    providerId: VOO_CLOUD_DEFAULT_IMAGE_PROVIDER_ID,
    modelId: VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID,
  }),
  [MODEL_ROUTE_ID.VIDEO_GENERATION]: Object.freeze({
    providerId: VOO_CLOUD_DEFAULT_VIDEO_PROVIDER_ID,
    modelId: VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID,
  }),
  [MODEL_ROUTE_ID.EDITOR_IMAGE]: Object.freeze({
    providerId: VOO_CLOUD_DEFAULT_IMAGE_PROVIDER_ID,
    modelId: VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID,
  }),
});

/**
 * Pure: the stored route map the account path should leave behind.
 *
 * Every cloud route takes the cloud entry above; any other stored route is
 * carried over untouched, so a route this path does not own can never be
 * silently dropped by it.
 *
 * @param {object|null} stored the current `voo.modelRoutes` value
 * @returns {object} the map to persist
 */
export function accountCloudRoutes(stored = {}) {
  const next = { ...(stored && typeof stored === "object" ? stored : {}) };
  for (const routeId of ACCOUNT_CLOUD_ROUTE_IDS) {
    const existing = stored?.[routeId];
    if (
      existing?.providerId &&
      existing.providerId !== AUTOMATIC_MODEL_ROUTE &&
      existing.providerId !== PROVIDER_ID.LOCAL &&
      existing?.modelId
    ) {
      continue;
    }
    const route = ACCOUNT_CLOUD_ROUTES[routeId];
    next[routeId] = { providerId: route.providerId, modelId: route.modelId };
  }
  return next;
}

/**
 * Persists `accountCloudRoutes` over whatever is stored now.
 *
 * @returns {Promise<object>} the map that was written
 */
export async function applyAccountCloudRoutes() {
  const stored = await getStoredModelRoutesAsync();
  const next = accountCloudRoutes(stored);
  await setSetting(MODEL_ROUTES_KEY, next);
  return next;
}

function shouldReplaceAgentModelWithCloud(currentModel) {
  if (!currentModel || typeof currentModel !== "string") return true;
  if (currentModel === DEFAULT_AGENT_MODEL) return true;
  if (
    currentModel === `${PROVIDER_ID.CREDITS}::gemini-4-neon` ||
    currentModel === `${PROVIDER_ID.CREDITS}::deepseek-flash` ||
    currentModel.startsWith(`${PROVIDER_ID.CREDITS}::claude-`)
  ) {
    return true;
  }
  if (currentModel.startsWith(`${PROVIDER_ID.LOCAL}::`)) return true;
  if (
    currentModel.startsWith("claude:") ||
    currentModel.startsWith("codex:") ||
    currentModel.startsWith("antigravity:")
  ) {
    return true;
  }
  return false;
}

function shouldReplaceMediaProviderWithCloud(currentProviderId, currentModelId = "") {
  if (
    !currentProviderId ||
    currentProviderId === AUTOMATIC_MODEL_ROUTE ||
    currentProviderId === PROVIDER_ID.LOCAL
  ) {
    return true;
  }
  // Heal legacy misrouted cloud defaults that sent OpenAI/Ark models to 302.AI.
  if (
    currentProviderId === DEFAULT_PROVIDER_ID &&
    (currentModelId === RETIRED_VOO_CLOUD_IMAGE_MODEL_ID ||
      currentModelId === VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID ||
      currentModelId === VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID)
  ) {
    return true;
  }
  return false;
}

/**
 * Applies VOO Cloud default LLM (Test Model or the preferred 6.3 Astra when
 * offered), Image (Gemini Nano Banana 3 via Gemini), and Video (Volcengine
 * Seedance 2.5 via Ark) settings after signing in. Preserves explicit user
 * overrides unless `force` is true.
 */
export async function applyAccountCloudDefaults({
  force = false,
  availableModelIds,
} = {}) {
  const currentAgentModel = getActiveBotModel();
  if (force || shouldReplaceAgentModelWithCloud(currentAgentModel)) {
    const { modelId } = resolveVooCloudModelPreference({
      availableIds: availableModelIds,
      explicitModel: currentAgentModel,
    });
    void setActiveBotModel(`${PROVIDER_ID.CREDITS}::${modelId}`);
    setSetting(AGENT_SETTING.LLM_PROVIDER_ID, PROVIDER_ID.CREDITS);
    setSetting(AGENT_SETTING.LLM_MODEL_ID, modelId);
    setSetting("voo.agent.llmProvider", "voo-cloud");
  }

  const currentImageProvider = getSetting(AGENT_SETTING.IMAGE_PROVIDER_ID, "");
  const currentImageModel = getSetting(AGENT_SETTING.IMAGE_MODEL_ID, "");
  if (force || shouldReplaceMediaProviderWithCloud(currentImageProvider, currentImageModel)) {
    setSetting(AGENT_SETTING.IMAGE_PROVIDER_ID, VOO_CLOUD_DEFAULT_IMAGE_PROVIDER_ID);
    setSetting(AGENT_SETTING.IMAGE_MODEL_ID, VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID);
  }

  const currentVideoProvider = getSetting(AGENT_SETTING.VIDEO_PROVIDER_ID, "");
  const currentVideoModel = getSetting(AGENT_SETTING.VIDEO_MODEL_ID, "");
  if (force || shouldReplaceMediaProviderWithCloud(currentVideoProvider, currentVideoModel)) {
    setSetting(AGENT_SETTING.VIDEO_PROVIDER_ID, VOO_CLOUD_DEFAULT_VIDEO_PROVIDER_ID);
    setSetting(AGENT_SETTING.VIDEO_MODEL_ID, VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID);
  }

  return applyAccountCloudRoutes();
}
