import { X } from "lucide-react";

/** First line only, bounded: an error message must not become a stack dump. */
export function cleanReason(reason) {
  return String(reason ?? "").split("\n")[0].trim().slice(0, 160);
}

/** Inline alert shown when a recent item cannot be opened; cleared by the next successful open or by the reader. */
export function WelcomeOpenNotice({ t, notice, onDismiss }) {
  if (!notice) return null;
  return (
    <div
      role="alert"
      className="mx-4 lg:mx-8 mt-3 flex items-start gap-2 rounded-xl bg-rose-400/10 px-4 py-2.5 text-xs text-rose-400"
    >
      <p className="min-w-0 flex-1">{t(notice.key, { reason: cleanReason(notice.reason) })}</p>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("welcome.notice.dismiss")}
          className="shrink-0 rounded-md p-1 outline-none transition-colors hover:bg-rose-400/15 focus-visible:ring-2 focus-visible:ring-[#a7ffd4]/40"
        >
          <X size={12} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
