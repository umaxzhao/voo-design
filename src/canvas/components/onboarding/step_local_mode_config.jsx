import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { Cpu, Image as ImageIcon, MessageSquare, Scissors } from "lucide-react";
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
      {/* Performance callout */}
      <div className="flex flex-col gap-1.5 rounded-2xl bg-white/[0.04] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu size={15} strokeWidth={1.5} className="text-amber-300" aria-hidden="true" />
            <span className="text-xs font-medium text-neutral-100">
              {t("onboardingGuide.localMode.perfTitle")}
            </span>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
              tier === "high"
                ? "bg-emerald-500/10 text-emerald-400"
                : tier === "medium"
                  ? "bg-white/[0.08] text-neutral-200"
                  : "bg-amber-500/15 text-amber-300"
            }`}
          >
            {t(tierKey)}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed text-neutral-400">
          {t("onboardingGuide.localMode.perfDesc")}
        </p>
      </div>

      {/* Local engine capabilities summary */}
      <div className="flex flex-col gap-2.5 rounded-2xl bg-white/[0.04] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-neutral-100">
            {t("onboardingGuide.localMode.capabilitiesTitle")}
          </span>
          <span
            data-testid="onboarding-local-engine-status"
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
              engineConnected
                ? "bg-emerald-500/10 text-emerald-400"
                : "bg-white/[0.08] text-neutral-400"
            }`}
          >
            {t(
              engineConnected
                ? "onboardingGuide.localMode.engineConnected"
                : "onboardingGuide.localMode.engineOffline",
            )}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          {LOCAL_CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.id}
                className="flex items-center gap-2.5 rounded-xl bg-black/40 px-3 py-2 text-[11px] text-neutral-200"
              >
                <Icon size={14} strokeWidth={1.5} className="shrink-0 text-neutral-400" aria-hidden="true" />
                <span>{t(cap.labelKey)}</span>
              </div>
            );
          })}
        </div>

        {onOpenLocalModels ? (
          <button
            type="button"
            data-testid="onboarding-open-local-models-btn"
            onClick={onOpenLocalModels}
            className="mt-1 w-fit rounded-lg bg-white/[0.08] px-3 py-1.5 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-white/[0.14]"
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
