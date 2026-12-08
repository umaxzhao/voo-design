import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { getSetting, setSetting } from "../../shared/settings.js";
import { useI18n } from "../use_i18n.js";
import { setAgentEnabled } from "../use_editor_setting.js";
import AgentModelsSettings from "./agent_models_settings.jsx";
import StepModeSelect from "./onboarding/step_mode_select.jsx";
import StepLightweightConfig from "./onboarding/step_lightweight_config.jsx";
import StepAgentModeConfig from "./onboarding/step_agent_mode_config.jsx";
import StepLocalModeConfig from "./onboarding/step_local_mode_config.jsx";
import { applyAccountCloudDefaults } from "./onboarding/account_defaults.js";
import LazyModule from "./lazy_module.jsx";
import {
  LIGHTWEIGHT_WEB_PLATFORM,
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
  hasLightweightVooCloud,
} from "./onboarding/onboarding_state.js";

const loadSettingsLocalModels = () => import("./settings_local_models.jsx");

export const AI_MODEL_MODE_KEY = "voo.aiModelMode";
export const AI_ENABLED_MODES_KEY = "voo.aiEnabledModes";

const BUNDLED_PROBE_FILES = ["ben3-fp16.onnx", "u2netp.onnx", "rustorizer.wasm"];

/**
 * Resolves the default AI model mode for the current app edition:
 * - Full desktop build (with bundled local models) -> "local"
 * - Lite desktop / Web build (no bundled local models) -> "cloud"
 */
export function resolveDefaultAiModelMode({
  savedMode = null,
  hasBundledModels = false,
  initialSection = null,
} = {}) {
  if (initialSection === "local" || initialSection === "cloud") {
    return initialSection;
  }
  if (savedMode === "local" || savedMode === "cloud") {
    return savedMode;
  }
  return hasBundledModels ? "local" : "cloud";
}

function resolveInitialUiMode({ savedOnboardingMode, savedAiMode, initialSection }) {
  if (initialSection === "local") return ONBOARDING_MODE.LOCAL;
  if (initialSection === "cloud") return ONBOARDING_MODE.AGENT;
  if (
    savedOnboardingMode === ONBOARDING_MODE.LIGHTWEIGHT ||
    savedOnboardingMode === ONBOARDING_MODE.AGENT ||
    savedOnboardingMode === ONBOARDING_MODE.LOCAL
  ) {
    return savedOnboardingMode;
  }
  const legacy = resolveDefaultAiModelMode({ savedMode: savedAiMode, initialSection });
  return legacy === "local" ? ONBOARDING_MODE.LOCAL : ONBOARDING_MODE.AGENT;
}

async function detectBundledModels() {
  const bridge =
    typeof window !== "undefined" ? window.electronAPI : undefined;
  if (!bridge?.isModelBundled) return false;
  for (const filename of BUNDLED_PROBE_FILES) {
    try {
      if (await bridge.isModelBundled(filename)) return true;
    } catch {
      // ignore probe errors
    }
  }
  return false;
}

export default function SettingsAiModels({ initialSection = null }) {
  const { t } = useI18n();
  const savedOnboardingMode = getSetting(ONBOARDING_MODE_KEY, null);
  const savedAiMode = getSetting(AI_MODEL_MODE_KEY, null);
  const [activeMode, setActiveMode] = useState(() =>
    resolveInitialUiMode({
      savedOnboardingMode,
      savedAiMode,
      initialSection,
    }),
  );
  const [selectedAgent, setSelectedAgent] = useState(
    () => getSetting("voo.agent.llmProvider", "voo-cloud") || "voo-cloud",
  );
  const [lightweightPlatform, setLightweightPlatform] = useState(
    () =>
      getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, LIGHTWEIGHT_WEB_PLATFORM.CHATGPT) ||
      LIGHTWEIGHT_WEB_PLATFORM.CHATGPT,
  );
  const [showAllLocalModels, setShowAllLocalModels] = useState(false);

  useEffect(() => {
    if (initialSection === "local") {
      setActiveMode(ONBOARDING_MODE.LOCAL);
    } else if (initialSection === "cloud") {
      setActiveMode(ONBOARDING_MODE.AGENT);
    }
  }, [initialSection]);

  useEffect(() => {
    let active = true;
    detectBundledModels().then((bundled) => {
      if (!active) return;
      if (
        !initialSection &&
        !savedOnboardingMode &&
        savedAiMode !== "local" &&
        savedAiMode !== "cloud" &&
        bundled
      ) {
        setActiveMode(ONBOARDING_MODE.LOCAL);
      }
    });
    return () => {
      active = false;
    };
  }, [initialSection, savedOnboardingMode, savedAiMode]);

  const selectMode = (targetMode) => {
    setActiveMode(targetMode);
    setSetting(ONBOARDING_MODE_KEY, targetMode);
    setSetting(AI_ENABLED_MODES_KEY, [targetMode]);
    if (targetMode === ONBOARDING_MODE.LOCAL) {
      setSetting(AI_MODEL_MODE_KEY, "local");
    } else if (targetMode === ONBOARDING_MODE.AGENT) {
      setSetting(AI_MODEL_MODE_KEY, "cloud");
    } else if (
      targetMode === ONBOARDING_MODE.LIGHTWEIGHT &&
      hasLightweightVooCloud(lightweightPlatform)
    ) {
      void applyAccountCloudDefaults({ force: true }).catch(() => {});
    }
    setAgentEnabled(
      targetMode !== ONBOARDING_MODE.LIGHTWEIGHT ||
        hasLightweightVooCloud(lightweightPlatform),
    );
  };

  return (
    <div className="flex flex-col gap-5" data-testid="settings-ai-models">
      {/* Default model routing stays at the top */}
      <AgentModelsSettings onOpenProviders={() => selectMode(ONBOARDING_MODE.AGENT)} />

      {/* Single-select mode cards (no multi-select checkmark), matching the onboarding flow */}
      <StepModeSelect
        selectedMode={activeMode}
        onSelectMode={selectMode}
        shortLabels
      />

      {activeMode === ONBOARDING_MODE.LIGHTWEIGHT ? (
        <StepLightweightConfig
          platform={lightweightPlatform}
          onSelectPlatform={(nextPlatform) => {
            setLightweightPlatform(nextPlatform);
            setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, nextPlatform);
            setAgentEnabled(hasLightweightVooCloud(nextPlatform));
          }}
        />
      ) : activeMode === ONBOARDING_MODE.LOCAL ? (
        <div className="flex flex-col gap-4">
          <StepLocalModeConfig
            onOpenLocalModels={() => setShowAllLocalModels((open) => !open)}
          />
          {showAllLocalModels ? (
            <LazyModule
              loader={loadSettingsLocalModels}
              fallback={
                <p role="status" className="text-xs text-neutral-400">
                  {t("common.loading")}
                </p>
              }
            />
          ) : null}
        </div>
      ) : (
        <StepAgentModeConfig
          selectedAgent={selectedAgent}
          onSelectAgent={setSelectedAgent}
        />
      )}
    </div>
  );
}

SettingsAiModels.propTypes = {
  initialSection: PropTypes.oneOf(["local", "cloud"]),
};
