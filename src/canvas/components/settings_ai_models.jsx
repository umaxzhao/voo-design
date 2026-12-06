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
export const AI_ENABLED_MODES_KEY = "voo.aiEnabledModes";

const VALID_MODES = new Set([
  ONBOARDING_MODE.LIGHTWEIGHT,
  ONBOARDING_MODE.AGENT,
  ONBOARDING_MODE.LOCAL,
]);

function normalizeEnabledModes(raw, fallbackMode) {
  if (Array.isArray(raw)) {
    const clean = [...new Set(raw.filter((item) => VALID_MODES.has(item)))];
    if (clean.length > 0) return clean;
  }
  return [VALID_MODES.has(fallbackMode) ? fallbackMode : ONBOARDING_MODE.AGENT];
}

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
  const savedEnabledModes = getSetting(AI_ENABLED_MODES_KEY, null);
  const initialMode = resolveInitialUiMode({
    savedOnboardingMode,
    savedAiMode,
    initialSection,
  });
  const [enabledModes, setEnabledModes] = useState(() =>
    initialSection
      ? [initialMode]
      : normalizeEnabledModes(savedEnabledModes, initialMode),
  );
  const [lightweightPlatform, setLightweightPlatform] = useState(
    () =>
      getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, LIGHTWEIGHT_WEB_PLATFORM.CHATGPT) ||
      LIGHTWEIGHT_WEB_PLATFORM.CHATGPT,
  );
  const [showAllLocalModels, setShowAllLocalModels] = useState(false);

  useEffect(() => {
    if (initialSection === "local") {
      setEnabledModes((prev) =>
        prev.includes(ONBOARDING_MODE.LOCAL) ? prev : [...prev, ONBOARDING_MODE.LOCAL],
      );
    } else if (initialSection === "cloud") {
      setEnabledModes((prev) =>
        prev.includes(ONBOARDING_MODE.AGENT) ? prev : [...prev, ONBOARDING_MODE.AGENT],
      );
    }
  }, [initialSection]);

  useEffect(() => {
    let active = true;
    detectBundledModels().then((bundled) => {
      if (!active) return;
      if (
        !initialSection &&
        !savedOnboardingMode &&
        !savedEnabledModes &&
        savedAiMode !== "local" &&
        savedAiMode !== "cloud" &&
        bundled
      ) {
        setEnabledModes([ONBOARDING_MODE.LOCAL]);
      }
    });
    return () => {
      active = false;
    };
  }, [initialSection, savedOnboardingMode, savedEnabledModes, savedAiMode]);

  const toggleMode = (targetMode) => {
    setEnabledModes((prev) => {
      const exists = prev.includes(targetMode);
      const next = exists
        ? prev.filter((item) => item !== targetMode)
        : [...prev, targetMode];
      const safeNext = next.length > 0 ? next : prev;
      setSetting(AI_ENABLED_MODES_KEY, safeNext);
      const primary = safeNext.includes(ONBOARDING_MODE.AGENT)
        ? ONBOARDING_MODE.AGENT
        : safeNext.includes(ONBOARDING_MODE.LOCAL)
          ? ONBOARDING_MODE.LOCAL
          : ONBOARDING_MODE.LIGHTWEIGHT;
      setSetting(ONBOARDING_MODE_KEY, primary);
      if (safeNext.includes(ONBOARDING_MODE.LOCAL) && !safeNext.includes(ONBOARDING_MODE.AGENT)) {
        setSetting(AI_MODEL_MODE_KEY, "local");
      } else if (safeNext.includes(ONBOARDING_MODE.AGENT)) {
        setSetting(AI_MODEL_MODE_KEY, "cloud");
      }
      setAgentEnabled(
        safeNext.includes(ONBOARDING_MODE.AGENT) || safeNext.includes(ONBOARDING_MODE.LOCAL),
      );
      return safeNext;
    });
  };

  const enableMode = (mode) => {
    setEnabledModes((prev) => {
      if (prev.includes(mode)) return prev;
      const next = [...prev, mode];
      setSetting(AI_ENABLED_MODES_KEY, next);
      return next;
    });
  };

  const hasLightweight = enabledModes.includes(ONBOARDING_MODE.LIGHTWEIGHT);
  const hasAgent = enabledModes.includes(ONBOARDING_MODE.AGENT);
  const hasLocal = enabledModes.includes(ONBOARDING_MODE.LOCAL);

  return (
    <div className="flex flex-col gap-5" data-testid="settings-ai-models">
      {/* Default model routing stays at the top regardless of enabled sources */}
      <AgentModelsSettings onOpenProviders={() => enableMode(ONBOARDING_MODE.AGENT)} />

      {/* Multi-select source cards (Lightweight / Agent / Local — no "Mode" suffix) */}
      <StepModeSelect
        selectedModes={enabledModes}
        onToggleMode={toggleMode}
        shortLabels
      />

      {hasLightweight ? (
        <StepLightweightConfig
          platform={lightweightPlatform}
          onSelectPlatform={(nextPlatform) => {
            setLightweightPlatform(nextPlatform);
            setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, nextPlatform);
          }}
        />
      ) : null}

      {hasAgent ? (
        <div className="flex flex-col gap-5">
          {/* Installed local CLI agents (Antigravity / Claude Code / Codex) */}
          <SettingsLocalCliAgents />

          {/* Cloud API providers & custom endpoints */}
          <ProviderSettings />
        </div>
      ) : null}

      {hasLocal ? (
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
      ) : null}
    </div>
  );
}

SettingsAiModels.propTypes = {
  initialSection: PropTypes.oneOf(["local", "cloud"]),
};
