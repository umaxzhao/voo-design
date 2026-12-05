import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import PropTypes from "prop-types";
import { Check, Copy, Download, RefreshCw, X } from "lucide-react";
import { assetUrl } from "../asset_url.js";
import { useI18n } from "../use_i18n.js";
import { ProviderLogo } from "./provider_icons.jsx";

const EXTENSIONS_URL = "chrome://extensions";
const EXTENSION_ZIP_PATH = "downloads/voo-chrome-extension.zip";

export default function ChromeExtensionGuideModal({
  open,
  platform = "chatgpt",
  onClose,
  onRecheck,
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notFoundHint, setNotFoundHint] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setChecking(false);
      setNotFoundHint(false);
      return undefined;
    }
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const platformName = platform === "gemini" ? "Gemini" : "ChatGPT";
  const downloadHref = assetUrl(EXTENSION_ZIP_PATH);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard?.writeText(EXTENSIONS_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleRecheck = async () => {
    if (checking || !onRecheck) return;
    setChecking(true);
    setNotFoundHint(false);
    try {
      const ok = await onRecheck();
      if (!ok) setNotFoundHint(true);
    } finally {
      setChecking(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("extensionGuide.title")}
        data-testid="chrome-extension-guide-modal"
        className="w-full max-w-md rounded-2xl bg-[#181818] p-5 text-neutral-100 shadow-pop"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ProviderLogo providerId={platform} size={18} />
            <h2 className="text-[15px] font-medium text-neutral-100 truncate">
              {t("extensionGuide.title")}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("extensionGuide.close")}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-100"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>

        <p className="mt-2.5 text-[12px] leading-relaxed text-neutral-400">
          {t("extensionGuide.subtitle", { platform: platformName })}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <a
            href={downloadHref}
            download="voo-chrome-extension.zip"
            data-testid="chrome-extension-download-btn"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-white px-3.5 text-[12px] font-medium text-black transition-colors hover:bg-neutral-200"
          >
            <Download size={13} strokeWidth={1.75} />
            <span>{t("extensionGuide.download")}</span>
          </a>
          <button
            type="button"
            onClick={handleCopyUrl}
            data-testid="chrome-extension-copy-url"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-neutral-800 px-3 text-[11px] font-mono text-neutral-200 transition-colors hover:bg-neutral-700"
          >
            {copied ? <Check size={12} strokeWidth={1.75} /> : <Copy size={12} strokeWidth={1.5} />}
            <span>{copied ? t("extensionGuide.copied") : t("extensionGuide.copyUrl")}</span>
          </button>
        </div>

        <div className="mt-4 rounded-xl bg-neutral-900 p-3">
          <p className="text-[11px] font-medium text-neutral-200">
            {t("extensionGuide.stepsTitle")}
          </p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-neutral-400">
            <li>{t("extensionGuide.step1")}</li>
            <li>{t("extensionGuide.step2")}</li>
            <li>{t("extensionGuide.step3")}</li>
            <li>{t("extensionGuide.step4")}</li>
          </ol>
        </div>

        {notFoundHint ? (
          <p className="mt-3 text-[11px] text-amber-300">
            {t("extensionGuide.stillMissing")}
          </p>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleRecheck}
            disabled={checking}
            data-testid="chrome-extension-recheck-btn"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-neutral-800 px-3 text-[11px] font-medium text-neutral-200 transition-colors hover:bg-neutral-700 disabled:opacity-50"
          >
            <RefreshCw size={12} strokeWidth={1.5} className={checking ? "animate-spin" : ""} />
            <span>{checking ? t("extensionGuide.checking") : t("extensionGuide.recheck")}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-xl px-3 text-[11px] font-medium text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-200"
          >
            {t("extensionGuide.close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

ChromeExtensionGuideModal.propTypes = {
  open: PropTypes.bool.isRequired,
  platform: PropTypes.oneOf(["chatgpt", "gemini"]),
  onClose: PropTypes.func.isRequired,
  onRecheck: PropTypes.func,
};
