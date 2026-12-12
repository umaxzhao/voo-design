import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { Download, FaceSlightlyFrowning } from "lucide-react";
import { IconCheck } from "../../icons.jsx";
import { useI18n } from "../../use_i18n.js";
import { assetUrl } from "../../asset_url.js";
import { detectHostedWebImageBridge } from "../../agent/web_image_gen.js";
import { TheSvgIcon } from "../thesvg_icon.jsx";
import { ProviderLogo } from "../provider_icons.jsx";
import { PROVIDER_ID } from "../../../shared/providers.js";
import { LIGHTWEIGHT_WEB_PLATFORM } from "./onboarding_state.js";
import { applyAccountCloudDefaults } from "./account_defaults.js";
import VooCloudLoginInline from "./voo_cloud_login_inline.jsx";

const FOCUS_CLASS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40";

const VOO_CLOUD_OPTION = {
  id: LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD,
  brand: "voo-cloud",
  titleKey: "onboardingGuide.lightweight.vooCloud",
  descKey: "onboardingGuide.lightweight.vooCloudDesc",
};

// Gemini is first: it is the recommended zero-config path.
const BROWSER_PLATFORM_OPTIONS = [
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
];

const NONE_OPTION = {
  id: LIGHTWEIGHT_WEB_PLATFORM.NONE,
  brand: null,
  titleKey: "onboardingGuide.lightweight.none",
  descKey: "onboardingGuide.lightweight.noneDesc",
};

export function normalizeLightweightPlatforms(value) {
  if (Array.isArray(value)) {
    const clean = value.filter((item) => item && item !== LIGHTWEIGHT_WEB_PLATFORM.NONE);
    return clean.length > 0 ? clean : [LIGHTWEIGHT_WEB_PLATFORM.NONE];
  }
  if (!value || value === LIGHTWEIGHT_WEB_PLATFORM.NONE) {
    return [LIGHTWEIGHT_WEB_PLATFORM.NONE];
  }
  return [String(value)];
}

/** Browser-backed platforms need the Chrome extension before continuing. */
export function lightweightNeedsExtension(platform) {
  return normalizeLightweightPlatforms(platform).some(
    (item) =>
      item === LIGHTWEIGHT_WEB_PLATFORM.GEMINI ||
      item === LIGHTWEIGHT_WEB_PLATFORM.CHATGPT,
  );
}

export function toggleLightweightPlatform(current, targetId) {
  if (targetId === LIGHTWEIGHT_WEB_PLATFORM.NONE) {
    return LIGHTWEIGHT_WEB_PLATFORM.NONE;
  }
  const active = new Set(
    normalizeLightweightPlatforms(current).filter(
      (item) => item !== LIGHTWEIGHT_WEB_PLATFORM.NONE,
    ),
  );
  if (active.has(targetId)) {
    active.delete(targetId);
  } else {
    active.add(targetId);
  }
  const list = [...active];
  if (list.length === 0) return LIGHTWEIGHT_WEB_PLATFORM.NONE;
  return list.length === 1 ? list[0] : list;
}

export default function StepLightweightConfig({
  platform,
  onSelectPlatform,
  onExtensionStateChange = undefined,
}) {
  const { t } = useI18n();
  const [extensionConnected, setExtensionConnected] = useState(false);
  const onExtensionStateChangeRef = useRef(onExtensionStateChange);
  onExtensionStateChangeRef.current = onExtensionStateChange;

  useEffect(() => {
    let active = true;
    detectHostedWebImageBridge()
      .then((bridge) => {
        if (!active) return;
        const connected = Boolean(bridge?.webImageGenerate);
        setExtensionConnected(connected);
        onExtensionStateChangeRef.current?.(connected);
      })
      .catch(() => {
        if (!active) return;
        setExtensionConnected(false);
        onExtensionStateChangeRef.current?.(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const recheckExtension = async () => {
    const bridge = await detectHostedWebImageBridge().catch(() => null);
    const connected = Boolean(bridge?.webImageGenerate);
    setExtensionConnected(connected);
    onExtensionStateChangeRef.current?.(connected);
  };

  const selectedList = normalizeLightweightPlatforms(platform);
  const vooCloudSelected = selectedList.includes(LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD);
  const needsExtension = lightweightNeedsExtension(platform);

  const renderPlatformOption = (option) => {
    const active = selectedList.includes(option.id);
    return (
      <button
        key={option.id}
        type="button"
        role="checkbox"
        aria-checked={active}
        data-testid={`onboarding-lightweight-platform-${option.id}`}
        onClick={() => {
          const next = toggleLightweightPlatform(platform, option.id);
          onSelectPlatform(next);
          if (
            option.id === LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD &&
            normalizeLightweightPlatforms(next).includes(LIGHTWEIGHT_WEB_PLATFORM.VOO_CLOUD)
          ) {
            void applyAccountCloudDefaults({ force: true }).catch(() => {});
          }
        }}
        className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${FOCUS_CLASS} ${
          active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-black text-neutral-100"
          >
            {option.brand === "voo-cloud" ? (
              <ProviderLogo providerId={PROVIDER_ID.CREDITS} size={18} />
            ) : option.brand ? (
              <TheSvgIcon brand={option.brand} size={18} />
            ) : (
              <FaceSlightlyFrowning size={16} strokeWidth={1.5} />
            )}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-medium text-neutral-100">
              {t(option.titleKey)}
            </span>
            <span className="truncate text-[10px] text-neutral-400">
              {t(option.descKey)}
            </span>
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`flex size-4 shrink-0 items-center justify-center rounded-md ${
            active ? "bg-white text-black" : "bg-white/[0.08]"
          }`}
        >
          {active ? <IconCheck size={10} strokeWidth={3} /> : null}
        </span>
      </button>
    );
  };

  return (
    <div data-testid="onboarding-lightweight-config" className="flex flex-col gap-3">
      <div
        role="group"
        aria-label={t("onboardingGuide.lightweight.platformLabel")}
        className="flex flex-col gap-3"
      >
        {/* Zero-config browser accounts first; Gemini is the recommended one. */}
        <div
          data-testid="onboarding-browser-platform-group"
          className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-white/[0.04]"
        >
          {BROWSER_PLATFORM_OPTIONS.map(renderPlatformOption)}
        </div>

        {/* Sign-in cloud and canvas-only stay together below the browser path. */}
        <div
          data-testid="onboarding-fallback-platform-group"
          className="overflow-hidden rounded-2xl bg-white/[0.04]"
        >
          <div data-testid="onboarding-voo-cloud-card">
            {renderPlatformOption(VOO_CLOUD_OPTION)}
            {vooCloudSelected ? (
              <div className="border-t border-white/[0.06]">
                <VooCloudLoginInline
                  embedded
                  onSignedIn={() => void applyAccountCloudDefaults({ force: true }).catch(() => {})}
                />
              </div>
            ) : null}
          </div>
          <div className="border-t border-white/[0.06]">
            {renderPlatformOption(NONE_OPTION)}
          </div>
        </div>
      </div>

      {needsExtension ? (
        <div
          data-testid="onboarding-chrome-extension-card"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-black/40 px-4 py-3"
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

          <div className="flex shrink-0 items-center gap-1.5">
            {!extensionConnected ? (
              <button
                type="button"
                data-testid="onboarding-recheck-chrome-ext"
                onClick={() => void recheckExtension()}
                className={`inline-flex h-8 items-center rounded-lg px-2.5 text-[11px] font-medium text-neutral-300 transition-colors hover:bg-white/[0.08] hover:text-neutral-100 ${FOCUS_CLASS}`}
              >
                {t("onboardingGuide.lightweight.extRecheck")}
              </button>
            ) : null}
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
        </div>
      ) : null}
    </div>
  );
}

StepLightweightConfig.propTypes = {
  platform: PropTypes.oneOfType([
    PropTypes.string,
    PropTypes.arrayOf(PropTypes.string),
  ]).isRequired,
  onSelectPlatform: PropTypes.func.isRequired,
  onExtensionStateChange: PropTypes.func,
};
