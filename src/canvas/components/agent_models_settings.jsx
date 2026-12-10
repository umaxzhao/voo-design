import PropTypes from "prop-types";
import { useEffect, useMemo, useState } from "react";
import { Cpu } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { useProviderConfigs } from "../use_provider_state.js";
import { getSettingAsync, onSettingChange, setSetting } from "../../shared/settings.js";
import { DEFAULT_AGENT_MODEL } from "../../shared/agent-defaults.js";
import {
  DEFAULT_FALLBACK_CLOUD_MODELS,
  fetchCloudModelsCatalog,
  loadRecentCachedCloudCatalog,
} from "../../shared/cloud_models_catalog.js";
import { useUserStore } from "../store/user_store.js";
import {
  PROVIDER_MODELS_KEY,
  providerModelList,
} from "../../shared/provider_models.js";
import {
  API_MEDIA_TYPE,
  DEFAULT_PROVIDER_ID,
  LOCAL_ENGINE_DEFAULT_MODEL_ID,
  PROVIDERS,
  PROVIDER_ID,
} from "../../shared/providers.js";
import { getStoredCustomProviders } from "../../shared/custom_providers.js";
import { AGENT_SETTING } from "../agent/agent-settings.js";
import { getActiveBotModel, setActiveBotModel } from "../agent/agent-model-selection.js";
import { useModelGroups } from "./agent-panel/use_model_groups.js";
import { useLocalService } from "./agent-panel/use_local_service.js";
import {
  VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID,
  VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID,
} from "./onboarding/account_defaults.js";
import {
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
  hasLightweightVooCloud,
} from "./onboarding/onboarding_state.js";
import SettingsSection from "./settings_section.jsx";
import SettingsRow from "./settings_row.jsx";
import FlatSelect from "./flat_select.jsx";
import { ProviderLogo } from "./provider_icons.jsx";
import { SELECT_TRIGGER_CLASS, readSetting } from "./agent_settings_shared.js";

const VALUE_SEP = "::";
const LOCAL_HY3D_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}hy3d-swift`;
const LOCAL_HY3D_CUDA_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}hunyuan3d-2.1-cuda`;
const LOCAL_TRELLIS_3D_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}trellis-3d`;
const TRIPO_3D_VALUE = `tripo${VALUE_SEP}tripo-v2.5`;
const LOCAL_QWEN_IMAGE_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}${LOCAL_ENGINE_DEFAULT_MODEL_ID}`;
const LOCAL_FLUX2_IMAGE_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}flux2-klein-4b-q4`;
const LOCAL_FLUX_SCHNELL_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}flux1-schnell-q4`;
const LOCAL_WAN_VIDEO_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}wan22-ti2v-5b-q2`;
const LOCAL_LTX_VIDEO_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}ltx-video-2b`;
const LOCAL_MINIMAX_VIDEO_VALUE = `${PROVIDER_ID.LOCAL}${VALUE_SEP}minimax-h3-pruned-q4`;

function encodeModelChoice(providerId, modelId) {
  if (!providerId || !modelId) return "";
  return `${providerId}${VALUE_SEP}${modelId}`;
}

function decodeModelChoice(raw) {
  if (!raw || typeof raw !== "string") return { providerId: "", modelId: "" };
  const sep = raw.indexOf(VALUE_SEP);
  if (sep === -1) return { providerId: "", modelId: "" };
  return {
    providerId: raw.slice(0, sep),
    modelId: raw.slice(sep + VALUE_SEP.length),
  };
}

/**
 * Primary Agent model picker: combines available local CLI models
 * (Antigravity / Claude Code / Codex) and configured cloud text models.
 */
function AgentPrimaryModelPicker({ configuredProviders, catalog }) {
  const { t } = useI18n();
  const cliGroups = useModelGroups();
  const [selectedModel, setSelectedModel] = useState(
    () => getActiveBotModel() || DEFAULT_AGENT_MODEL,
  );
  useEffect(() => {
    const sync = () => setSelectedModel(getActiveBotModel() || DEFAULT_AGENT_MODEL);
    sync();
    const offModel = onSettingChange(AGENT_SETTING.MODEL, sync);
    const offByBot = onSettingChange(AGENT_SETTING.MODEL_BY_BOT, sync);
    return () => {
      offModel();
      offByBot();
    };
  }, []);

  const options = useMemo(() => {
    const items = [];
    const seen = new Set();

    const configuredIds = new Set(configuredProviders.map((entry) => entry.id));

    // 1. Local CLI agent models & built-in catalog groups
    for (const group of cliGroups) {
      if (group.cliId && configuredIds.has(group.cliId)) continue;
      const groupMeta = {
        id: `cli-${group.cliId || group.label || group.name}`,
        label: group.label || group.name,
      };
      for (const model of group.models ?? []) {
        if (!model?.id || seen.has(model.id)) continue;
        seen.add(model.id);
        items.push({
          value: model.id,
          label: model.label || model.id,
          group: groupMeta,
        });
      }
    }

    // 2. Configured cloud API text/LLM models
    for (const entry of configuredProviders) {
      const models = providerModelList(catalog, entry.id, API_MEDIA_TYPE.TEXT);
      if (models.length === 0) continue;
      const groupMeta = {
        id: `cloud-${entry.id}`,
        label: entry.label,
        icon: <ProviderLogo providerId={entry.id} size={13} />,
      };
      for (const model of models) {
        const value = encodeModelChoice(entry.id, model.id);
        if (seen.has(value)) continue;
        seen.add(value);
        items.push({
          value,
          label: model.label || model.id,
          hint: entry.label,
          group: groupMeta,
        });
      }
    }

    return items;
  }, [catalog, cliGroups, configuredProviders]);

  const handleSelect = (nextValue) => {
    setSelectedModel(nextValue);
    void setActiveBotModel(nextValue);
    const decoded = decodeModelChoice(nextValue);
    if (decoded.providerId && decoded.modelId) {
      setSetting(AGENT_SETTING.LLM_PROVIDER_ID, decoded.providerId);
      setSetting(AGENT_SETTING.LLM_MODEL_ID, decoded.modelId);
    }
  };

  return (
    <SettingsRow
      label={t("settings.assistant.agentModel")}
      hint={t("settings.assistant.agentModelHint")}
    >
      <div className="w-full sm:w-64" data-testid="settings-agent-model-picker">
        <FlatSelect
          label={t("settings.assistant.agentModel")}
          value={selectedModel}
          onChange={handleSelect}
          options={options}
          disabled={options.length === 0}
          placeholder={t("settings.assistant.selectModelUnified")}
          className="w-full"
          triggerClassName={SELECT_TRIGGER_CLASS}
          widthClass="w-full"
        />
      </div>
    </SettingsRow>
  );
}

AgentPrimaryModelPicker.propTypes = {
  configuredProviders: PropTypes.array.isRequired,
  catalog: PropTypes.object.isRequired,
};

/**
 * Unified single-dropdown model picker grouped by provider for Image / 3D models.
 */
function UnifiedMediaModelPicker({
  label,
  hint,
  mediaType,
  providerKey,
  modelKey,
  configuredProviders,
  catalog,
  extraOptions = [],
  defaultValue = "",
  testId,
}) {
  const { t } = useI18n();
  const [providerId, setProviderId] = useState(() =>
    readSetting(providerKey, ""),
  );
  const [modelId, setModelId] = useState(() => readSetting(modelKey, ""));

  useEffect(() => {
    const unsubProvider = onSettingChange(providerKey, () => {
      setProviderId(readSetting(providerKey, ""));
    });
    const unsubModel = onSettingChange(modelKey, () => {
      setModelId(readSetting(modelKey, ""));
    });
    return () => {
      unsubProvider?.();
      unsubModel?.();
    };
  }, [providerKey, modelKey]);

  const options = useMemo(() => {
    const items = [...extraOptions];
    for (const entry of configuredProviders) {
      const models = providerModelList(catalog, entry.id, mediaType);
      if (models.length === 0) continue;
      const group = {
        id: entry.id,
        label: entry.label,
        icon: <ProviderLogo providerId={entry.id} size={13} />,
      };
      for (const model of models) {
        items.push({
          value: encodeModelChoice(entry.id, model.id),
          label: model.label || model.id,
          hint: entry.label,
          group,
        });
      }
    }
    return items;
  }, [catalog, configuredProviders, extraOptions, mediaType]);

  const currentValue = encodeModelChoice(providerId, modelId) || defaultValue;

  const handleSelect = (encoded) => {
    const next = decodeModelChoice(encoded);
    setProviderId(next.providerId);
    setModelId(next.modelId);
    setSetting(providerKey, next.providerId);
    setSetting(modelKey, next.modelId);
  };

  const placeholder =
    options.length === 0
      ? configuredProviders.length === 0
        ? t("settings.assistant.noConfiguredModels")
        : t("settings.assistant.noModels")
      : t("settings.assistant.selectModelUnified");

  return (
    <SettingsRow label={label} hint={hint}>
      <div className="w-full sm:w-64" data-testid={testId}>
        <FlatSelect
          label={label}
          value={currentValue}
          onChange={handleSelect}
          options={options}
          disabled={options.length === 0}
          placeholder={placeholder}
          className="w-full"
          triggerClassName={SELECT_TRIGGER_CLASS}
          widthClass="w-full"
        />
      </div>
    </SettingsRow>
  );
}

UnifiedMediaModelPicker.propTypes = {
  label: PropTypes.string.isRequired,
  hint: PropTypes.string,
  mediaType: PropTypes.string.isRequired,
  providerKey: PropTypes.string.isRequired,
  modelKey: PropTypes.string.isRequired,
  configuredProviders: PropTypes.array.isRequired,
  catalog: PropTypes.object.isRequired,
  extraOptions: PropTypes.array,
  defaultValue: PropTypes.string,
  testId: PropTypes.string,
};

/**
 * The Models tab in priority order:
 * 1. Agent model (primary reasoning / canvas authoring model)
 * 2. Image model (generation / repaint / variations)
 * 3. 3D model (local Hunyuan3D Swift + cloud 3D providers)
 */
export default function AgentModelsSettings({ onOpenProviders }) {
  const { t } = useI18n();
  const { configs } = useProviderConfigs();
  const localService = useLocalService();
  const isVooCloudSignedIn = useUserStore((state) => Boolean(state.user?.isLoggedIn));
  const isVooCloudMode =
    isVooCloudSignedIn &&
    ((readSetting(ONBOARDING_MODE_KEY, "") === ONBOARDING_MODE.LIGHTWEIGHT &&
      hasLightweightVooCloud(readSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, ""))) ||
      (!localService.native && !localService.available));
  const [cloudItems, setCloudItems] = useState(
    () => loadRecentCachedCloudCatalog()?.items ?? DEFAULT_FALLBACK_CLOUD_MODELS,
  );
  const [catalog, setCatalog] = useState({});
  const [customProviders, setCustomProviders] = useState(
    getStoredCustomProviders,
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

  const configuredProviders = useMemo(() => {
    const configuredIds = Object.keys(configs).filter((id) =>
      Boolean(configs[id]?.configured || configs[id]),
    );
    const builtIns = PROVIDERS.filter((entry) =>
      configuredIds.includes(entry.id),
    ).map((entry) => ({ id: entry.id, label: entry.label }));
    const customs = customProviders
      .filter((cp) => configuredIds.includes(cp.id))
      .map((cp) => ({ id: cp.id, label: cp.name || cp.label || cp.id }));
    return [...builtIns, ...customs];
  }, [configs, customProviders]);

  const cloudImageOptions = useMemo(() => {
    if (!isVooCloudSignedIn) return [];
    const group = {
      id: "voo-cloud-image",
      label: "VOO Cloud",
      icon: <ProviderLogo providerId={PROVIDER_ID.CREDITS} size={13} />,
    };
    return (cloudItems || [])
      .filter((item) => item?.kind === "image" && item?.id)
      .map((item) => ({
        value: encodeModelChoice(DEFAULT_PROVIDER_ID, item.id),
        label: item.label || item.id,
        hint: "VOO Cloud",
        group,
      }));
  }, [cloudItems, isVooCloudSignedIn]);

  const cloudVideoOptions = useMemo(() => {
    if (!isVooCloudSignedIn) return [];
    const group = {
      id: "voo-cloud-video",
      label: "VOO Cloud",
      icon: <ProviderLogo providerId={PROVIDER_ID.CREDITS} size={13} />,
    };
    return (cloudItems || [])
      .filter((item) => item?.kind === "video" && item?.id)
      .map((item) => ({
        value: encodeModelChoice(DEFAULT_PROVIDER_ID, item.id),
        label: item.label || item.id,
        hint: "VOO Cloud",
        group,
      }));
  }, [cloudItems, isVooCloudSignedIn]);

  const localImageOptions = useMemo(() => {
    const group = {
      id: "local-image",
      label: t("settings.assistant.localImageGroup"),
      icon: <Cpu size={13} strokeWidth={1.5} className="shrink-0" />,
    };
    return [
      {
        value: LOCAL_QWEN_IMAGE_VALUE,
        label: t("settings.assistant.localImageQwen"),
        group,
      },
      {
        value: LOCAL_FLUX2_IMAGE_VALUE,
        label: t("settings.assistant.localImageFlux2"),
        group,
      },
      {
        value: LOCAL_FLUX_SCHNELL_VALUE,
        label: t("settings.assistant.localImageFluxSchnell"),
        group,
      },
    ];
  }, [t]);

  const localVideoOptions = useMemo(() => {
    const group = {
      id: "local-video",
      label: t("settings.assistant.localVideoGroup"),
      icon: <Cpu size={13} strokeWidth={1.5} className="shrink-0" />,
    };
    return [
      {
        value: LOCAL_LTX_VIDEO_VALUE,
        label: t("settings.assistant.localVideoLtx"),
        group,
      },
      {
        value: LOCAL_MINIMAX_VIDEO_VALUE,
        label: t("settings.assistant.localVideoMinimax"),
        group,
      },
      {
        value: LOCAL_WAN_VIDEO_VALUE,
        label: t("settings.assistant.localVideoWan"),
        group,
      },
    ];
  }, [t]);

  const isWindows =
    typeof navigator !== "undefined" && /win/i.test(navigator.platform || navigator.userAgent || "");

  const local3dOptions = useMemo(() => {
    const group = {
      id: "local-3d",
      label: t("settings.assistant.local3dGroup"),
      icon: <Cpu size={13} strokeWidth={1.5} className="shrink-0" />,
    };
    return [
      {
        value: LOCAL_HY3D_VALUE,
        label: t("settings.assistant.local3dHy3d"),
        group,
      },
      {
        value: LOCAL_HY3D_CUDA_VALUE,
        label: t("settings.assistant.local3dHy3dCuda"),
        group,
      },
      {
        value: LOCAL_TRELLIS_3D_VALUE,
        label: t("settings.assistant.local3dTrellis"),
        group,
      },
      {
        value: TRIPO_3D_VALUE,
        label: t("settings.assistant.local3dTripo"),
        group,
      },
    ];
  }, [t]);

  useEffect(() => {
    let active = true;
    getSettingAsync(PROVIDER_MODELS_KEY).then((stored) => {
      if (active) setCatalog(stored ?? {});
    });
    const onCustomChange = () => {
      setCustomProviders(getStoredCustomProviders());
    };
    window.addEventListener("ciw-custom-providers-changed", onCustomChange);
    return () => {
      active = false;
      window.removeEventListener(
        "ciw-custom-providers-changed",
        onCustomChange,
      );
    };
  }, []);

  return (
    <SettingsSection
      title={t("settings.assistant.modelsTitle")}
      hint={t("settings.assistant.modelsHint")}
    >
      {configuredProviders.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3 py-2.5 text-xs text-neutral-400">
          <span>{t("settings.assistant.noProviders")}</span>
          <button
            type="button"
            onClick={onOpenProviders}
            className="rounded-lg bg-white/[0.1] px-2.5 py-1 text-[11px] font-medium text-neutral-100 outline-none transition-colors hover:bg-white/[0.16] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("settings.assistant.configureProviders")}
          </button>
        </div>
      ) : null}

      <AgentPrimaryModelPicker
        configuredProviders={configuredProviders}
        catalog={catalog}
      />

      <UnifiedMediaModelPicker
        label={t("settings.assistant.imageModel")}
        hint={t("settings.assistant.imageModelHint")}
        mediaType={API_MEDIA_TYPE.IMAGE}
        providerKey={AGENT_SETTING.IMAGE_PROVIDER_ID}
        modelKey={AGENT_SETTING.IMAGE_MODEL_ID}
        configuredProviders={configuredProviders}
        catalog={catalog}
        extraOptions={isVooCloudMode ? cloudImageOptions : [...cloudImageOptions, ...localImageOptions]}
        defaultValue={
          isVooCloudMode
            ? encodeModelChoice(DEFAULT_PROVIDER_ID, VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID)
            : LOCAL_QWEN_IMAGE_VALUE
        }
        testId="settings-image-model-picker"
      />

      <UnifiedMediaModelPicker
        label={t("settings.assistant.videoModel")}
        hint={t("settings.assistant.videoModelHint")}
        mediaType={API_MEDIA_TYPE.VIDEO}
        providerKey={AGENT_SETTING.VIDEO_PROVIDER_ID}
        modelKey={AGENT_SETTING.VIDEO_MODEL_ID}
        configuredProviders={configuredProviders}
        catalog={catalog}
        extraOptions={isVooCloudMode ? cloudVideoOptions : [...cloudVideoOptions, ...localVideoOptions]}
        defaultValue={
          isVooCloudMode
            ? encodeModelChoice(DEFAULT_PROVIDER_ID, VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID)
            : LOCAL_LTX_VIDEO_VALUE
        }
        testId="settings-video-model-picker"
      />

      <UnifiedMediaModelPicker
        label={t("settings.assistant.model3d")}
        hint={t("settings.assistant.model3dHint")}
        mediaType={API_MEDIA_TYPE.MODEL_3D}
        providerKey={AGENT_SETTING.MODEL_3D_PROVIDER_ID}
        modelKey={AGENT_SETTING.MODEL_3D_MODEL_ID}
        configuredProviders={configuredProviders}
        catalog={catalog}
        extraOptions={local3dOptions}
        defaultValue={isWindows ? LOCAL_HY3D_CUDA_VALUE : LOCAL_HY3D_VALUE}
        testId="settings-3d-model-picker"
      />
    </SettingsSection>
  );
}

AgentModelsSettings.propTypes = {
  /** Switches the drawer to the AI Providers tab. */
  onOpenProviders: PropTypes.func,
};
