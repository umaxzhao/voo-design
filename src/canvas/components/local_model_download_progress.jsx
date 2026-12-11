import PropTypes from "prop-types";

/**
 * Coarse 10% step for the polite live announcement: progress polls every
 * 600 ms, and announcing every tick would spam screen readers.
 */
export function announcementPercent(percent) {
  const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  return Math.floor(value / 10) * 10;
}

/** Human-readable transfer size (GiB-family, matching the model library). */
export function formatDownloadSize(bytes) {
  const value = Number(bytes) || 0;
  if (value <= 0) return "0 B";
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${Math.round(value)} B`;
}

/** Bytes per second between two progress samples; 0 when nothing advanced. */
export function downloadSpeedBytesPerSecond(previous, next) {
  if (!previous || !next) return 0;
  const elapsedMs = (Number(next?.at) || 0) - (Number(previous?.at) || 0);
  const deltaBytes =
    (Number(next?.downloadedBytes) || 0) - (Number(previous?.downloadedBytes) || 0);
  if (!(elapsedMs > 0) || !(deltaBytes > 0)) return 0;
  return (deltaBytes * 1000) / elapsedMs;
}

/** Exponentially smoothed speed so the byte counter and ETA do not jitter. */
export function smoothSpeedBytesPerSecond(previous, sample, alpha = 0.3) {
  const next = Number(sample) || 0;
  const prior = Number(previous) || 0;
  if (next <= 0) return prior > 0 ? prior : 0;
  if (prior <= 0) return next;
  const weight = Math.max(0, Math.min(1, Number(alpha) || 0.3));
  return prior * (1 - weight) + next * weight;
}

/** Seconds until the remaining bytes arrive at the current speed; 0 if unknown. */
export function estimateEtaSeconds({ downloadedBytes, totalBytes, speedBytesPerSecond } = {}) {
  const remaining = (Number(totalBytes) || 0) - (Number(downloadedBytes) || 0);
  const speed = Number(speedBytesPerSecond) || 0;
  if (!(remaining > 0) || !(speed > 0)) return 0;
  return remaining / speed;
}

/** "~2 min left" style ETA; empty when the speed or remaining size is unknown. */
export function formatEtaSeconds(seconds) {
  const value = Math.round(Number(seconds) || 0);
  if (!(value > 0)) return "";
  if (value < 60) return `~${value}s left`;
  const minutes = Math.round(value / 60);
  if (minutes < 60) return `~${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `~${hours} h ${rest} min left` : `~${hours} h left`;
}

/** Accessible download progress: visible bar + percent + bytes and speed. */
export default function LocalModelDownloadProgress({
  percent,
  downloadedBytes = 0,
  totalBytes = 0,
  speedBytesPerSecond = 0,
  paused = false,
  t,
}) {
  const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const announced = announcementPercent(value);
  const label = paused
    ? t("localEngine.panel.paused")
    : t("localEngine.panel.downloading", { percent: value });
  const eta = paused
    ? ""
    : formatEtaSeconds(
        estimateEtaSeconds({ downloadedBytes, totalBytes, speedBytesPerSecond }),
      );
  const transfer = downloadedBytes
    ? `${formatDownloadSize(downloadedBytes)} / ${formatDownloadSize(totalBytes)}${
        !paused && speedBytesPerSecond > 0
          ? ` · ${formatDownloadSize(speedBytesPerSecond)}/s`
          : ""
      }${eta ? ` · ${eta}` : ""}`
    : "";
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
      <div className="flex items-center justify-between gap-3 text-[10px] text-neutral-500">
        <span className="min-w-0 flex-1 break-words">
          {label}
          {transfer ? ` · ${transfer}` : ""}
        </span>
        <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {paused ? label : t("localEngine.panel.downloading", { percent: announced })}
        </span>
      </div>
    </div>
  );
}

LocalModelDownloadProgress.propTypes = {
  percent: PropTypes.number,
  downloadedBytes: PropTypes.number,
  totalBytes: PropTypes.number,
  speedBytesPerSecond: PropTypes.number,
  paused: PropTypes.bool,
  t: PropTypes.func.isRequired,
};
