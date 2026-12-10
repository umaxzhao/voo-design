import PropTypes from "prop-types";

/**
 * Non-blocking notice shown when a layer mutation was rejected because
 * another window changed the document first. The revision token has already
 * been refreshed, so retrying the same prompt can succeed.
 */
export default function StaleDocumentNotice({ notice, onDismiss, t }) {
  if (!notice) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="agent-stale-document-notice"
      data-revision={notice.actualRevision ?? ""}
      className="mx-4 mb-2 flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200"
    >
      <span className="min-w-0 flex-1 break-words">{t("agent.staleDocument.notice")}</span>
      <button
        type="button"
        aria-label={t("agent.staleDocument.dismiss")}
        onClick={onDismiss}
        className="shrink-0 rounded-md px-1.5 py-0.5 text-amber-200/70 transition-colors hover:bg-white/10 hover:text-amber-100"
      >
        ×
      </button>
    </div>
  );
}

StaleDocumentNotice.propTypes = {
  notice: PropTypes.shape({
    expectedRevision: PropTypes.string,
    actualRevision: PropTypes.string,
  }),
  onDismiss: PropTypes.func,
  t: PropTypes.func.isRequired,
};
