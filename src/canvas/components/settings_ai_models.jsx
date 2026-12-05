import PropTypes from "prop-types";
import { lazy, Suspense, useEffect, useState } from "react";
import { Cpu, Cloud } from "lucide-react";
import { getSetting, setSetting } from "../../shared/settings.js";
import { useI18n } from "../use_i18n.js";
import { useProviderConfigs } from "../use_provider_state.js";
import AgentModelsSettings from "./agent_models_settings.jsx";
import SettingsLocalCliAgents from "./settings_local_cli_agents.jsx";
import ProviderSettings from "./provider_settings.jsx";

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
  const provider = useProviderConfigs();
  const savedMode = getSetting(AI_MODEL_MODE_KEY, null);
  const [hasBundledModels, setHasBundledModels] = useState(false);
  const [mode, setMode] = useState(() =>
    resolveDefaultAiModelMode({
      savedMode,
      hasBundledModels: false,
      initialSection,
    }),
  );

  useEffect(() => {
    if (initialSection === "local" || initialSection === "cloud") {
      setMode(initialSection);
    }
  }, [initialSection]);

  useEffect(() => {
    let active = true;
    detectBundledModels().then((bundled) => {
      if (!active) return;
      setHasBundledModels(bundled);
      if (
        !initialSection &&
        savedMode !== "local" &&
        savedMode !== "cloud" &&
        bundled
      ) {
        setMode("local");
      }
    });
    return () => {
      active = false;
    };
  }, [initialSection, savedMode]);

  const configuredCount = Object.keys(provider.configs).filter((id) =>
    Boolean(provider.configs[id]?.configured || provider.configs[id]),
  ).length;

  const pickMode = (nextMode) => {
    setMode(nextMode);
    setSetting(AI_MODEL_MODE_KEY, nextMode);
  };

  return (
    <div className="flex flex-col gap-5" data-testid="settings-ai-models">
      {/* Default model selection (Agent -> Image -> 3D) sits on top */}
      <AgentModelsSettings onOpenProviders={() => pickMode("cloud")} />

      {/* Orca-style Local CLI Agents list (Antigravity / Claude Code / Codex) */}
      <SettingsLocalCliAgents />

      {/* Local Models vs Cloud Providers switcher below */}
      <div className="flex flex-col gap-2">
        <div
          role="tablist"
          aria-label={t("settings.aiModels.modeLabel")}
          className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/[0.04] p-1"
        >
          <button
            type="button"
            role="tab"
            data-testid="ai-mode-local"
            aria-selected={mode === "local"}
            onClick={() => pickMode("local")}
            className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              mode === "local"
                ? "bg-white/[0.12] font-medium text-neutral-100"
                : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Cpu size={14} strokeWidth={1.5} className="shrink-0" />
              <span className="truncate">{t("settings.aiModels.local")}</span>
            </span>
            <span className="shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-neutral-300">
              {t(
                hasBundledModels
                  ? "settings.aiModels.bundledReady"
                  : "settings.aiModels.onDemand",
              )}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="ai-mode-cloud"
            aria-selected={mode === "cloud"}
            onClick={() => pickMode("cloud")}
            className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              mode === "cloud"
                ? "bg-white/[0.12] font-medium text-neutral-100"
                : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Cloud size={14} strokeWidth={1.5} className="shrink-0" />
              <span className="truncate">{t("settings.aiModels.cloud")}</span>
            </span>
            <span className="shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-neutral-300">
              {configuredCount > 0
                ? t("settings.aiModels.configuredCount", {
                    count: configuredCount,
                  })
                : t("settings.aiModels.needsSetup")}
            </span>
          </button>
        </div>
      </div>

      {mode === "local" ? (
        <Suspense
          fallback={
            <p role="status" className="text-xs text-neutral-400">
              {t("common.loading")}
            </p>
          }
        >
          <SettingsLocalModels />
        </Suspense>
      ) : (
        <ProviderSettings />
      )}
    </div>
  );
}

SettingsAiModels.propTypes = {
  initialSection: PropTypes.oneOf(["local", "cloud"]),
};
