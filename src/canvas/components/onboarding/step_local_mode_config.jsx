import PropTypes from "prop-types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Cpu,
  Download,
  Image as ImageIcon,
  Maximize2,
  MessageSquare,
  PenTool,
  Scissors,
  Wand2,
} from "lucide-react";
import { IconCheck } from "../../icons.jsx";
import { useI18n } from "../../use_i18n.js";
import {
  VOO_HARDWARE_TIER,
  VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
  detectBrowserHardwareEstimate,
  getCatalogModelById,
} from "../../../shared/local_engine_contract.js";
import {
  discoverVooLocalEngine,
  getVooEngineModelProgress,
  installVooEngineModel,
} from "../../../shared/voo_engine_client.js";
import { TheSvgIcon } from "../thesvg_icon.jsx";

const CAPABILITY_ICONS = {
  llm: MessageSquare,
  matting: Scissors,
  repair: Wand2,
  vectorize: PenTool,
  upscale: Maximize2,
  image: ImageIcon,
  "3d": Box,
};

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function hardwareSpecSummary(hardware) {
  if (!hardware) return "";
  const parts = [];
  if (hardware.isAppleSilicon) parts.push("Apple Silicon");
  if (hardware.totalMemoryGb > 0) parts.push(`${Math.round(hardware.totalMemoryGb)} GB`);
  if (hardware.gpuVramGb > 0 && !hardware.isAppleSilicon) {
    parts.push(`VRAM ${Math.round(hardware.gpuVramGb)} GB`);
  }
  return parts.join(" · ");
}

export default function StepLocalModeConfig({ onOpenLocalModels }) {
  const { t } = useI18n();
  const [endpoint, setEndpoint] = useState(VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT);
  const [engineConnected, setEngineConnected] = useState(false);
  const [hardware, setHardware] = useState(() => detectBrowserHardwareEstimate());
  const [engineModels, setEngineModels] = useState([]);
  const [downloading, setDownloading] = useState({});
  const pollTimers = useRef(new Map());

  const refreshEngine = useCallback(async () => {
    try {
      const res = await discoverVooLocalEngine();
      setEngineConnected(Boolean(res?.connected));
      if (res?.endpoint) setEndpoint(res.endpoint);
      if (res?.hardware) setHardware(res.hardware);
      if (Array.isArray(res?.models)) setEngineModels(res.models);
    } catch {
      setEngineConnected(false);
    }
  }, []);

  useEffect(() => {
    void refreshEngine();
    const timers = pollTimers.current;
    return () => {
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
    };
  }, [refreshEngine]);

  const recommendedModels = useMemo(() => {
    const ids = Array.isArray(hardware?.recommendedModelIds)
      ? hardware.recommendedModelIds
      : [];
    const byId = new Map(engineModels.map((item) => [item.id, item]));
    return ids
      .map((id) => {
        const catalog = getCatalogModelById(id);
        const live = byId.get(id);
        if (!catalog && !live) return null;
        return {
          id,
          name: catalog?.name || live?.name || id,
          capability: catalog?.capability || live?.capability || "llm",
          expectedBytes: live?.sizeBytes || catalog?.expectedBytes || 0,
          installed: Boolean(live?.installed || live?.status === "installed"),
        };
      })
      .filter(Boolean);
  }, [hardware, engineModels]);

  const startDownload = useCallback(
    async (modelId) => {
      if (!engineConnected) {
        onOpenLocalModels?.();
        return;
      }
      setDownloading((prev) => ({ ...prev, [modelId]: 0 }));
      try {
        await installVooEngineModel(modelId, { endpoint });
        if (pollTimers.current.has(modelId)) {
          clearInterval(pollTimers.current.get(modelId));
        }
        const timer = setInterval(async () => {
          try {
            const prog = await getVooEngineModelProgress(modelId, { endpoint });
            const pct = Math.min(100, Math.max(0, Math.round(Number(prog?.percent ?? prog?.progress ?? 0))));
            if (prog?.status === "installed" || prog?.done || pct >= 100) {
              clearInterval(timer);
              pollTimers.current.delete(modelId);
              setDownloading((prev) => {
                const next = { ...prev };
                delete next[modelId];
                return next;
              });
              void refreshEngine();
            } else if (prog?.status === "error" || prog?.status === "cancelled") {
              clearInterval(timer);
              pollTimers.current.delete(modelId);
              setDownloading((prev) => {
                const next = { ...prev };
                delete next[modelId];
                return next;
              });
            } else {
              setDownloading((prev) => ({ ...prev, [modelId]: pct }));
            }
          } catch {
            // keep polling until engine responds
          }
        }, 1200);
        pollTimers.current.set(modelId, timer);
      } catch {
        setDownloading((prev) => {
          const next = { ...prev };
          delete next[modelId];
          return next;
        });
      }
    },
    [engineConnected, endpoint, onOpenLocalModels, refreshEngine],
  );

  const pendingModels = recommendedModels.filter(
    (model) => !model.installed && !(model.id in downloading),
  );

  const tier = hardware?.tier || VOO_HARDWARE_TIER.LOW;
  const tierKey =
    tier === VOO_HARDWARE_TIER.PRO
      ? "localEngine.hardware.tier.pro"
      : tier === VOO_HARDWARE_TIER.STANDARD
        ? "localEngine.hardware.tier.standard"
        : "localEngine.hardware.tier.low";
  const specText = hardwareSpecSummary(hardware);

  return (
    <div data-testid="onboarding-local-mode-config" className="flex flex-col gap-3">
      {/* Hardware tier & batch action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/[0.04] px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-neutral-100">
              {t("onboardingGuide.localMode.perfTitle")} · {t(tierKey)}
            </span>
            {specText ? (
              <span className="text-[10px] text-neutral-400">{specText}</span>
            ) : null}
          </div>
          <span className="text-[11px] text-neutral-400">
            {t("onboardingGuide.localMode.recommendedSummary", {
              count: recommendedModels.length,
            })}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {engineConnected && pendingModels.length > 0 ? (
            <button
              type="button"
              data-testid="onboarding-download-all-local-btn"
              onClick={() => {
                for (const model of pendingModels) void startDownload(model.id);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[11px] font-medium text-black transition-colors hover:bg-neutral-200"
            >
              <Download size={12} strokeWidth={1.7} aria-hidden="true" />
              <span>{t("onboardingGuide.localMode.downloadAll")}</span>
            </button>
          ) : null}
          {onOpenLocalModels ? (
            <button
              type="button"
              data-testid="onboarding-open-local-models-btn"
              onClick={onOpenLocalModels}
              className="h-8 rounded-lg bg-white/[0.08] px-3 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-white/[0.14]"
            >
              {t("onboardingGuide.localMode.openLocalModels")}
            </button>
          ) : null}
        </div>
      </div>

      {/* Hardware-recommended local models list with explicit download buttons */}
      <div
        data-testid="onboarding-local-recommended-grid"
        className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-white/[0.04]"
      >
        {recommendedModels.map((model) => {
          const Icon = CAPABILITY_ICONS[model.capability] ?? Cpu;
          const isQwen = model.id.startsWith("qwen");
          const isDownloading = model.id in downloading;
          const pct = downloading[model.id] ?? 0;
          const sizeLabel = formatBytes(model.expectedBytes);
          return (
            <div
              key={model.id}
              data-testid={`onboarding-local-model-${model.id}`}
              className="flex items-center justify-between gap-3 px-4 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-black text-neutral-100"
                >
                  {isQwen ? (
                    <TheSvgIcon brand="qwen" size={18} />
                  ) : (
                    <Icon size={15} strokeWidth={1.5} />
                  )}
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-xs font-medium text-neutral-100">
                    {model.name}
                  </span>
                  {sizeLabel ? (
                    <span className="text-[10px] text-neutral-400">
                      {sizeLabel}
                    </span>
                  ) : null}
                </div>
              </div>

              {model.installed ? (
                <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-emerald-500/10 px-2.5 text-[11px] font-medium text-emerald-400">
                  <IconCheck size={11} strokeWidth={2.5} aria-hidden="true" />
                  <span>{t("onboardingGuide.localMode.installed")}</span>
                </span>
              ) : isDownloading ? (
                <span className="inline-flex h-7 shrink-0 items-center rounded-lg bg-white/[0.08] px-2.5 text-[11px] tabular-nums text-neutral-200">
                  {t("onboardingGuide.localMode.downloading", { pct })}
                </span>
              ) : (
                <button
                  type="button"
                  data-testid={`onboarding-local-download-${model.id}`}
                  onClick={() => void startDownload(model.id)}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 text-[11px] font-medium text-black transition-colors hover:bg-neutral-200"
                >
                  <Download size={11} strokeWidth={1.8} aria-hidden="true" />
                  <span>{t("onboardingGuide.localMode.download")}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

StepLocalModeConfig.propTypes = {
  onOpenLocalModels: PropTypes.func,
};
