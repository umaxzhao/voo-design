import PropTypes from "prop-types";
import { IconCheck } from "../../icons.jsx";
import { useI18n } from "../../use_i18n.js";
import { ONBOARDING_MODE } from "./onboarding_state.js";
import { nextTabIndex } from "../tab_roving.js";
import "./mode_icons.css";

const FOCUS_CLASS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40";

function LightweightModeIcon({ size = 40, active = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 42 42"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <mask id="voo-mode-lightweight-stroke" fill="white">
        <path d="M21.5 6L38.3875 35.25H4.6125L21.5 6Z" />
      </mask>
      <path
        d="M21.5 6L38.3875 35.25H4.6125L21.5 6Z"
        strokeWidth="2.4"
        stroke="currentColor"
        mask="url(#voo-mode-lightweight-stroke)"
      />
      <g className={active ? "voo-mode-prism-rays-active" : undefined}>
        <path d="M21.5 24V13.5" pathLength="1" stroke="currentColor" strokeWidth="1.2" />
        <path d="M21.5 24L10 32" pathLength="1" stroke="currentColor" strokeWidth="1.2" />
        <path d="M21.5 24L33 32" pathLength="1" stroke="currentColor" strokeWidth="1.2" />
      </g>
    </svg>
  );
}

LightweightModeIcon.propTypes = { size: PropTypes.number, active: PropTypes.bool };

function AgentModeIcon({ size = 40, active = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="50 0 42 42"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <mask id="voo-mode-agent-stroke" fill="white">
        <path d="M71 4L85.7224 12.5V29.5L71 38L56.2776 29.5V12.5L71 4Z" />
      </mask>
      <path
        d="M71 4L85.7224 12.5V29.5L71 38L56.2776 29.5V12.5L71 4Z"
        strokeWidth="2.4"
        stroke="currentColor"
        mask="url(#voo-mode-agent-stroke)"
      />
      <g className={active ? "voo-mode-agent-rosette-active" : undefined}>
        <circle cx="71" cy="13" r="5.5" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="77.9282" cy="17" r="5.5" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="77.9282" cy="25" r="5.5" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="71" cy="29" r="5.5" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="64.0718" cy="25" r="5.5" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="64.0718" cy="17" r="5.5" stroke="currentColor" strokeWidth="1.2" />
      </g>
    </svg>
  );
}

AgentModeIcon.propTypes = { size: PropTypes.number, active: PropTypes.bool };

function LocalModeIcon({ size = 40, active = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="100 0 42 42"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <mask id="voo-mode-local-stroke" fill="white">
        <path d="M121 4L135.722 12.5V29.5L121 38L106.278 29.5V12.5L121 4Z" />
      </mask>
      <path
        d="M121 4L135.722 12.5V29.5L121 38L106.278 29.5V12.5L121 4Z"
        strokeWidth="2.4"
        stroke="currentColor"
        mask="url(#voo-mode-local-stroke)"
      />
      <circle
        cx="121"
        cy="21"
        r="4.5"
        stroke="currentColor"
        strokeWidth="1.2"
        className={active ? "voo-mode-local-core-active" : undefined}
      />
      <g className={active ? "voo-mode-local-fins-active" : undefined}>
        <path d="M118 11L121 14L124 11" stroke="currentColor" strokeWidth="1.2" />
        <path d="M127.983 13.4847L126.879 17.6059L131 18.7102" stroke="currentColor" strokeWidth="1.2" />
        <path d="M131 23.2898L126.879 24.3941L127.983 28.5153" stroke="currentColor" strokeWidth="1.2" />
        <path d="M118 31L121 28L124 31" stroke="currentColor" strokeWidth="1.2" />
        <path d="M111 23.2898L115.121 24.3941L114.017 28.5153" stroke="currentColor" strokeWidth="1.2" />
        <path d="M114.017 13.4847L115.121 17.6059L111 18.7102" stroke="currentColor" strokeWidth="1.2" />
      </g>
    </svg>
  );
}

LocalModeIcon.propTypes = { size: PropTypes.number, active: PropTypes.bool };

const MODE_OPTIONS = [
  {
    id: ONBOARDING_MODE.LIGHTWEIGHT,
    icon: LightweightModeIcon,
    titleKey: "onboardingGuide.mode.lightweight.title",
    shortTitleKey: "onboardingGuide.mode.lightweight.shortTitle",
    descKey: "onboardingGuide.mode.lightweight.desc",
  },
  {
    id: ONBOARDING_MODE.AGENT,
    icon: AgentModeIcon,
    titleKey: "onboardingGuide.mode.agent.title",
    shortTitleKey: "onboardingGuide.mode.agent.shortTitle",
    descKey: "onboardingGuide.mode.agent.desc",
  },
  {
    id: ONBOARDING_MODE.LOCAL,
    icon: LocalModeIcon,
    titleKey: "onboardingGuide.mode.local.title",
    shortTitleKey: "onboardingGuide.mode.local.shortTitle",
    descKey: "onboardingGuide.mode.local.desc",
  },
];

export default function StepModeSelect({
  selectedMode,
  selectedModes,
  onSelectMode,
  onToggleMode,
  shortLabels = false,
  compact = false,
}) {
  const { t } = useI18n();
  const isMulti = Array.isArray(selectedModes);
  const isSelected = (id) =>
    isMulti ? selectedModes.includes(id) : selectedMode === id;
  const handlePick = (id) => {
    if (isMulti) {
      onToggleMode?.(id);
    } else {
      onSelectMode?.(id);
    }
  };
  const labelFor = (option) =>
    t(shortLabels ? option.shortTitleKey : option.titleKey);
  // APG radio group: arrows (both axes) move selection and focus, Home/End
  // jump to the ends. Multi-select is a checkbox group, so it keeps the
  // browser's native Tab order.
  const handleRadioKeyDown = (event) => {
    if (isMulti) return;
    const key = { ArrowDown: "ArrowRight", ArrowUp: "ArrowLeft" }[event.key] ?? event.key;
    const index = Math.max(
      MODE_OPTIONS.findIndex((option) => option.id === selectedMode),
      0,
    );
    const target = nextTabIndex(key, index, MODE_OPTIONS.length);
    if (target === null) return;
    event.preventDefault();
    onSelectMode?.(MODE_OPTIONS[target].id);
    event.currentTarget.querySelectorAll('[role="radio"]')[target]?.focus();
  };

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
          const active = isSelected(option.id);
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`onboarding-mode-tab-${option.id}`}
              onClick={() => handlePick(option.id)}
              className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs outline-none transition-colors ${FOCUS_CLASS} ${
                active
                  ? "bg-white/[0.12] font-medium text-neutral-100"
                  : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
              }`}
            >
              <Icon size={16} active={active} />
              <span className="truncate">{labelFor(option)}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role={isMulti ? "group" : "radiogroup"}
      aria-label={t("onboardingGuide.mode.label")}
      data-testid="onboarding-mode-grid"
      onKeyDown={handleRadioKeyDown}
      className="grid grid-cols-1 gap-2 sm:grid-cols-3"
    >
      {MODE_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = isSelected(option.id);
        return (
          <button
            key={option.id}
            type="button"
            role={isMulti ? "checkbox" : "radio"}
            aria-checked={active}
            tabIndex={isMulti ? undefined : active ? 0 : -1}
            data-testid={`onboarding-mode-option-${option.id}`}
            onClick={() => handlePick(option.id)}
            className={`relative flex min-h-[144px] min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border p-4 text-center transition-colors ${FOCUS_CLASS} ${
              active
                ? "border-white/20 bg-white/[0.1]"
                : "border-transparent bg-white/[0.04] hover:bg-white/[0.07]"
            }`}
          >
            {isMulti && active ? (
              <span
                aria-hidden="true"
                className="absolute right-2.5 top-2.5 flex size-4 items-center justify-center rounded-full bg-white text-black"
              >
                <IconCheck size={10} strokeWidth={3} />
              </span>
            ) : null}
            <span
              aria-hidden="true"
              className={`flex size-10 items-center justify-center transition-colors ${
                active ? "text-white" : "text-neutral-200"
              }`}
            >
              <Icon size={40} active={active} />
            </span>
            <span className="max-w-full text-xs font-medium text-neutral-100">
              {labelFor(option)}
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
  selectedMode: PropTypes.string,
  selectedModes: PropTypes.arrayOf(PropTypes.string),
  onSelectMode: PropTypes.func,
  onToggleMode: PropTypes.func,
  shortLabels: PropTypes.bool,
  compact: PropTypes.bool,
};
