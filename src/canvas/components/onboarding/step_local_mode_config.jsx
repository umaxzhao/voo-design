import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { Image as ImageIcon, MessageSquare, Scissors } from "lucide-react";
import { useI18n } from "../../use_i18n.js";
import { detectBrowserHardwareEstimate } from "../../../shared/local_engine_contract.js";
import { discoverVooLocalEngine } from "../../../shared/voo_engine_client.js";

const LOCAL_CAPABILITIES = [
  { id: "llm", icon: MessageSquare, labelKey: "onboardingGuide.localMode.capLlm" },
  { id: "matting", icon: Scissors, labelKey: "onboardingGuide.localMode.capMatting" },
  { id: "media", icon: ImageIcon, labelKey: "onboardingGuide.localMode.capMedia" },
];

export default function StepLocalModeConfig({ onOpenLocalModels }) {
  const { t } = useI18n();
  const [engineConnected, setEngineConnected] = useState(false);
  const [hardware, setHardware] = useState(() => detectBrowserHardwareEstimate());

  useEffect(() => {
    let active = true;
    discoverVooLocalEngine()
      .then((res) => {
        if (!active) return;
        setEngineConnected(Boolean(res?.connected));
        if (res?.hardware) setHardware(res.hardware);
      })
      .catch(() => {
        if (active) setEngineConnected(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const tier = hardware?.tier || "low";
  const tierKey =
    tier === "high"
      ? "localEngine.hardware.recommendHigh"
      : tier === "medium"
        ? "localEngine.hardware.recommendMedium"
        : "localEngine.hardware.recommendLow";

  return (
    <div data-testid="onboarding-local-mode-config" className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {LOCAL_CAPABILITIES.map((cap) => {
          const Icon = cap.icon;
          return (
            <div
              key={cap.id}
              className="flex min-h-[116px] min-w-0 flex-col items-center justify-center gap-2 rounded-2xl bg-white/[0.04] p-3 text-center"
            >
              <span
                aria-hidden="true"
                className="flex size-7 items-center justify-center text-neutral-100"
              >
                <Icon size={22} strokeWidth={1.5} />
              </span>
              <span className="max-w-full text-xs font-medium text-neutral-100">
                {t(cap.labelKey)}
              </span>
              <span
                className={`text-[11px] ${
                  engineConnected ? "text-[#a7ffd4]" : "text-neutral-400"
                }`}
              >
                {t(
                  engineConnected
                    ? "onboardingGuide.localMode.engineConnected"
                    : "onboardingGuide.localMode.engineOffline",
                )}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.04] px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-medium text-neutral-100">
            {t("onboardingGuide.localMode.perfTitle")} · {t(tierKey)}
          </span>
          <span className="text-[11px] text-neutral-400">
            {t("onboardingGuide.localMode.perfDesc")}
          </span>
        </div>
        {onOpenLocalModels ? (
          <button
            type="button"
            data-testid="onboarding-open-local-models-btn"
            onClick={onOpenLocalModels}
            className="shrink-0 rounded-lg bg-white/[0.08] px-3 py-1.5 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-white/[0.14]"
          >
            {t("onboardingGuide.localMode.openLocalModels")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

StepLocalModeConfig.propTypes = {
  onOpenLocalModels: PropTypes.func,
};
