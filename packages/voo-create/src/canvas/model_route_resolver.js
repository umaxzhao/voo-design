/**
 * Resolves model routes and ordered fallback chains for canvas / editor AI actions
 * (Repaint, Selection Repaint, Outpaint, Image Generation, etc.).
 */

import {
  AUTOMATIC_MODEL_ROUTE,
  MODEL_ROUTE_DEFINITIONS,
  MODEL_ROUTE_ID,
  PERFORMANCE_TIER_ROUTE_IDS,
  getModelRouteSelection,
  getPerformanceTier,
  getStoredModelRoutesAsync,
  hasExplicitModelRoute,
  modelRouteDefinition,
  modelSupportsRoute,
  planFallbackChain,
  routeSelectionFrom,
} from "../shared/model-routes.js";
import {
  API_MEDIA_TYPE,
  DEFAULT_PROVIDER_ID,
  LOCAL_ENGINE_DEFAULT_MODEL_ID,
  PROVIDER_ID,
  defaultModelIdFor,
  defaultModelsFor,
} from "../shared/providers.js";
import { PERFORMANCE_TIER } from "../shared/performance-tier.js";
import { getSetting } from "../shared/settings.js";
import {
  getStoredCustomProviders,
  isCustomProviderId,
} from "../shared/custom_providers.js";
import {
  LOCAL_BACKEND_KIND,
  LOCAL_BACKEND_KIND_KEY,
  resolveLocalBackend,
} from "../shared/local_backends.js";
import {
  backendLauncher,
  statusAllowsStart,
  statusValue,
} from "../shared/providers/local_backend_lifecycle.js";
import { AGENT_SETTING } from "./agent/agent-settings.js";
import { getProviderConfig, listProviderModels } from "./provider_client.js";

const INTENT_TO_ROUTE_ID = Object.freeze({
  repaint: MODEL_ROUTE_ID.REPAINT,
  inpaint: MODEL_ROUTE_ID.REPAINT,
  "selection-repaint": MODEL_ROUTE_ID.SELECTION_REPAINT,
  outpaint: MODEL_ROUTE_ID.OUTPAINT,
  expand: MODEL_ROUTE_ID.OUTPAINT,
  "editor-image": MODEL_ROUTE_ID.EDITOR_IMAGE,
  "image-edit": MODEL_ROUTE_ID.EDITOR_IMAGE,
  image: MODEL_ROUTE_ID.IMAGE_GENERATION,
  "image-generation": MODEL_ROUTE_ID.IMAGE_GENERATION,
  video: MODEL_ROUTE_ID.VIDEO_GENERATION,
  "video-generation": MODEL_ROUTE_ID.VIDEO_GENERATION,
  audio: MODEL_ROUTE_ID.AUDIO_GENERATION,
  "audio-generation": MODEL_ROUTE_ID.AUDIO_GENERATION,
  "3d": MODEL_ROUTE_ID.MODEL_3D_GENERATION,
  model3d: MODEL_ROUTE_ID.MODEL_3D_GENERATION,
  "model3d-generation": MODEL_ROUTE_ID.MODEL_3D_GENERATION,
});

function isDashscopeCustomDef(customDef) {
  if (!customDef) return false;
  return (
    customDef.protocol === "dashscope" ||
    Boolean(customDef.defaultBaseUrl?.includes("uiodesign.com")) ||
    Boolean(customDef.defaultBaseUrl?.includes("dashscope"))
  );
}

function findCustomProviderDef(providerId) {
  if (!isCustomProviderId(providerId)) return null;
  try {
    const list = getStoredCustomProviders();
    return Array.isArray(list)
      ? (list.find((entry) => entry?.id === providerId) ?? null)
      : null;
  } catch {
    return null;
  }
}

/**
 * Only providers that actually implement submitJob/fetchJob in provider_registry
 * can execute canvas API media routes.
 */
function isExecutableApiProvider(providerId, mediaType) {
  if (!providerId) return false;
  if (isCustomProviderId(providerId)) {
    const customDef = findCustomProviderDef(providerId);
    return (
      isDashscopeCustomDef(customDef) &&
      [
        API_MEDIA_TYPE.IMAGE,
        API_MEDIA_TYPE.VIDEO,
        API_MEDIA_TYPE.MODEL_3D,
      ].includes(mediaType)
    );
  }
  if (mediaType === API_MEDIA_TYPE.AUDIO) {
    return providerId === PROVIDER_ID.AI_302;
  }
  if (
    mediaType === API_MEDIA_TYPE.IMAGE ||
    mediaType === API_MEDIA_TYPE.VIDEO ||
    mediaType === API_MEDIA_TYPE.MODEL_3D
  ) {
    return (
      providerId === PROVIDER_ID.LOCAL ||
      providerId === PROVIDER_ID.DASHSCOPE ||
      providerId === PROVIDER_ID.AI_302
    );
  }
  if (mediaType === API_MEDIA_TYPE.TEXT) {
    return (
      providerId === PROVIDER_ID.AI_302 ||
      providerId === PROVIDER_ID.DASHSCOPE ||
      providerId === PROVIDER_ID.DEEPSEEK ||
      providerId === PROVIDER_ID.CLI
    );
  }
  return false;
}

function modelMatchesRoute(routeId, providerId, model) {
  const effectiveProviderId = isCustomProviderId(providerId)
    ? PROVIDER_ID.DASHSCOPE
    : providerId;
  return modelSupportsRoute(routeId, effectiveProviderId, model);
}

function defaultModelForProvider(routeId, providerId, mediaType) {
  if (providerId === PROVIDER_ID.LOCAL) {
    if (mediaType === API_MEDIA_TYPE.IMAGE) {
      return LOCAL_ENGINE_DEFAULT_MODEL_ID;
    }
    return defaultModelIdFor(providerId, mediaType) ?? null;
  }

  const defaultId = defaultModelIdFor(providerId, mediaType);
  if (defaultId && modelMatchesRoute(routeId, providerId, { id: defaultId })) {
    return defaultId;
  }

  const models = defaultModelsFor(providerId, mediaType) ?? [];
  const compatible = models.find((model) =>
    modelMatchesRoute(routeId, providerId, model),
  );
  if (compatible?.id) return compatible.id;
  return defaultId ?? null;
}

function normalizeListedModels(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.models)) return result.models;
  return [];
}

function resolveManagedLocalLauncher(mediaType) {
  const storedKind = getSetting(LOCAL_BACKEND_KIND_KEY);
  const candidateKinds =
    mediaType === API_MEDIA_TYPE.MODEL_3D
      ? storedKind === LOCAL_BACKEND_KIND.HUNYUAN3D
        ? [LOCAL_BACKEND_KIND.HUNYUAN3D, LOCAL_BACKEND_KIND.VOO_ENGINE]
        : [LOCAL_BACKEND_KIND.VOO_ENGINE, LOCAL_BACKEND_KIND.HUNYUAN3D]
      : [LOCAL_BACKEND_KIND.VOO_ENGINE];

  for (const kind of candidateKinds) {
    const backend = resolveLocalBackend(kind);
    if (!backend?.lifecycle) continue;
    const launcher = backendLauncher(backend);
    if (launcher) return launcher;
  }
  return null;
}

async function resolveStartableManagedLocalModel(
  routeId,
  mediaType,
  preferredModelId,
) {
  const launcher = resolveManagedLocalLauncher(mediaType);
  if (!launcher) return null;

  const status = statusValue(await launcher.status().catch(() => null));
  if (!status) return null;

  if (preferredModelId) {
    const preferredEntry = Array.isArray(status.models)
      ? (status.models.find((model) => model?.id === preferredModelId) ?? null)
      : { id: preferredModelId };
    if (
      preferredEntry &&
      modelMatchesRoute(routeId, PROVIDER_ID.LOCAL, preferredEntry) &&
      statusAllowsStart(status, preferredModelId)
    ) {
      return preferredModelId;
    }
  }

  if (Array.isArray(status.models)) {
    const installedCompatible = status.models.find(
      (model) =>
        model?.installed === true &&
        model?.id &&
        modelMatchesRoute(routeId, PROVIDER_ID.LOCAL, model) &&
        statusAllowsStart(status, model.id),
    );
    if (installedCompatible?.id) return installedCompatible.id;
    return null;
  }

  const fallbackId = defaultModelForProvider(
    routeId,
    PROVIDER_ID.LOCAL,
    mediaType,
  );
  if (
    fallbackId &&
    modelMatchesRoute(routeId, PROVIDER_ID.LOCAL, { id: fallbackId }) &&
    statusAllowsStart(status, fallbackId)
  ) {
    return fallbackId;
  }
  return null;
}

async function resolveLocalCandidate(routeId, mediaType, preferredModelId) {
  const config = await getProviderConfig({
    providerId: PROVIDER_ID.LOCAL,
    mediaType,
  }).catch(() => ({ configured: false }));

  if (config?.configured) {
    const listed = normalizeListedModels(
      await listProviderModels({
        providerId: PROVIDER_ID.LOCAL,
        mediaType,
      }).catch(() => []),
    );

    if (listed.length > 0) {
      const compatible = listed.filter((model) =>
        modelMatchesRoute(routeId, PROVIDER_ID.LOCAL, model),
      );
      if (
        preferredModelId &&
        compatible.some((model) => model?.id === preferredModelId)
      ) {
        return { providerId: PROVIDER_ID.LOCAL, modelId: preferredModelId };
      }
      if (compatible.length > 0 && compatible[0]?.id) {
        return { providerId: PROVIDER_ID.LOCAL, modelId: compatible[0].id };
      }
      // Engine is running with a model that cannot satisfy this route; check if
      // the desktop launcher has a compatible installed checkpoint to switch to.
      const switchable = await resolveStartableManagedLocalModel(
        routeId,
        mediaType,
        preferredModelId,
      );
      return switchable
        ? { providerId: PROVIDER_ID.LOCAL, modelId: switchable }
        : null;
    }

    const fallbackModelId =
      preferredModelId &&
      modelMatchesRoute(routeId, PROVIDER_ID.LOCAL, { id: preferredModelId })
        ? preferredModelId
        : defaultModelForProvider(routeId, PROVIDER_ID.LOCAL, mediaType);
    return { providerId: PROVIDER_ID.LOCAL, modelId: fallbackModelId };
  }

  // Local engine is stopped: include it only when the managed desktop runtime
  // and a compatible checkpoint are already installed on disk and startable.
  const startableModelId = await resolveStartableManagedLocalModel(
    routeId,
    mediaType,
    preferredModelId,
  );
  if (!startableModelId) return null;
  return { providerId: PROVIDER_ID.LOCAL, modelId: startableModelId };
}

async function resolveCloudCandidate(
  routeId,
  mediaType,
  providerId,
  preferredModelId,
) {
  const config = await getProviderConfig({ providerId, mediaType }).catch(
    () => ({ configured: false }),
  );
  if (!config?.configured) return null;

  let modelId = null;
  if (preferredModelId && typeof preferredModelId === "string") {
    const trimmed = preferredModelId.trim();
    if (
      trimmed &&
      (modelMatchesRoute(routeId, providerId, { id: trimmed }) ||
        isCustomProviderId(providerId))
    ) {
      modelId = trimmed;
    }
  }
  if (!modelId) {
    modelId = defaultModelForProvider(routeId, providerId, mediaType);
  }
  return { providerId, modelId };
}

async function resolveProviderCandidate(
  routeId,
  mediaType,
  providerId,
  preferredModelId = null,
) {
  if (!isExecutableApiProvider(providerId, mediaType)) return null;
  if (providerId === PROVIDER_ID.LOCAL) {
    return resolveLocalCandidate(routeId, mediaType, preferredModelId);
  }
  return resolveCloudCandidate(
    routeId,
    mediaType,
    providerId,
    preferredModelId,
  );
}

function buildAutoProviderSpecs(routeId, definition) {
  const { mediaType, providers = [] } = definition;
  const specs = [];
  const seen = new Set();
  const pushSpec = (providerId, preferredModelId = null) => {
    if (!providerId || seen.has(providerId)) return;
    if (!isExecutableApiProvider(providerId, mediaType)) return;
    seen.add(providerId);
    specs.push({ providerId, preferredModelId });
  };

  // Respect the user's Models-tab image/video provider/model choice as top preference
  // when no explicit per-route lock is stored in voo.modelRoutes.
  if (mediaType === API_MEDIA_TYPE.IMAGE || mediaType === API_MEDIA_TYPE.VIDEO) {
    const agentProviderId = getSetting(
      mediaType === API_MEDIA_TYPE.VIDEO
        ? AGENT_SETTING.VIDEO_PROVIDER_ID
        : AGENT_SETTING.IMAGE_PROVIDER_ID,
    );
    const agentModelId = getSetting(
      mediaType === API_MEDIA_TYPE.VIDEO
        ? AGENT_SETTING.VIDEO_MODEL_ID
        : AGENT_SETTING.IMAGE_MODEL_ID,
    );
    if (
      agentProviderId &&
      agentProviderId !== AUTOMATIC_MODEL_ROUTE &&
      (providers.includes(agentProviderId) ||
        isCustomProviderId(agentProviderId))
    ) {
      pushSpec(agentProviderId, agentModelId || null);
    }
  }

  let orderedDefaults = providers.filter((providerId) =>
    isExecutableApiProvider(providerId, mediaType),
  );

  // On low-tier hardware, undecided image routes prefer cloud providers ahead
  // of local inference while still allowing local as a final fallback if up.
  if (
    performanceTierGovernsRoute(routeId) &&
    getPerformanceTier().tier === PERFORMANCE_TIER.LOW
  ) {
    const cloudFirst = orderedDefaults
      .filter((id) => id !== PROVIDER_ID.LOCAL)
      .sort((a, b) => {
        if (a === DEFAULT_PROVIDER_ID) return -1;
        if (b === DEFAULT_PROVIDER_ID) return 1;
        return 0;
      });
    const localOnly = orderedDefaults.filter((id) => id === PROVIDER_ID.LOCAL);
    orderedDefaults = [...cloudFirst, ...localOnly];
  }

  for (const providerId of orderedDefaults) {
    pushSpec(providerId, null);
  }

  // Include configured DashScope-compatible custom gateways as fallback options.
  try {
    const customProviders = getStoredCustomProviders();
    if (Array.isArray(customProviders)) {
      for (const custom of customProviders) {
        if (custom?.id && isDashscopeCustomDef(custom)) {
          pushSpec(custom.id, custom.models?.[0]?.id ?? null);
        }
      }
    }
  } catch {
    // Ignore storage read errors when enumerating custom providers.
  }

  return specs;
}

export function performanceTierGovernsRoute(routeId) {
  if (!routeId) return false;
  if (PERFORMANCE_TIER_ROUTE_IDS.includes(routeId)) return true;
  const definition = modelRouteDefinition(routeId);
  return Boolean(
    definition?.inherits &&
      PERFORMANCE_TIER_ROUTE_IDS.includes(definition.inherits),
  );
}

export function resolveModelRoute(intent) {
  if (!intent || typeof intent !== "string") return null;
  const normalized = intent.trim().toLowerCase();
  const routeId = MODEL_ROUTE_DEFINITIONS[intent]
    ? intent
    : (INTENT_TO_ROUTE_ID[normalized] ?? null);
  if (!routeId) return null;
  const definition = modelRouteDefinition(routeId);
  if (!definition) return null;
  return {
    routeId,
    ...definition,
    selection: getModelRouteSelection(routeId),
  };
}

export function resolveProviderForRoute(route) {
  if (!route) return null;
  if (typeof route === "string") {
    return getModelRouteSelection(route)?.providerId ?? null;
  }
  return (
    route.providerId ??
    route.selection?.providerId ??
    (route.routeId
      ? (getModelRouteSelection(route.routeId)?.providerId ?? null)
      : null)
  );
}

export async function resolveCanvasModelRouteCandidates(
  routeId,
  storedRoutes,
  options = {},
) {
  const definition = modelRouteDefinition(routeId);
  if (!definition) return [];

  const { mediaType } = definition;
  const routes =
    storedRoutes && typeof storedRoutes === "object"
      ? storedRoutes
      : await getStoredModelRoutesAsync();

  const lockedProviderId =
    options?.lockedProviderId &&
    options.lockedProviderId !== AUTOMATIC_MODEL_ROUTE
      ? options.lockedProviderId
      : null;

  if (lockedProviderId) {
    const explicitSelection = routeSelectionFrom(routes, routeId);
    const agentProviderId =
      mediaType === API_MEDIA_TYPE.IMAGE
        ? getSetting(AGENT_SETTING.IMAGE_PROVIDER_ID)
        : null;
    const preferredModelId =
      options?.modelId ??
      (explicitSelection?.providerId === lockedProviderId
        ? explicitSelection.modelId
        : null) ??
      (agentProviderId === lockedProviderId
        ? getSetting(AGENT_SETTING.IMAGE_MODEL_ID)
        : null);
    const candidate = await resolveProviderCandidate(
      routeId,
      mediaType,
      lockedProviderId,
      preferredModelId,
    );
    return candidate ? [candidate] : [];
  }

  // An explicit per-route choice in voo.modelRoutes locks the chain to that
  // provider instead of silently substituting a different provider.
  if (hasExplicitModelRoute(routeId, routes)) {
    const selection = routeSelectionFrom(routes, routeId);
    if (!selection?.providerId) return [];
    const candidate = await resolveProviderCandidate(
      routeId,
      mediaType,
      selection.providerId,
      selection.modelId ?? null,
    );
    return candidate ? [candidate] : [];
  }

  // A local-only choice in the Models tab is just as explicit: never append a
  // cloud provider behind it. A missing or failing local engine is reported as
  // an empty chain (the action then says what to fix), not retried on a paid
  // provider the user did not pick.
  const agentMediaProviderId =
    mediaType === API_MEDIA_TYPE.IMAGE
      ? getSetting(AGENT_SETTING.IMAGE_PROVIDER_ID)
      : mediaType === API_MEDIA_TYPE.VIDEO
        ? getSetting(AGENT_SETTING.VIDEO_PROVIDER_ID)
        : null;
  if (agentMediaProviderId === PROVIDER_ID.LOCAL) {
    const agentModelId =
      mediaType === API_MEDIA_TYPE.IMAGE
        ? getSetting(AGENT_SETTING.IMAGE_MODEL_ID)
        : getSetting(AGENT_SETTING.VIDEO_MODEL_ID);
    const candidate = await resolveProviderCandidate(
      routeId,
      mediaType,
      PROVIDER_ID.LOCAL,
      agentModelId || null,
    );
    return candidate ? [candidate] : [];
  }

  const specs = buildAutoProviderSpecs(routeId, definition);
  const resolved = await Promise.all(
    specs.map((spec) =>
      resolveProviderCandidate(
        routeId,
        mediaType,
        spec.providerId,
        spec.preferredModelId,
      ),
    ),
  );
  return resolved.filter(Boolean);
}

export async function resolveCanvasModelRouteFallbackChain(
  routeId,
  options = {},
) {
  const candidates = await resolveCanvasModelRouteCandidates(
    routeId,
    options?.storedRoutes,
    options,
  );
  if (candidates.length === 0) return [];
  return planFallbackChain(candidates, {
    lockedProviderId: options?.lockedProviderId,
    maxAttempts: options?.maxAttempts,
  });
}

export async function resolveCanvasModelRoute(routeId, fallback = null) {
  const chain = await resolveCanvasModelRouteFallbackChain(routeId);
  return chain[0] ?? fallback;
}
