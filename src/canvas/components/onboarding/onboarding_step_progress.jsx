import PropTypes from "prop-types";

/**
 * OnboardingStepProgress
 *
 * Smooth sliding indicator over a track of step slots for onboarding.
 * Non-draggable / status role="progressbar" with reduced-motion respect.
 */
export function OnboardingStepProgress({ stepIndex, steps, label }) {
  const total = steps.length;
  const current = Math.min(Math.max(stepIndex + 1, 1), total);
  const pct = total > 0 ? (current / total) * 100 : 0;

  return (
    <span
      data-testid="onboarding-step-indicator"
      data-step-count={total}
      role="progressbar"
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={current}
      className="relative block h-1 w-20 shrink-0 overflow-hidden rounded-full bg-white/10"
    >
      <span
        aria-hidden="true"
        className="block h-full rounded-full bg-[#a7ffd4] transition-[width] duration-300 ease-out motion-reduce:transition-none"
        style={{ width: `${pct}%` }}
      />
    </span>
  );
}

OnboardingStepProgress.propTypes = {
  stepIndex: PropTypes.number.isRequired,
  steps: PropTypes.arrayOf(PropTypes.string).isRequired,
  label: PropTypes.string,
};
