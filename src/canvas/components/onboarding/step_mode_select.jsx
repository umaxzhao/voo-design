import PropTypes from "prop-types";
import { Cpu, Feather, Sparkles } from "lucide-react";
import { useI18n } from "../../use_i18n.js";
import { ONBOARDING_MODE } from "./onboarding_state.js";

const MODE_OPTIONS = [
  {
    id: ONBOARDING_MODE.LIGHTWEIGHT,
    icon: Feather,
    titleKey: "onboardingGuide.mode.lightweight.title",
    tagKey: "onboardingGuide.mode.lightweight.tag",
    descKey: "onboardingGuide.mode.lightweight.desc",
  },
  {
    id: ONBOARDING_MODE.AGENT,
    icon: Sparkles,
    titleKey: "onboardingGuide.mode.agent.title",
    tagKey: "onboardingGuide.mode.agent.tag",
    descKey: "onboardingGuide.mode.agent.desc",
    accentTag: true,
  },
  {
    id: ONBOARDING_MODE.LOCAL,
    icon: Cpu,
    titleKey: "onboardingGuide.mode.local.title",
    tagKey: "onboardingGuide.mode.local.tag",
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
              className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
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
      className="flex flex-col gap-2.5"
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
            className={`flex items-start gap-3 rounded-2xl p-4 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              active
                ? "bg-white/[0.1] ring-1 ring-[#a7ffd4]/50"
                : "bg-white/[0.04] hover:bg-white/[0.07]"
            }`}
          >
            <div
              className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl ${
                active
                  ? "bg-[#a7ffd4]/15 text-[#a7ffd4]"
                  : "bg-black text-neutral-300"
              }`}
            >
              <Icon size={17} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-neutral-100">
                  {t(option.titleKey)}
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                    option.accentTag
                      ? "bg-[#a7ffd4]/15 text-[#a7ffd4]"
                      : "bg-white/[0.08] text-neutral-300"
                  }`}
                >
                  {t(option.tagKey)}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-neutral-400">
                {t(option.descKey)}
              </p>
            </div>
          </button>
        );
      })}
      <p className="pt-1 text-[11px] text-neutral-400">
        {t("onboardingGuide.mode.hint")}
      </p>
    </div>
  );
}

StepModeSelect.propTypes = {
  selectedMode: PropTypes.string.isRequired,
  onSelectMode: PropTypes.func.isRequired,
  compact: PropTypes.bool,
};
