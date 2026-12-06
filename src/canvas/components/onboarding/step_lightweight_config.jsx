import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { Download, Layers } from "lucide-react";
import { IconCheck } from "../../icons.jsx";
import { useI18n } from "../../use_i18n.js";
import { assetUrl } from "../../asset_url.js";
import { detectHostedWebImageBridge } from "../../agent/web_image_gen.js";
import { TheSvgIcon } from "../thesvg_icon.jsx";
import { LIGHTWEIGHT_WEB_PLATFORM } from "./onboarding_state.js";

const FOCUS_CLASS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40";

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
        className="grid grid-cols-1 gap-2 sm:grid-cols-3"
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
              className={`relative flex min-h-[54px] min-w-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${FOCUS_CLASS} ${
                active ? "bg-white/[0.1]" : "bg-white/[0.04] hover:bg-white/[0.07]"
              }`}
            >
              <span
                aria-hidden="true"
                className="flex size-5 shrink-0 items-center justify-center text-neutral-100"
              >
                {option.brand ? (
                  <TheSvgIcon brand={option.brand} size={18} />
                ) : (
                  <Layers size={16} strokeWidth={1.5} />
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[11px] font-medium text-neutral-100">
                  {t(option.titleKey)}
                </span>
                <span className="truncate text-[10px] text-neutral-400">
                  {t(option.descKey)}
                </span>
              </span>
              {active ? (
                <span
                  aria-hidden="true"
                  className="flex size-4 shrink-0 items-center justify-center rounded-full bg-white text-black"
                >
                  <IconCheck size={10} strokeWidth={3} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {needsExtension ? (
        <div
          data-testid="onboarding-chrome-extension-card"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.04] px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <TheSvgIcon brand="chrome" size={18} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-xs font-medium text-neutral-100">
                {t("onboardingGuide.lightweight.extTitle")}
              </span>
              <span
                className={`text-[11px] ${
                  extensionConnected ? "text-[#a7ffd4]" : "text-neutral-400"
                }`}
              >
                {t(
                  extensionConnected
                    ? "onboardingGuide.lightweight.extConnected"
                    : "onboardingGuide.lightweight.extNotDetected",
                )}
              </span>
            </div>
          </div>

          <a
            href={assetUrl("downloads/voo-chrome-extension.zip")}
            download="voo-chrome-extension.zip"
            data-testid="onboarding-download-chrome-ext"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-white/[0.14]"
          >
            <Download size={13} strokeWidth={1.5} aria-hidden="true" />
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
