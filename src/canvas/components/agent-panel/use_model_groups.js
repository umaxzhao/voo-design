import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CLI_TRANSPORT } from "../../../shared/cli-agents.js";
import { API_MEDIA_TYPE, PROVIDERS, PROVIDER_ID } from "../../../shared/providers.js";
import { PROVIDER_MODELS_KEY, providerModelList } from "../../../shared/provider_models.js";
import { getSetting, onSettingChange } from "../../../shared/settings.js";
import {
  LIGHTWEIGHT_WEB_PLATFORM,
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
  hasLightweightVooCloud,
} from "../onboarding/onboarding_state.js";
import {
  DEFAULT_FALLBACK_CLOUD_MODELS,
  fetchCloudModelsCatalog,
  loadRecentCachedCloudCatalog,
} from "../../../shared/cloud_models_catalog.js";
import { VOO_CLOUD_DEFAULT_AGENT_MODEL } from "../onboarding/account_defaults.js";
import { useUserStore } from "../../store/user_store.js";
import { useProviderConfigs } from "../../use_provider_state.js";
import { cliTransport, getLocalCliBridge } from "./local_cli_bridge.js";
import { useLocalService } from "./use_local_service.js";
import { availableModelGroups } from "./model_catalog.js";
import { useLocalLlmCandidates } from "./use_local_llm_candidates.js";
import {
  modelCatalogRevision,
  refreshModelCatalog,
  subscribeModelCatalog,
} from "./model_discovery.js";

const DISABLED_CLI_AGENTS_KEY = "voo.disabledCliAgents";
const NON_API_CLOUD_IDS = new Set([
  PROVIDER_ID.LOCAL,
  PROVIDER_ID.CLI,
  PROVIDER_ID.TRIPO_WEB,
]);

/** Both pickers share one capability-filtered catalog and discovery lifecycle. */
export function useModelGroups() {
  const service = useLocalService();
  const localLlmCandidates = useLocalLlmCandidates();
  const { configs: providerConfigs } = useProviderConfigs();
  const isVooCloudSignedIn = useUserStore((state) => Boolean(state.user?.isLoggedIn));
  const [onboardingMode, setOnboardingMode] = useState(
    () => getSetting(ONBOARDING_MODE_KEY, null),
  );
  const [lightweightPlatform, setLightweightPlatform] = useState(
    () => getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, LIGHTWEIGHT_WEB_PLATFORM.GEMINI),
  );
  useEffect(() => {
    const offMode = onSettingChange(ONBOARDING_MODE_KEY, () => {
      setOnboardingMode(getSetting(ONBOARDING_MODE_KEY, null));
    });
    const offPlatform = onSettingChange(LIGHTWEIGHT_WEB_PLATFORM_KEY, () => {
      setLightweightPlatform(
        getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, LIGHTWEIGHT_WEB_PLATFORM.GEMINI),
      );
    });
    return () => {
      offMode?.();
      offPlatform?.();
    };
  }, []);
  const [cloudItems, setCloudItems] = useState(
    () => loadRecentCachedCloudCatalog()?.items ?? DEFAULT_FALLBACK_CLOUD_MODELS,
  );
  useSyncExternalStore(
    subscribeModelCatalog,
    modelCatalogRevision,
    modelCatalogRevision,
  );
  useEffect(() => {
    if (!isVooCloudSignedIn) return undefined;
    let active = true;
    void fetchCloudModelsCatalog().then((res) => {
      if (active && Array.isArray(res?.items) && res.items.length > 0) {
        setCloudItems(res.items);
      }
    });
    return () => {
      active = false;
    };
  }, [isVooCloudSignedIn]);
  useEffect(() => {
    const refresh = () => {
      if (cliTransport() !== CLI_TRANSPORT.RUNNABLE) return;
      void refreshModelCatalog(getLocalCliBridge()).then((errors) => {
        for (const { cliId, error } of errors)
          console.warn("Model catalog:", cliId, error);
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [service.available, service.native]);

  return useMemo(() => {
    const disabled = new Set(getSetting(DISABLED_CLI_AGENTS_KEY, []) || []);
    const preferCloudOnly =
      isVooCloudSignedIn && !service.native && !service.available;
    const groupsWithLocalFit = localLlmCandidates
      ? availableModelGroups().map((group) => {
          if (group.cliId !== "local") return group;
          const byId = new Map(
            (localLlmCandidates.candidates || []).map((item) => [item.modelId, item]),
          );
          return {
            ...group,
            models: group.models.map((model) => {
              const candidate = byId.get(String(model.id).replace(/^local::/, ""));
              return candidate
                ? {
                    ...model,
                    localFit: {
                      ...candidate,
                      totalMemoryBytes: localLlmCandidates.totalMemoryBytes,
                    },
                    localPlannedModelId: localLlmCandidates.plannedModelId,
                  }
                : model;
            }),
          };
        })
      : availableModelGroups();
    const baseGroups = groupsWithLocalFit.filter((group) => {
      if (group.cliId && disabled.has(group.cliId)) return false;
      if (preferCloudOnly && group.cliId === PROVIDER_ID.LOCAL) return false;
      return (
        !["claude", "codex", "antigravity"].includes(group.cliId) ||
        service.native ||
        (service.available && service.statuses?.[group.cliId]?.installed === true)
      );
    });

    const catalog = getSetting(PROVIDER_MODELS_KEY) ?? {};
    const existingIds = new Set(baseGroups.map((g) => g.cliId));
    const configuredCloudGroups = [];
    for (const provider of PROVIDERS) {
      if (NON_API_CLOUD_IDS.has(provider.id)) continue;
      if (existingIds.has(provider.id)) continue;
      if (!providerConfigs?.[provider.id]) continue;
      const models = providerModelList(catalog, provider.id, API_MEDIA_TYPE.TEXT);
      if (models.length === 0) continue;
      configuredCloudGroups.push({
        cliId: provider.id,
        name: provider.id.charAt(0).toUpperCase() + provider.id.slice(1),
        models: models.map((model) => ({
          id: `${provider.id}::${model.id}`,
          label: model.label || model.id,
        })),
      });
    }

    const trialModel = {
      id: VOO_CLOUD_DEFAULT_AGENT_MODEL,
      label: "Test Model",
    };
    const signedInTextModels = isVooCloudSignedIn
      ? (cloudItems || []).filter(
          (item) => item?.kind === "text" && item?.id && item.id !== "voo-trial",
        )
      : [];
    const vooCloudGroups = [
      {
        cliId: PROVIDER_ID.CREDITS,
        name: "VOO Cloud",
        models: [
          trialModel,
          ...signedInTextModels.map((item) => ({
            id: `${PROVIDER_ID.CREDITS}::${item.id}`,
            label: item.label || item.id,
          })),
        ],
      },
    ];

    const isLightweightVooCloud =
      isVooCloudSignedIn &&
      onboardingMode === ONBOARDING_MODE.LIGHTWEIGHT &&
      hasLightweightVooCloud(lightweightPlatform);
    if (isLightweightVooCloud && vooCloudGroups.length > 0) {
      return vooCloudGroups;
    }

    return [...vooCloudGroups, ...baseGroups, ...configuredCloudGroups];
  }, [cloudItems, isVooCloudSignedIn, lightweightPlatform, localLlmCandidates, onboardingMode, providerConfigs, service.available, service.native, service.statuses]);
}
