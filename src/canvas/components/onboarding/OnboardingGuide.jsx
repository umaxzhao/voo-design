import PropTypes from "prop-types";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconClose } from "../../icons.jsx";
import { getSetting, setSetting } from "../../../shared/settings.js";
import { ElectronWorkspaceDriver } from "../../../services/workspace_storage.js";
import OnboardingArt from "./onboarding_art.jsx";
import { OnboardingStepProgress } from "./onboarding_step_progress.jsx";
import StepModeSelect from "./step_mode_select.jsx";
import StepLightweightConfig from "./step_lightweight_config.jsx";
import StepAgentModeConfig from "./step_agent_mode_config.jsx";
import StepLocalModeConfig from "./step_local_mode_config.jsx";
import StepWorkspace from "./step_workspace.jsx";
import StepLocalDetect from "./step_local_detect.jsx";
import StepReady from "./step_ready.jsx";
import AgentModelsSettings from "../agent_models_settings.jsx";
import { useModalFocus } from "../use_modal_focus.js";
import {
  GUIDE_STEP,
  LIGHTWEIGHT_WEB_PLATFORM,
  LIGHTWEIGHT_WEB_PLATFORM_KEY,
  ONBOARDING_MODE,
  ONBOARDING_MODE_KEY,
  ONBOARDING_STEPS,
  getOnboardingMode,
  hasLightweightVooCloud,
  markOnboardingCompleted,
} from "./onboarding_state.js";

import { applyAgentModel } from "./onboarding_agent_model.js";
import { applyAccountCloudDefaults } from "./account_defaults.js";
import { clearDraft, loadDraft, saveDraft } from "./onboarding_draft.js";
import { setAgentEnabled } from "../../use_editor_setting.js";
import { useI18n } from "../../use_i18n.js";
import EditorTooltip from "../editor_tooltip.jsx";

/** i18n key of each step's title. */
const STEP_TITLE_KEYS = {
  [GUIDE_STEP.MODE_SELECT]: "onboardingGuide.step.mode",
  [GUIDE_STEP.WORKSPACE_SETUP]: "onboardingGuide.step.workspace",
  [GUIDE_STEP.AGENT_SELECT]: "onboardingGuide.step.agent",
  [GUIDE_STEP.LOCAL_DETECT]: "onboardingGuide.step.detect",
  [GUIDE_STEP.READY]: "onboardingGuide.step.ready",
};

/**
 * Applies default workspace directory settings and marks onboarding completed.
 * Used when the user skips onboarding or takes one-click default.
 */
export function applyDefaultWorkspaceOnboarding(isElectron = false, customAgent = null) {
  const defaultPath = isElectron ? "~/Documents/VOO/Projects" : "Virtual Workspace";
  const defaultType = isElectron ? "electron" : "web-idb";
  const defaultName = isElectron ? "VOO Projects" : "Virtual Workspace";

  setSetting("voo.workspace.path", defaultPath);
  setSetting("voo.workspace.type", defaultType);
  setSetting("voo.workspace.name", defaultName);
  setSetting("voo.workspace.lastScannedAt", Date.now());

  if (!getSetting("voo.agent.llmProvider")) {
    setSetting("voo.agent.llmProvider", customAgent || "claude");
  }
  applyAgentModel(customAgent || "claude");

  markOnboardingCompleted();

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("voo:workspace-changed", {
        detail: { path: defaultPath, type: defaultType, name: defaultName },
      })
    );
  }

  return { path: defaultPath, type: defaultType, name: defaultName };
}

/**
 * Persists the user's selected agent and workspace configuration to settings.
 */
export function persistOnboardingConfig({
  mode = ONBOARDING_MODE.AGENT,
  lightweightPlatform = LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD,
  agent,
  workspaceConfig,
  isElectron = false,
}) {
  setSetting(ONBOARDING_MODE_KEY, mode);
  setAgentEnabled(
    mode !== ONBOARDING_MODE.LIGHTWEIGHT ||
      hasLightweightVooCloud(lightweightPlatform),
  );
  if (mode === ONBOARDING_MODE.LIGHTWEIGHT) {
    setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, lightweightPlatform);
    if (hasLightweightVooCloud(lightweightPlatform)) {
      void applyAccountCloudDefaults({ force: true }).catch(() => {});
    }
  } else if (mode === ONBOARDING_MODE.LOCAL) {
    setSetting("voo.aiModels.preferredMode", "local");
  } else {
    setSetting("voo.agent.llmProvider", agent || "claude");
    applyAgentModel(agent || "claude");
  }
  if (workspaceConfig?.path) {
    const finalType = workspaceConfig.type || (isElectron ? "electron" : "web-idb");
    const finalName = workspaceConfig.name || (isElectron ? "VOO Projects" : "Virtual Workspace");
    setSetting("voo.workspace.path", workspaceConfig.path);
    setSetting("voo.workspace.type", finalType);
    setSetting("voo.workspace.name", finalName);
    setSetting("voo.workspace.lastScannedAt", Date.now());

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("voo:workspace-changed", {
          detail: { path: workspaceConfig.path, type: finalType, name: finalName },
        })
      );
    }
  }
  markOnboardingCompleted();
}

const AGENT_MODE_STEPS = Object.freeze([
  GUIDE_STEP.MODE_SELECT,
  GUIDE_STEP.AGENT_SELECT,
  GUIDE_STEP.WORKSPACE_SETUP,
]);

export default function OnboardingGuide({ open, onClose, steps }) {
  const { t } = useI18n();
  const dialogRef = useRef(null);
  const isElectron = ElectronWorkspaceDriver.isAvailable();
  const [selectedMode, setSelectedMode] = useState(() => {
    const draft = loadDraft();
    return draft?.selectedMode || getOnboardingMode();
  });
  const activeSteps =
    steps ??
    (selectedMode === ONBOARDING_MODE.AGENT ? AGENT_MODE_STEPS : ONBOARDING_STEPS);
  const [stepIndex, setStepIndex] = useState(() => {
    const draft = loadDraft();
    return typeof draft?.stepIndex === "number" && draft.stepIndex >= 0 && draft.stepIndex < activeSteps.length
      ? draft.stepIndex
      : 0;
  });
  const [lightweightPlatform, setLightweightPlatform] = useState(() => {
    const draft = loadDraft();
    return (
      draft?.lightweightPlatform ||
      getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY) ||
      LIGHTWEIGHT_WEB_PLATFORM.GEMINI
    );
  });
  const [selectedAgent, setSelectedAgent] = useState(() => {
    const draft = loadDraft();
    // The first-run dialog writes the same choice; prefer the persisted value
    // so the two entry points show ONE agent selection, not two.
    return getSetting("voo.agent.llmProvider") || draft?.selectedAgent || "claude";
  });
  const [finishing, setFinishing] = useState(false);
  const finishingRef = useRef(false);
  const contentRef = useRef(null);

  // Reset scroll position on step transition
  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [stepIndex]);

  const [workspaceConfig, setWorkspaceConfig] = useState(() => {
    const draft = loadDraft();
    if (draft?.workspaceConfig) {
      return draft.workspaceConfig;
    }
    const savedPath = getSetting("voo.workspace.path");
    const savedType = getSetting("voo.workspace.type");
    const savedName = getSetting("voo.workspace.name");
    if (savedPath) {
      return {
        path: savedPath,
        type: savedType || (isElectron ? "electron" : "web-idb"),
        name: savedName || (isElectron ? "VOO Projects" : "Virtual Workspace"),
        isDefault: false,
        isConfigured: true,
      };
    }
    if (isElectron) {
      return {
        path: "~/Documents/VOO/Projects",
        type: "electron",
        name: "VOO Projects",
        isDefault: true,
        isConfigured: false,
      };
    }
    return {
      path: "Virtual Workspace",
      type: "web-idb",
      name: "Virtual Workspace",
      isDefault: true,
      isConfigured: false,
    };
  });

  // Recover draft state on mount or reset when modal opens
  useEffect(() => {
    if (open) {
      finishingRef.current = false;
      setFinishing(false);

      const draft = loadDraft();
      if (draft) {
        const draftMode = draft.selectedMode || ONBOARDING_MODE.AGENT;
        const maxSteps =
          steps?.length ??
          (draftMode === ONBOARDING_MODE.AGENT
            ? AGENT_MODE_STEPS.length
            : ONBOARDING_STEPS.length);
        if (typeof draft.stepIndex === "number" && draft.stepIndex >= 0 && draft.stepIndex < maxSteps) {
          setStepIndex(draft.stepIndex);
        } else {
          setStepIndex(0);
        }
        if (draft.selectedMode) {
          setSelectedMode(draft.selectedMode);
        }
        if (draft.lightweightPlatform) {
          setLightweightPlatform(draft.lightweightPlatform);
        }
        if (draft.selectedAgent) {
          setSelectedAgent(draft.selectedAgent);
        }
        if (draft.workspaceConfig) {
          setWorkspaceConfig(draft.workspaceConfig);
        }
      } else {
        setStepIndex(0);
      }

      // Fetch default directory in Electron if available
      if (isElectron && window.electronAPI?.workspace?.getDefaultDirectory) {
        window.electronAPI.workspace.getDefaultDirectory()
          .then((defaultDir) => {
            if (defaultDir) {
              setWorkspaceConfig((prev) => {
                if (prev.isDefault) {
                  return { ...prev, path: defaultDir };
                }
                return prev;
              });
            }
          })
          .catch(() => {});
      }
    }
  }, [open, isElectron, steps]);

  // Persist draft on step or selection change
  useEffect(() => {
    if (open && !finishingRef.current) {
      saveDraft({
        stepIndex,
        selectedMode,
        lightweightPlatform,
        selectedAgent,
        workspaceConfig,
      });
    }
  }, [open, stepIndex, selectedMode, lightweightPlatform, selectedAgent, workspaceConfig]);

  const handleFinish = useCallback(() => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setFinishing(true);
    clearDraft();
    try {
      persistOnboardingConfig({
        mode: selectedMode,
        lightweightPlatform,
        agent: selectedAgent,
        workspaceConfig,
        isElectron,
      });
    } catch {
      // ignore
    }
    onClose?.();
  }, [selectedMode, lightweightPlatform, selectedAgent, workspaceConfig, isElectron, onClose]);

  const handleSkip = useCallback(() => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setFinishing(true);
    clearDraft();
    try {
      applyDefaultWorkspaceOnboarding(isElectron, selectedAgent);
    } catch {
      // ignore
    }
    onClose?.();
  }, [isElectron, selectedAgent, onClose]);

  const handleNext = useCallback(() => {
    if (finishingRef.current) return;
    if (stepIndex < activeSteps.length - 1) {
      setStepIndex((prev) => Math.min(prev + 1, activeSteps.length - 1));
    } else {
      handleFinish();
    }
  }, [stepIndex, activeSteps.length, handleFinish]);

  const handlePrev = useCallback(() => {
    if (finishingRef.current) return;
    if (stepIndex > 0) {
      setStepIndex((prev) => Math.max(0, prev - 1));
    }
  }, [stepIndex]);

  useModalFocus({ open, dialogRef, onClose: handleSkip });
  if (!open) return null;

  const safeStepIndex = Math.min(stepIndex, activeSteps.length - 1);
  const currentStep = activeSteps[safeStepIndex] || activeSteps[0];
  const isFirstStep = safeStepIndex === 0;
  const isLastStep = safeStepIndex === activeSteps.length - 1;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-guide-title"
      data-testid="onboarding-guide-modal"
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/70"
    >
      {/* One fixed height for every step so the frame does not jump between them. */}
      <div className="relative flex h-[min(656px,90dvh)] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#161616] shadow-panel lg:max-w-[960px] lg:flex-row">
        <OnboardingArt
          name="onboarding/cover.webp"
          className="hidden shrink-0 lg:block lg:h-full lg:w-1/3"
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-3 px-6 pt-5 pb-4">
            <OnboardingStepProgress
              stepIndex={safeStepIndex}
              steps={activeSteps}
              label={t("onboarding.stepOf", { current: safeStepIndex + 1, total: activeSteps.length })}
            />
            <span
              data-testid="onboarding-step-counter"
              aria-hidden="true"
              className="shrink-0 text-[10px] font-medium tabular-nums text-neutral-400"
            >
              {safeStepIndex + 1} / {activeSteps.length}
            </span>
            <div className="order-last flex w-full items-center gap-1.5">
              <h2
                id="onboarding-guide-title"
                tabIndex={-1}
                className="text-xs font-medium leading-relaxed text-neutral-100 outline-none"
              >
                {STEP_TITLE_KEYS[currentStep] ? t(STEP_TITLE_KEYS[currentStep]) : ""}
              </h2>
            </div>
            <EditorTooltip title={t("onboardingGuide.close")} className="ml-auto shrink-0">
              <button
                type="button"
                data-testid="onboarding-close-btn"
                disabled={finishing}
                onClick={handleSkip}
                title={t("onboardingGuide.close")}
                aria-label={t("onboardingGuide.close")}
                className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-200 transition-colors disabled:opacity-40"
              >
                <IconClose size={14} />
              </button>
            </EditorTooltip>
          </div>

          <div
            ref={contentRef}
            data-testid="onboarding-scroll-content"
            className="ui-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-6 pb-6 pt-2 [scrollbar-gutter:stable]"
          >
            {currentStep === GUIDE_STEP.MODE_SELECT && (
              <div className="flex flex-col gap-3">
                <StepModeSelect
                  selectedMode={selectedMode}
                  onSelectMode={(mode) => {
                    setSelectedMode(mode);
                    setSetting(ONBOARDING_MODE_KEY, mode);
                    setAgentEnabled(
                      mode !== ONBOARDING_MODE.LIGHTWEIGHT ||
                        hasLightweightVooCloud(lightweightPlatform),
                    );
                    if (
                      mode === ONBOARDING_MODE.LIGHTWEIGHT &&
                      hasLightweightVooCloud(lightweightPlatform)
                    ) {
                      void applyAccountCloudDefaults({ force: true }).catch(() => {});
                    }
                  }}
                />
                {selectedMode === ONBOARDING_MODE.LIGHTWEIGHT ? (
                  <StepLightweightConfig
                    platform={lightweightPlatform}
                    onSelectPlatform={(nextPlatform) => {
                      setLightweightPlatform(nextPlatform);
                      setSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY, nextPlatform);
                      setAgentEnabled(hasLightweightVooCloud(nextPlatform));
                    }}
                  />
                ) : selectedMode === ONBOARDING_MODE.LOCAL ? (
                  <StepLocalModeConfig
                    onOpenLocalModels={() => {
                      handleFinish();
                      if (typeof window !== "undefined") {
                        window.dispatchEvent(
                          new CustomEvent("voo:open-settings", {
                            detail: { tab: "ai-models", section: "local" },
                          }),
                        );
                      }
                    }}
                  />
                ) : (
                  <StepAgentModeConfig
                    selectedAgent={selectedAgent}
                    onSelectAgent={(agent) => {
                      setSelectedAgent(agent);
                    }}
                  />
                )}
              </div>
            )}
            {currentStep === GUIDE_STEP.WORKSPACE_SETUP && (
              <StepWorkspace
                workspaceConfig={workspaceConfig}
                onSelectConfig={setWorkspaceConfig}
              />
            )}
            {currentStep === GUIDE_STEP.AGENT_SELECT && (
              <AgentModelsSettings
                onOpenProviders={() => {
                  handleFinish();
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(
                      new CustomEvent("voo:open-settings", {
                        detail: { tab: "ai-models", section: "cloud" },
                      }),
                    );
                  }
                }}
              />
            )}
            {currentStep === GUIDE_STEP.LOCAL_DETECT && (
              <StepLocalDetect selectedAgent={selectedAgent} />
            )}
            {currentStep === GUIDE_STEP.READY && (
              <StepReady
                selectedMode={selectedMode}
                lightweightPlatform={lightweightPlatform}
                selectedAgent={selectedAgent}
                workspaceConfig={workspaceConfig}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#121212] px-6 py-4">
            <button
              type="button"
              data-testid="onboarding-skip-btn"
              disabled={finishing}
              onClick={handleSkip}
              className="rounded-lg px-3 py-2 text-xs text-neutral-400 hover:text-neutral-200 transition-colors disabled:opacity-40"
            >
              {t("onboardingGuide.skip")}
            </button>

            <div className="flex items-center gap-2">
              {!isFirstStep && (
                <button
                  type="button"
                  data-testid="onboarding-prev-btn"
                  disabled={finishing}
                  onClick={handlePrev}
                  className="rounded-lg bg-white/[0.06] px-4 py-2 text-xs font-medium text-neutral-200 hover:bg-white/[0.12] transition-colors disabled:opacity-40"
                >
                  {t("onboarding.back")}
                </button>
              )}
              <button
                type="button"
                data-testid="onboarding-next-btn"
                disabled={finishing}
                onClick={handleNext}
                className="rounded-lg bg-white px-5 py-2 text-xs font-medium text-black hover:bg-neutral-200 active:scale-[0.98] transition-all disabled:opacity-40 disabled:pointer-events-none"
              >
                {isLastStep ? t("onboardingGuide.enterCanvas") : t("onboarding.next")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

OnboardingGuide.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  steps: PropTypes.arrayOf(PropTypes.string),
};
