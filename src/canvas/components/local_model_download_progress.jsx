import PropTypes from "prop-types";

/**
 * Coarse 10% step for the polite live announcement: progress polls every
 * 600 ms, and announcing every tick would spam screen readers.
 */
export function announcementPercent(percent) {
  const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  return Math.floor(value / 10) * 10;
}

/** Accessible download progress: visible bar + percent, polite announcements. */
export default function LocalModelDownloadProgress({ percent, t }) {
  const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const announced = announcementPercent(value);
  const label = t("localEngine.panel.downloading", { percent: value });
  return (
    <div className="flex flex-col gap-1">
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-label={label}
        data-testid="local-engine-download-progress"
        className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]"
      >
        <div
          className="h-full rounded-full bg-[#a7ffd4] transition-all"
          style={{ width: `${Math.max(4, value)}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[10px] text-neutral-500">
        <span>{label}</span>
        <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {t("localEngine.panel.downloading", { percent: announced })}
        </span>
      </div>
    </div>
  );
}

LocalModelDownloadProgress.propTypes = {
  percent: PropTypes.number,
  t: PropTypes.func.isRequired,
};
