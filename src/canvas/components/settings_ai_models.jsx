import PropTypes from "prop-types";
import { lazy, Suspense, useEffect, useState } from "react";
import { getSetting, setSetting } from "../../shared/settings.js";
import { useI18n } from "../use_i18n.js";
import { setAgentEnabled } from "../use_editor_setting.js";
import AgentModelsSettings from "./agent_models_settings.jsx";
import SettingsLocalCliAgents from "./settings_local_cli_agents.jsx";
import ProviderSettings from "./provider_settings.jsx";
import StepModeSelect from "./onboarding/step_mode_select.jsx";
import StepLightweightConfig from "./onboarding/step_lightweight_config.jsx";
import StepLocalModeConfig from "./onboarding/step_local_mode_config.jsx";
import {
  LIGHTWEIGHT_WEB_PLATFORM,
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
} from "./onboarding/onboarding_state.js";

const SettingsLocalModels = lazy(() => import("./settings_local_models.jsx"));

export const AI_MODEL_MODE_KEY = "voo.aiModelMode";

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
  const [uiMode, setUiMode] = useState(() =>
    resolveInitialUiMode({ savedOnboardingMode, savedAiMode, initialSection }),
  );
  const [lightweightPlatform, setLightweightPlatform] = useState(
    () =>
      getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, LIGHTWEIGHT_WEB_PLATFORM.CHATGPT) ||
      LIGHTWEIGHT_WEB_PLATFORM.CHATGPT,
  );
  const [showAllLocalModels, setShowAllLocalModels] = useState(false);

  useEffect(() => {
    if (initialSection === "local") {
      setUiMode(ONBOARDING_MODE.LOCAL);
    } else if (initialSection === "cloud") {
      setUiMode(ONBOARDING_MODE.AGENT);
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
        setUiMode(ONBOARDING_MODE.LOCAL);
      }
    });
    return () => {
      active = false;
    };
  }, [initialSection, savedOnboardingMode, savedAiMode]);

  const pickMode = (nextMode) => {
    setUiMode(nextMode);
    setSetting(ONBOARDING_MODE_KEY, nextMode);
    if (nextMode === ONBOARDING_MODE.LOCAL) {
      setSetting(AI_MODEL_MODE_KEY, "local");
      setAgentEnabled(true);
    } else if (nextMode === ONBOARDING_MODE.AGENT) {
      setSetting(AI_MODEL_MODE_KEY, "cloud");
      setAgentEnabled(true);
    } else {
      setAgentEnabled(false);
    }
  };

  return (
    <div className="flex flex-col gap-5" data-testid="settings-ai-models">
      {/* Unified 3-mode cards matching First-Run Onboarding (Lightweight / Agent / Local) */}
      <StepModeSelect selectedMode={uiMode} onSelectMode={pickMode} />

      {uiMode === ONBOARDING_MODE.LIGHTWEIGHT ? (
        <StepLightweightConfig
          selectedPlatform={lightweightPlatform}
          onSelectPlatform={(nextPlatform) => {
            setLightweightPlatform(nextPlatform);
            setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, nextPlatform);
          }}
        />
      ) : uiMode === ONBOARDING_MODE.LOCAL ? (
        <div className="flex flex-col gap-4">
          <StepLocalModeConfig
            onOpenLocalModels={() => setShowAllLocalModels((open) => !open)}
          />
          {showAllLocalModels ? (
            <Suspense
              fallback={
                <p role="status" className="text-xs text-neutral-400">
                  {t("common.loading")}
                </p>
              }
            >
              <SettingsLocalModels />
            </Suspense>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Default model routing (Agent -> Image -> Video -> 3D) */}
          <AgentModelsSettings onOpenProviders={() => pickMode(ONBOARDING_MODE.AGENT)} />

          {/* Installed local CLI agents (Antigravity / Claude Code / Codex) */}
          <SettingsLocalCliAgents />

          {/* Cloud API providers & custom endpoints */}
          <ProviderSettings />
        </div>
      )}
    </div>
  );
}

SettingsAiModels.propTypes = {
  initialSection: PropTypes.oneOf(["local", "cloud"]),
};
