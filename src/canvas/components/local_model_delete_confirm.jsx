import PropTypes from "prop-types";
import { Button } from "./ui/button.jsx";
import { formatDownloadSize } from "./local_model_download_progress.jsx";

/**
 * Inline confirmation for deleting an installed model. Says what is removed,
 * how much disk it frees, and that it can be downloaded again.
 */
export default function LocalModelDeleteConfirm({
  modelName,
  sizeBytes = 0,
  disabledReason = "",
  onConfirm,
  onKeep,
  t,
}) {
  const size = formatDownloadSize(sizeBytes);
  return (
    <div
      role="alertdialog"
      aria-label={t("localEngine.panel.deleteConfirmTitle", { name: modelName })}
      data-testid="local-engine-delete-confirm"
      className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-100"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">
          {t("localEngine.panel.deleteConfirmTitle", { name: modelName })}
        </div>
        <div className="text-rose-200/80">
          {t("localEngine.panel.deleteConfirmBody", { size })}
        </div>
        {disabledReason ? (
          <div role="note" className="text-amber-300/90">
            {disabledReason}
          </div>
        ) : null}
      </div>
      <Button type="button" variant="ghost" onClick={onKeep}>
        {t("localEngine.panel.deleteKeep")}
      </Button>
      <Button
        type="button"
        disabled={Boolean(disabledReason)}
        title={disabledReason || undefined}
        onClick={onConfirm}
      >
        {t("localEngine.panel.deleteConfirm")}
      </Button>
    </div>
  );
}

LocalModelDeleteConfirm.propTypes = {
  modelName: PropTypes.string.isRequired,
  sizeBytes: PropTypes.number,
  disabledReason: PropTypes.string,
  onConfirm: PropTypes.func.isRequired,
  onKeep: PropTypes.func.isRequired,
  t: PropTypes.func.isRequired,
};
