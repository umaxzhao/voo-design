import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { Download, Layers } from "lucide-react";
import { useI18n } from "../../use_i18n.js";
import { assetUrl } from "../../asset_url.js";
import { detectHostedWebImageBridge } from "../../agent/web_image_gen.js";
import { TheSvgIcon } from "../thesvg_icon.jsx";
import { LIGHTWEIGHT_WEB_PLATFORM } from "./onboarding_state.js";

const PLATFORM_OPTIONS = [
  {
    id: LIGHTWEIGHT_WEB_PLATFORM.GEMINI,
    brand: "gemini",
    titleKey: "onboardingGuide.lightweight.gemini",
    descKey: "onboardingGuide.lightweight.geminiDesc",
  },
  {
    id: LIGHTWEIGHT_WEB_PLATFORM.CHATGPT,
    brand: "chatgpt",
    titleKey: "onboardingGuide.lightweight.chatgpt",
    descKey: "onboardingGuide.lightweight.chatgptDesc",
  },
  {
    id: LIGHTWEIGHT_WEB_PLATFORM.NONE,
    brand: null,
    titleKey: "onboardingGuide.lightweight.none",
    descKey: "onboardingGuide.lightweight.noneDesc",
  },
];

export default function StepLightweightConfig({ platform, onSelectPlatform }) {
  const { t } = useI18n();
  const [extensionConnected, setExtensionConnected] = useState(false);

  useEffect(() => {
    let active = true;
    detectHostedWebImageBridge()
      .then((bridge) => {
        if (active) setExtensionConnected(Boolean(bridge?.webImageGenerate));
      })
      .catch(() => {
        if (active) setExtensionConnected(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const needsExtension = platform !== LIGHTWEIGHT_WEB_PLATFORM.NONE;

  return (
    <div data-testid="onboarding-lightweight-config" className="flex flex-col gap-3">
      <div
        role="radiogroup"
        aria-label={t("onboardingGuide.lightweight.platformLabel")}
        className="flex flex-col gap-2"
      >
        {PLATFORM_OPTIONS.map((option) => {
          const active = platform === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`onboarding-lightweight-platform-${option.id}`}
              onClick={() => onSelectPlatform(option.id)}
              className={`flex items-center gap-3 rounded-2xl p-3.5 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                active
                  ? "bg-white/[0.1] ring-1 ring-[#a7ffd4]/50"
                  : "bg-white/[0.04] hover:bg-white/[0.07]"
              }`}
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-black text-neutral-200">
                {option.brand ? (
                  <TheSvgIcon brand={option.brand} size={18} />
                ) : (
                  <Layers size={16} strokeWidth={1.5} aria-hidden="true" />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-xs font-medium text-neutral-100">
                  {t(option.titleKey)}
                </span>
                <span className="text-[11px] leading-relaxed text-neutral-400">
                  {t(option.descKey)}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {needsExtension ? (
        <div
          data-testid="onboarding-chrome-extension-card"
          className="flex flex-col gap-2.5 rounded-2xl bg-white/[0.04] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TheSvgIcon brand="chrome" size={16} />
              <span className="text-xs font-medium text-neutral-100">
                {t("onboardingGuide.lightweight.extTitle")}
              </span>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                extensionConnected
                  ? "bg-emerald-500/10 text-emerald-400"
                  : "bg-white/[0.08] text-neutral-300"
              }`}
            >
              {t(
                extensionConnected
                  ? "onboardingGuide.lightweight.extConnected"
                  : "onboardingGuide.lightweight.extNotDetected",
              )}
            </span>
          </div>

          <div className="flex flex-col gap-1 text-[11px] leading-relaxed text-neutral-400">
            <span>{t("onboardingGuide.lightweight.extStep1")}</span>
            <span>{t("onboardingGuide.lightweight.extStep2")}</span>
            <span>{t("onboardingGuide.lightweight.extStep3")}</span>
          </div>

          <a
            href={assetUrl("downloads/voo-chrome-extension.zip")}
            download="voo-chrome-extension.zip"
            data-testid="onboarding-download-chrome-ext"
            className="inline-flex h-8 w-fit items-center gap-1.5 rounded-lg bg-white px-3 text-[11px] font-medium text-black transition-colors hover:bg-neutral-200"
          >
            <Download size={13} strokeWidth={1.7} aria-hidden="true" />
            <span>{t("onboardingGuide.lightweight.extDownload")}</span>
          </a>
        </div>
      ) : null}
    </div>
  );
}

StepLightweightConfig.propTypes = {
  platform: PropTypes.string.isRequired,
  onSelectPlatform: PropTypes.func.isRequired,
};
