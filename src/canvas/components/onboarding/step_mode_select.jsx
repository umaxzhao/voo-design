import PropTypes from "prop-types";
import { Cpu, Feather, Sparkles } from "lucide-react";
import { IconCheck } from "../../icons.jsx";
import { useI18n } from "../../use_i18n.js";
import { ONBOARDING_MODE } from "./onboarding_state.js";

const FOCUS_CLASS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40";

const MODE_OPTIONS = [
  {
    id: ONBOARDING_MODE.LIGHTWEIGHT,
    icon: Feather,
    titleKey: "onboardingGuide.mode.lightweight.title",
    descKey: "onboardingGuide.mode.lightweight.desc",
  },
  {
    id: ONBOARDING_MODE.AGENT,
    icon: Sparkles,
    titleKey: "onboardingGuide.mode.agent.title",
    descKey: "onboardingGuide.mode.agent.desc",
  },
  {
    id: ONBOARDING_MODE.LOCAL,
    icon: Cpu,
    titleKey: "onboardingGuide.mode.local.title",
    descKey: "onboardingGuide.mode.local.desc",
  },
];

export default function StepModeSelect({
  selectedMode,
  onSelectMode,
  compact = false,
}) {
  const { t } = useI18n();

  if (compact) {
    return (
      <div
        role="tablist"
        aria-label={t("onboardingGuide.mode.label")}
        data-testid="onboarding-mode-switcher"
        className="grid w-full grid-cols-3 gap-1 rounded-xl bg-white/[0.04] p-1"
      >
        {MODE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = selectedMode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`onboarding-mode-tab-${option.id}`}
              onClick={() => onSelectMode(option.id)}
              className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs outline-none transition-colors ${FOCUS_CLASS} ${
                active
                  ? "bg-white/[0.12] font-medium text-neutral-100"
                  : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
              }`}
            >
              <Icon size={13} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{t(option.titleKey)}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label={t("onboardingGuide.mode.label")}
      data-testid="onboarding-mode-grid"
      className="grid grid-cols-1 gap-2 sm:grid-cols-3"
    >
      {MODE_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = selectedMode === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={`onboarding-mode-option-${option.id}`}
            onClick={() => onSelectMode(option.id)}
            className={`relative flex min-h-[136px] min-w-0 flex-col items-center justify-center gap-2 rounded-2xl p-4 text-center transition-colors ${FOCUS_CLASS} ${
              active ? "bg-white/[0.1]" : "bg-white/[0.04] hover:bg-white/[0.07]"
            }`}
          >
            {active ? (
              <span
                aria-hidden="true"
                className="absolute right-2.5 top-2.5 flex size-4 items-center justify-center rounded-full bg-white text-black"
              >
                <IconCheck size={10} strokeWidth={3} />
              </span>
            ) : null}
            <span
              aria-hidden="true"
              className="flex size-7 items-center justify-center text-neutral-100"
            >
              <Icon size={22} strokeWidth={1.5} />
            </span>
            <span className="max-w-full text-xs font-medium text-neutral-100">
              {t(option.titleKey)}
            </span>
            <span className="max-w-full whitespace-pre-line text-[11px] leading-snug text-neutral-400">
              {t(option.descKey)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

StepModeSelect.propTypes = {
  selectedMode: PropTypes.string.isRequired,
  onSelectMode: PropTypes.func.isRequired,
  compact: PropTypes.bool,
};
