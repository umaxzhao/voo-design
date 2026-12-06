import { useEffect, useMemo, useSyncExternalStore } from "react";
import { CLI_TRANSPORT } from "../../../shared/cli-agents.js";
import { API_MEDIA_TYPE, PROVIDERS, PROVIDER_ID } from "../../../shared/providers.js";
import { PROVIDER_MODELS_KEY, providerModelList } from "../../../shared/provider_models.js";
import { getSetting } from "../../../shared/settings.js";
import { useProviderConfigs } from "../../use_provider_state.js";
import { cliTransport, getLocalCliBridge } from "./local_cli_bridge.js";
import { useLocalService } from "./use_local_service.js";
import { availableModelGroups } from "./model_catalog.js";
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
  const { configs: providerConfigs } = useProviderConfigs();
  useSyncExternalStore(
    subscribeModelCatalog,
    modelCatalogRevision,
    modelCatalogRevision,
  );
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
    const baseGroups = availableModelGroups().filter((group) => {
      if (group.cliId && disabled.has(group.cliId)) return false;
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

    return [...baseGroups, ...configuredCloudGroups];
  }, [providerConfigs, service.available, service.native, service.statuses]);
}
