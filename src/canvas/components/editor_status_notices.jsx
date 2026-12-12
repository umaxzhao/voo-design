import React from "react";
import PropTypes from "prop-types";
import { Loader2 } from "lucide-react";
import AiRepairDownloadDialog from "./ai_repair_download_dialog.jsx";
import { LiveAnnouncer, useLiveMessages } from "./live_announcer.jsx";

/** Existing status messages share rendering, while their timers stay in the host. */
export default function EditorStatusNotices({
  savedNotice, exportNotice, applyError, persistQuota,
  setPersistQuota, imageActionError, aiErrorText, setAiErrorText,
  splitLayersError, aiRepairDownload, engine, mattingDownload,
  downloadMattingModel, cancelMattingModelDownload, regionHint, regionHintTone,
  regionHintFading, imageActionPending = false, importNotice = null, t,
}) {
  const savedText = savedNotice
    ? typeof savedNotice === "string"
      ? savedNotice.startsWith("✓")
        ? savedNotice.slice(1).trim()
        : `${savedNotice} ${t("editor.saved")}`
      : t("editor.saved")
    : "";
  const exportText = exportNotice
    ? Array.isArray(exportNotice) && exportNotice.length > 0
      ? t(
          typeof exportNotice[0] === "string"
            ? `editor.exportWarning.${exportNotice[0]}`
            : exportNotice[0]?.code
              ? `editor.exportWarning.${exportNotice[0].code}`
              : "editor.exportHtml3dWarning",
        )
      : typeof exportNotice === "string"
        ? t(exportNotice)
        : t("editor.exportHtml3dWarning")
    : "";
  const applyText = applyError
    ? applyError === "quotaExceeded"
      ? t("error.quotaExceeded")
      : typeof applyError === "string" && applyError !== "true"
        ? t(applyError)
        : t("editor.applyError")
    : "";
  const quotaText = persistQuota ? t("editor.storage.persistQuotaWarning") : "";
  const imageActionText = imageActionError ? t(imageActionError) : "";
  const aiError = aiErrorText && !imageActionError ? aiErrorText : "";
  const splitText = splitLayersError
    ? t(
        splitLayersError === "extensionRequired" || splitLayersError === "hostUnavailable"
          ? "editor.taskbar.splitLayersUnavailableWeb"
          : splitLayersError === "noLayersIdentified"
            ? "editor.taskbar.splitNoLayers"
            : "editor.taskbar.splitError",
      )
    : "";
  const regionText = regionHint ? t(regionHint) : "";
  // One ordered, deduplicated announcement channel; the visible toasts below
  // stay interactive but no longer announce themselves.
  const liveMessages = useLiveMessages(
    [
      savedText && { text: savedText, politeness: "polite" },
      exportText && { text: exportText, politeness: "polite" },
      applyText && { text: applyText, politeness: "assertive" },
      quotaText && { text: quotaText, politeness: "assertive" },
      imageActionText && { text: imageActionText, politeness: "assertive" },
      aiError && { text: aiError, politeness: "assertive" },
      splitText && { text: splitText, politeness: "assertive" },
      regionText && {
        text: regionText,
        politeness: regionHintTone === "error" ? "assertive" : "polite",
      },
    ].filter(Boolean),
  );
  return <>
        <LiveAnnouncer messages={liveMessages} />
        {imageActionPending ? <div role="status" data-testid="editor-image-action-loading"
          className="pointer-events-none absolute top-28 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1 font-mono text-[11px] text-neutral-300 shadow-pop backdrop-blur-md">
          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
          {t("common.loading")}
        </div> : null}
        {savedNotice ? (
          <div
            role="status"
            aria-live="off"
            className="absolute top-28 left-1/2 z-50 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1 text-[11px] font-mono text-[#a7ffd4] shadow-pop backdrop-blur-md"
          >
            ✓ {savedText}
          </div>
        ) : null}

        {exportNotice ? (
          <div
            role="status"
            aria-live="off"
            className="absolute top-28 left-1/2 z-50 rounded-xl bg-surface-raised px-3 py-2 text-[11px] text-amber-300 shadow-pop"
          >
            {exportText}
          </div>
        ) : null}

        {importNotice?.items?.length ? (
          (() => {
            const visible = importNotice.items.slice(0, 10);
            const rest = importNotice.items.slice(10);
            return (
          <details
            role="status"
            data-testid="editor-import-notice"
            className="absolute top-28 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-surface-raised px-3 py-2 text-[11px] text-amber-300 shadow-pop"
          >
            <summary className="cursor-pointer">
              {t("editor.importWarning", { count: importNotice.items.length })}
            </summary>
            <ul className="mt-1 flex flex-col gap-0.5 text-[10px] text-amber-200/80">
              {visible.map((item) => (
                <li key={`${item.reason}|${item.fileName}`}>
                  {t(`editor.importWarningReason.${item.reason}`)}
                  {item.fileName ? <span className="ml-1 opacity-60">{item.fileName}</span> : null}
                </li>
              ))}
              {rest.length ? (
                <li>
                  <details>
                    <summary className="cursor-pointer">
                      {t("editor.importWarningMore", { count: rest.length })}
                    </summary>
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {rest.map((item) => (
                        <li key={`${item.reason}|${item.fileName}`}>
                          {t(`editor.importWarningReason.${item.reason}`)}
                          {item.fileName ? <span className="ml-1 opacity-60">{item.fileName}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ) : null}
            </ul>
          </details>
            );
          })()
        ) : null}

        {applyError ? (
          <div
            role="alert"
            aria-live="off"
            className="absolute top-28 left-1/2 z-50 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1 text-[11px] font-mono text-rose-300 shadow-pop backdrop-blur-md"
          >
            {applyText}
          </div>
        ) : null}

        {persistQuota ? (
          <div
            role="alert"
            aria-live="off"
            className="absolute top-40 left-1/2 z-50 -translate-x-1/2 flex max-w-[520px] items-center gap-2 rounded-xl bg-rose-500/10 px-3 py-1.5 text-[11px] font-mono text-rose-400 shadow-pop backdrop-blur-md"
          >
            <span
              aria-hidden
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400"
            />
            <span>{quotaText}</span>
            <button
              type="button"
              onClick={() => setPersistQuota(null)}
              className="shrink-0 rounded-lg px-1.5 py-0.5 text-[11px] text-rose-300 transition-colors hover:bg-rose-500/10 hover:text-rose-200"
            >
              {t("error.dismiss")}
            </button>
          </div>
        ) : null}

        {imageActionError ? (
          <div
            role="alert"
            aria-live="off"
            className="absolute top-28 left-1/2 z-50 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1 text-[11px] font-mono text-rose-300 shadow-pop backdrop-blur-md"
          >
            {imageActionText}
          </div>
        ) : null}

        {aiError ? (
          <div
            role="alert"
            aria-live="off"
            data-testid="editor-ai-error"
            className="absolute top-28 left-1/2 z-50 flex max-w-[min(32rem,90%)] -translate-x-1/2 items-center gap-2 rounded-xl bg-black/60 px-3.5 py-1.5 text-[11px] font-mono text-rose-300 shadow-pop backdrop-blur-md"
          >
            <span className="min-w-0">{aiError}</span>
            <button
              type="button"
              onClick={() => setAiErrorText(null)}
              aria-label={t("error.dismiss")}
              className="shrink-0 rounded-lg px-1 text-rose-300 transition-colors hover:bg-rose-500/10 hover:text-rose-200"
            >
              ✕
            </button>
          </div>
        ) : null}

        {splitLayersError ? (
          <div
            role="alert"
            aria-live="off"
            // One step below imageActionError's top-28: both can fire from the
            // same click on the taskbar, and stacked at the same offset the
            // second toast lands exactly on the first.
            className="absolute top-36 left-1/2 z-50 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1 text-[11px] font-mono text-rose-300 shadow-pop backdrop-blur-md"
          >
            {splitText}
          </div>
        ) : null}

        {aiRepairDownload ? (
          <AiRepairDownloadDialog
            state={aiRepairDownload}
            onDownload={() => void engine?.downloadAiRepairModel?.()}
            onCancel={() => engine?.cancelAiRepairDownload?.()}
          />
        ) : null}

        {mattingDownload ? (
          <AiRepairDownloadDialog
            state={{ ...mattingDownload, kind: "matting" }}
            onDownload={() => void downloadMattingModel()}
            onCancel={cancelMattingModelDownload}
          />
        ) : null}

        {regionHint ? (
          regionHintTone === "error" ? (
            <div
              role="alert"
              aria-live="off"
              className={`absolute top-28 left-1/2 z-50 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1 text-[11px] font-mono text-rose-300 shadow-pop backdrop-blur-md transition-opacity duration-300 ${
                regionHintFading ? "opacity-0" : "opacity-100"
              }`}
            >
              {regionText}
            </div>
          ) : (
            <div
              role="status"
              aria-live="off"
              className={`pointer-events-none absolute top-28 left-1/2 z-50 -translate-x-1/2 text-center text-[12px] font-mono text-neutral-100 shadow-pop transition-opacity duration-300 ${
                regionHintFading ? "opacity-0" : "opacity-100"
              }`}
            >
              {regionText}
            </div>
          )
        ) : null}

  </>;
}
const noticeType = PropTypes.oneOfType([PropTypes.bool, PropTypes.string, PropTypes.array, PropTypes.object]);
EditorStatusNotices.propTypes = {
  savedNotice: noticeType,
  exportNotice: noticeType,
  applyError: noticeType,
  persistQuota: PropTypes.shape({ source: PropTypes.string.isRequired }),
  setPersistQuota: PropTypes.func.isRequired,
  imageActionError: PropTypes.string,
  imageActionPending: PropTypes.bool,
  aiErrorText: PropTypes.string,
  setAiErrorText: PropTypes.func.isRequired,
  splitLayersError: PropTypes.string,
  aiRepairDownload: PropTypes.object,
  engine: PropTypes.object,
  mattingDownload: PropTypes.object,
  downloadMattingModel: PropTypes.func.isRequired,
  cancelMattingModelDownload: PropTypes.func.isRequired,
  regionHint: PropTypes.string,
  regionHintTone: PropTypes.string,
  regionHintFading: PropTypes.bool,
  importNotice: PropTypes.shape({ items: PropTypes.arrayOf(PropTypes.shape({ reason: PropTypes.string, fileName: PropTypes.string })), extra: PropTypes.number }),
  t: PropTypes.func.isRequired,
};
