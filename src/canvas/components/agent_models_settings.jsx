import PropTypes from "prop-types";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { useProviderConfigs } from "../use_provider_state.js";
import { getSettingAsync, setSetting } from "../../shared/settings.js";
import {
  PROVIDER_MODELS_KEY,
  providerModelList,
} from "../../shared/provider_models.js";
import { API_MEDIA_TYPE, PROVIDERS } from "../../shared/providers.js";
import { getStoredCustomProviders } from "../../shared/custom_providers.js";
import { AGENT_SETTING } from "../agent/agent-settings.js";
import SettingsSection from "./settings_section.jsx";
import SettingsRow from "./settings_row.jsx";
import FlatSelect from "./flat_select.jsx";
import { ProviderLogo } from "./provider_icons.jsx";
import { SELECT_TRIGGER_CLASS, readSetting } from "./agent_settings_shared.js";

const VALUE_SEP = "::";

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
 * Unified single-dropdown model picker grouped by configured provider.
 * Selecting one option saves both providerKey and modelKey in a single step.
 */
function UnifiedModelPicker({
  label,
  mediaType,
  providerKey,
  modelKey,
  configuredProviders,
  catalog,
  hint,
}) {
  const { t } = useI18n();
  const [providerId, setProviderId] = useState(() =>
    readSetting(providerKey, ""),
  );
  const [modelId, setModelId] = useState(() => readSetting(modelKey, ""));

  const options = useMemo(() => {
    const items = [];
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
  }, [catalog, configuredProviders, mediaType]);

  const currentValue = encodeModelChoice(providerId, modelId);

  const handleSelect = (encoded) => {
    const next = decodeModelChoice(encoded);
    setProviderId(next.providerId);
    setModelId(next.modelId);
    setSetting(providerKey, next.providerId);
    setSetting(modelKey, next.modelId);
  };

  const placeholder =
    configuredProviders.length === 0
      ? t("settings.assistant.noConfiguredModels")
      : options.length === 0
        ? t("settings.assistant.noModels")
        : t("settings.assistant.selectModelUnified");

  return (
    <SettingsRow label={label} hint={hint}>
      <div className="w-full sm:w-64">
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

UnifiedModelPicker.propTypes = {
  label: PropTypes.string.isRequired,
  mediaType: PropTypes.string.isRequired,
  providerKey: PropTypes.string.isRequired,
  modelKey: PropTypes.string.isRequired,
  configuredProviders: PropTypes.array.isRequired,
  catalog: PropTypes.object.isRequired,
  hint: PropTypes.string,
};

/** The Models tab: unified provider-grouped model pickers for image, text, and chat LLM. */
export default function AgentModelsSettings({ onOpenProviders }) {
  const { t } = useI18n();
  const { configs } = useProviderConfigs();
  const [catalog, setCatalog] = useState({});
  const [customProviders, setCustomProviders] = useState(
    getStoredCustomProviders,
  );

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

      <UnifiedModelPicker
        label={t("settings.assistant.imageModel")}
        mediaType={API_MEDIA_TYPE.IMAGE}
        providerKey={AGENT_SETTING.IMAGE_PROVIDER_ID}
        modelKey={AGENT_SETTING.IMAGE_MODEL_ID}
        configuredProviders={configuredProviders}
        catalog={catalog}
      />
      <UnifiedModelPicker
        label={t("settings.assistant.textModel")}
        mediaType={API_MEDIA_TYPE.TEXT}
        providerKey={AGENT_SETTING.TEXT_PROVIDER_ID}
        modelKey={AGENT_SETTING.TEXT_MODEL_ID}
        configuredProviders={configuredProviders}
        catalog={catalog}
      />
      <UnifiedModelPicker
        label={t("settings.assistant.llmModel")}
        mediaType={API_MEDIA_TYPE.TEXT}
        providerKey={AGENT_SETTING.LLM_PROVIDER_ID}
        modelKey={AGENT_SETTING.LLM_MODEL_ID}
        configuredProviders={configuredProviders}
        catalog={catalog}
        hint={t("settings.assistant.llmHint")}
      />
    </SettingsSection>
  );
}

AgentModelsSettings.propTypes = {
  /** Switches the drawer to the AI Providers tab. */
  onOpenProviders: PropTypes.func,
};
