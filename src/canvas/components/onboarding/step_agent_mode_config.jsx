import PropTypes from "prop-types";
import { useState } from "react";
import { useI18n } from "../../use_i18n.js";
import { setSetting } from "../../../shared/settings.js";
import { AGENT_SETTING } from "../../agent/agent-settings.js";
import { customModelGroups } from "../../agent/custom-model-groups.js";
import { useUserStore } from "../../store/user_store.js";
import { CLOUD_PROVIDER_PRESETS, VOO_CLOUD_PROVIDER } from "./cloud_provider_presets.js";
import { visibleCloudProviderPresets } from "./agent_status_model.js";
import AgentCardGrid from "./agent_card_grid.jsx";
import CustomProviderInline from "./custom_provider_inline.jsx";
import VooCloudLoginInline from "./voo_cloud_login_inline.jsx";
import { useAgentDetection } from "./use_agent_detection.js";
import { applyAgentModel } from "./onboarding_agent_model.js";

const GUIDE_TEST_IDS = Object.freeze({
  grid: "onboarding-agent-grid",
  card: "onboarding-agent-option",
  status: "onboarding-agent-status",
});

export default function StepAgentModeConfig({
  selectedAgent,
  onSelectAgent,
  onOpenModelSettings,
}) {
  const { t } = useI18n();
  const detection = useAgentDetection(true);
  const [customModel, setCustomModel] = useState("");
  const [, setCustomVersion] = useState(0);
  const [vooCloudSignedIn, setVooCloudSignedIn] = useState(() =>
    Boolean(useUserStore.getState?.().user?.isLoggedIn),
  );

  const customGroups = customModelGroups();
  const cloudPreset = CLOUD_PROVIDER_PRESETS.find((preset) => preset.id === selectedAgent);
  const isVooCloud = selectedAgent === VOO_CLOUD_PROVIDER.id;
  const isApiProvider = !isVooCloud && (selectedAgent === "custom" || Boolean(cloudPreset));

  const cloudCards = [
    { ...VOO_CLOUD_PROVIDER, configured: vooCloudSignedIn },
    ...visibleCloudProviderPresets(CLOUD_PROVIDER_PRESETS, detection, customGroups).map(
      (preset) => ({
        ...preset,
        configured: customGroups.some(
          (group) => group.cliId === preset.customProviderId && group.models.length > 0,
        ),
      }),
    ),
  ];

  const selectCustomModel = (id) => {
    setCustomModel(id);
    setSetting(AGENT_SETTING.MODEL, id);
  };

  return (
    <div data-testid="onboarding-agent-mode-config" className="flex flex-col gap-3">
      <AgentCardGrid
        t={t}
        label={t("firstRun.provider.label")}
        selected={selectedAgent}
        detection={detection}
        showCliAgents={detection.showLocal}
        cloudProviders={cloudCards}
        customConfigured={customGroups.some((group) => group.models.length > 0)}
        testIds={GUIDE_TEST_IDS}
        layout="list"
        onSelect={(id) => {
          onSelectAgent(id);
          if (id === VOO_CLOUD_PROVIDER.id) return;
          const preset = CLOUD_PROVIDER_PRESETS.find((entry) => entry.id === id);
          if (preset) {
            const model = customGroups.find(
              (group) => group.cliId === preset.customProviderId,
            )?.models[0];
            if (model) selectCustomModel(model.id);
          } else if (id !== "custom") {
            setSetting("voo.agent.llmProvider", id);
            applyAgentModel(id);
          } else if (customModel) {
            setSetting(AGENT_SETTING.MODEL, customModel);
          }
        }}
      />

      {isVooCloud ? (
        <VooCloudLoginInline onSignedIn={() => setVooCloudSignedIn(true)} />
      ) : null}

      {isApiProvider ? (
        <CustomProviderInline
          key={selectedAgent}
          t={t}
          preset={cloudPreset ?? null}
          groups={
            cloudPreset
              ? customGroups.filter((group) => group.cliId === cloudPreset.customProviderId)
              : customGroups
          }
          selectedModel={customModel}
          onSelectModel={selectCustomModel}
          onConfigured={() => setCustomVersion((v) => v + 1)}
        />
      ) : null}

      {/* Cloud image / video / 3D models secondary entry */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/[0.04] px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-medium text-neutral-100">
            {t("onboardingGuide.agentMode.mediaSummary")}
          </span>
          <span className="text-[11px] text-neutral-400">
            {t("onboardingGuide.agentMode.mediaHint")}
          </span>
        </div>
        {onOpenModelSettings ? (
          <button
            type="button"
            data-testid="onboarding-open-cloud-models-btn"
            onClick={onOpenModelSettings}
            className="shrink-0 rounded-lg bg-white/[0.08] px-3 py-1.5 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-white/[0.14]"
          >
            {t("onboardingGuide.agentMode.openModelSettings")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

StepAgentModeConfig.propTypes = {
  selectedAgent: PropTypes.string.isRequired,
  onSelectAgent: PropTypes.func.isRequired,
  onOpenModelSettings: PropTypes.func,
};
