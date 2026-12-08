import PropTypes from "prop-types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Cpu,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  MessageSquare,
  PenTool,
  Scissors,
  Wand2,
} from "lucide-react";
import { IconCheck } from "../../icons.jsx";
import { useI18n } from "../../use_i18n.js";
import {
  VOO_ALL_CATALOG_MODELS,
  VOO_LOCAL_ENGINE_CAPABILITY_ORDER,
  VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
  detectBrowserHardwareEstimate,
  probeBrowserHardware,
  readLocalDefaultModels,
  resolveDefaultModelForCapability,
  writeLocalDefaultModel,
} from "../../../shared/local_engine_contract.js";
import {
  discoverVooLocalEngine,
  getVooEngineModelProgress,
  installVooEngineModel,
} from "../../../shared/voo_engine_client.js";
import {
  readHfEndpointPreference,
  resolveHfEndpoint,
} from "../../../shared/hf_endpoint_preference.js";

const CAPABILITY_ICONS = {
  llm: MessageSquare,
  matting: Scissors,
  repair: Wand2,
  vectorize: PenTool,
  upscale: Maximize2,
  image: ImageIcon,
  video: Film,
  "3d": Box,
};

// Models for these capabilities run in the browser through onnxruntime-web
// (plus the Rustorizer WASM vectorizer). Everything else needs the desktop
// app's local engine.
const BROWSER_RUNNABLE_CAPABILITIES = new Set([
  "matting",
  "repair",
  "upscale",
  "vectorize",
]);

const DESKTOP_APP_DOWNLOAD_URL = "https://github.com/umaxzhao/voo-design/releases/latest";

function detectDesktopPlatform() {
  if (typeof navigator === "undefined") return "unknown";
  const ua = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  if (/mac/i.test(platform) || /Mac OS X|Macintosh/i.test(ua)) return "mac";
  if (/win/i.test(platform) || /Windows/i.test(ua)) return "windows";
  if (/linux/i.test(platform) || /Linux/i.test(ua)) return "linux";
  return "unknown";
}

const DESKTOP_APP_LABEL_KEYS = {
  mac: "onboardingGuide.localMode.downloadAppMac",
  windows: "onboardingGuide.localMode.downloadAppWindows",
  linux: "onboardingGuide.localMode.downloadAppLinux",
  unknown: "onboardingGuide.localMode.downloadApp",
};

function hasDesktopEngineBridge() {
  return typeof window !== "undefined" && Boolean(window.vooDesktop?.localEngine);
}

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
  if (hardware.gpuName) {
    parts.push(hardware.gpuName);
  } else if (hardware.isAppleSilicon) {
    parts.push("Apple Silicon");
  }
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
  const [detectingHardware, setDetectingHardware] = useState(false);
  const [engineModels, setEngineModels] = useState([]);
  const [downloading, setDownloading] = useState({});
  const [downloadNotice, setDownloadNotice] = useState("");
  const [hfEndpoint, setHfEndpoint] = useState(
    () => readHfEndpointPreference() ?? "",
  );
  const [defaultModels, setDefaultModels] = useState(() => readLocalDefaultModels());
  const [desktopBridge] = useState(hasDesktopEngineBridge);
  const [desktopPlatform] = useState(detectDesktopPlatform);
  const downloadAppLabel = t(DESKTOP_APP_LABEL_KEYS[desktopPlatform]);
  const pollTimers = useRef(new Map());

  const refreshEngine = useCallback(async ({ withProbe = false, manual = false, ensureRunning = false } = {}) => {
    const startedAt = Date.now();
    if (manual) setDetectingHardware(true);
    try {
      const res = await discoverVooLocalEngine({ ensureDesktopRunning: ensureRunning });
      setEngineConnected(Boolean(res?.connected));
      if (res?.endpoint) setEndpoint(res.endpoint);
      if (Array.isArray(res?.models)) setEngineModels(res.models);
      if (res?.hardware) {
        setHardware(res.hardware);
      } else if (withProbe || manual) {
        const probed = await probeBrowserHardware();
        setHardware(probed);
      }
    } catch {
      setEngineConnected(false);
      if (withProbe || manual) {
        const probed = await probeBrowserHardware().catch(() => detectBrowserHardwareEstimate());
        setHardware(probed);
      }
    } finally {
      if (manual) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < 260) {
          await new Promise((r) => setTimeout(r, 260 - elapsed));
        }
        setDetectingHardware(false);
      }
    }
  }, []);

  useEffect(() => {
    // Start the local engine when this step opens so downloads can run right
    // here instead of sending the user to the full model manager.
    void refreshEngine({ withProbe: true, ensureRunning: true });
    const timers = pollTimers.current;
    return () => {
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
    };
  }, [refreshEngine]);

  useEffect(() => {
    if (hfEndpoint) return undefined;
    let cancelled = false;
    void resolveHfEndpoint().then((next) => {
      if (!cancelled) setHfEndpoint(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { allModels, recommendedModels } = useMemo(() => {
    const recIds = Array.isArray(hardware?.recommendedModelIds)
      ? hardware.recommendedModelIds
      : [];
    const recOrder = new Map(recIds.map((id, idx) => [id, idx]));
    const byId = new Map(engineModels.map((item) => [item.id, item]));
    const seen = new Set();
    const list = [];

    const pushModel = (catalog, live) => {
      const id = catalog?.id || live?.id;
      if (!id || seen.has(id)) return;
      seen.add(id);
      const isRec = recOrder.has(id);
      const peakMemoryGb = Number(catalog?.peakMemoryGb || 0);
      const availableGb = Math.max(
        Number(hardware?.totalMemoryGb || 0),
        Number(hardware?.gpuVramGb || 0),
      );
      const exceedsHardware =
        !isRec &&
        peakMemoryGb > 0 &&
        (availableGb === 0
          ? Boolean(catalog?.highMemory) || peakMemoryGb >= 16
          : availableGb < peakMemoryGb);

      list.push({
        id,
        name: catalog?.name || live?.name || id,
        capability: catalog?.capability || live?.capability || "llm",
        expectedBytes: live?.sizeBytes || catalog?.expectedBytes || 0,
        peakMemoryGb,
        installed: Boolean(live?.installed || live?.status === "installed"),
        recommended: isRec,
        recommendedRank: isRec ? recOrder.get(id) : Number.MAX_SAFE_INTEGER,
        exceedsHardware,
      });
    };

    for (const catalog of VOO_ALL_CATALOG_MODELS) {
      pushModel(catalog, byId.get(catalog.id));
    }
    for (const live of engineModels) {
      pushModel(null, live);
    }

    return {
      allModels: list,
      recommendedModels: list
        .filter((m) => m.recommended)
        .sort((a, b) => a.recommendedRank - b.recommendedRank),
    };
  }, [hardware, engineModels]);

  const groupedCapabilities = useMemo(() => {
    const buckets = new Map();
    for (const model of allModels) {
      const cap = model.capability || "llm";
      if (!buckets.has(cap)) buckets.set(cap, []);
      buckets.get(cap).push(model);
    }
    const orderedCaps = [
      ...VOO_LOCAL_ENGINE_CAPABILITY_ORDER.filter((cap) => buckets.has(cap)),
      ...[...buckets.keys()].filter(
        (cap) => !VOO_LOCAL_ENGINE_CAPABILITY_ORDER.includes(cap),
      ),
    ];
    return orderedCaps.map((capability) => {
      const models = (buckets.get(capability) || []).slice().sort((a, b) => {
        if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
        if (a.recommendedRank !== b.recommendedRank) {
          return a.recommendedRank - b.recommendedRank;
        }
        return 0;
      });
      const activeDefaultId = resolveDefaultModelForCapability(
        capability,
        models,
        defaultModels,
      );
      return { capability, models, activeDefaultId };
    });
  }, [allModels, defaultModels]);

  const handleSetDefault = useCallback((capability, modelId) => {
    const next = writeLocalDefaultModel(capability, modelId);
    setDefaultModels(next);
  }, []);

  const startDownload = useCallback(
    async (modelId) => {
      setDownloadNotice("");
      let targetEndpoint = endpoint;
      let connected = engineConnected;
      if (!connected) {
        // On a fresh launch the engine is not running yet. Start it on demand
        // instead of bouncing the user to the full model manager.
        try {
          const discovered = await discoverVooLocalEngine({
            endpoint,
            ensureDesktopRunning: true,
          });
          connected = Boolean(discovered?.connected);
          if (connected) {
            targetEndpoint = discovered.endpoint || endpoint;
            setEngineConnected(true);
            setEndpoint(targetEndpoint);
            if (Array.isArray(discovered.models)) setEngineModels(discovered.models);
            if (discovered.hardware) setHardware(discovered.hardware);
          }
        } catch {
          connected = false;
        }
        if (!connected) {
          setDownloadNotice(t("onboardingGuide.localMode.engineUnavailable"));
          return;
        }
      }
      setDownloading((prev) => ({ ...prev, [modelId]: 0 }));
      try {
        const res = await installVooEngineModel(modelId, {
          endpoint: targetEndpoint,
          ...(hfEndpoint ? { hfEndpoint } : {}),
        });
        if (res?.ok === false) {
          setDownloadNotice(
            t("onboardingGuide.localMode.downloadFailed", {
              reason: res?.error || res?.detail || "unknown",
            }),
          );
          setDownloading((prev) => {
            const next = { ...prev };
            delete next[modelId];
            return next;
          });
          return;
        }
        if (pollTimers.current.has(modelId)) {
          clearInterval(pollTimers.current.get(modelId));
        }
        const timer = setInterval(async () => {
          try {
            const prog = await getVooEngineModelProgress(modelId, { endpoint: targetEndpoint });
            const pct = Math.min(
              100,
              Math.max(0, Math.round(Number(prog?.percent ?? prog?.progress ?? 0))),
            );
            if (prog?.status === "installed" || prog?.done || pct >= 100) {
              clearInterval(timer);
              pollTimers.current.delete(modelId);
              setDownloading((prev) => {
                const next = { ...prev };
                delete next[modelId];
                return next;
              });
              void refreshEngine();
            } else if (
              prog?.status === "failed" ||
              prog?.status === "error" ||
              prog?.status === "cancelled"
            ) {
              clearInterval(timer);
              pollTimers.current.delete(modelId);
              setDownloading((prev) => {
                const next = { ...prev };
                delete next[modelId];
                return next;
              });
              setDownloadNotice(
                t("onboardingGuide.localMode.downloadFailed", {
                  reason: prog?.error || prog?.status || "unknown",
                }),
              );
            } else {
              setDownloading((prev) => ({ ...prev, [modelId]: pct }));
            }
          } catch {
            // keep polling until engine responds
          }
        }, 1200);
        pollTimers.current.set(modelId, timer);
      } catch (error) {
        setDownloadNotice(
          t("onboardingGuide.localMode.downloadFailed", {
            reason: error?.code || error?.message || "unknown",
          }),
        );
        setDownloading((prev) => {
          const next = { ...prev };
          delete next[modelId];
          return next;
        });
      }
    },
    [engineConnected, endpoint, hfEndpoint, onOpenLocalModels, refreshEngine, t],
  );

  const pendingModels = recommendedModels.filter(
    (model) => !model.installed && !(model.id in downloading),
  );

  // In a plain browser with no local engine, only the small ONNX/WASM models
  // can run here; the rest need the desktop app.
  const browserLimited = !desktopBridge && !engineConnected;
  const needsDesktopApp = (model) =>
    browserLimited && !BROWSER_RUNNABLE_CAPABILITIES.has(model.capability);
  const downloadableModels = pendingModels.filter((model) => !needsDesktopApp(model));

  const specText = hardwareSpecSummary(hardware);

  return (
    <div data-testid="onboarding-local-mode-config" className="flex flex-col gap-3">
      {browserLimited ? (
        <div
          data-testid="onboarding-local-browser-limit"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-200"
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">
              {t("onboardingGuide.localMode.webLimitedTitle")}
            </span>
            <span className="text-amber-300/80">
              {t("onboardingGuide.localMode.webLimitedDesc")}
            </span>
          </div>
          <a
            href={DESKTOP_APP_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-[11px] font-medium text-black transition-colors hover:bg-neutral-200"
          >
            <Download size={12} strokeWidth={1.7} aria-hidden="true" />
            <span>{downloadAppLabel}</span>
          </a>
        </div>
      ) : null}

      {/* Hardware tier & batch action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-black/40 px-4 py-2.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-neutral-100">
              {t("onboardingGuide.localMode.perfTitle")}
            </span>
            {specText ? (
              <span className="text-[11px] text-neutral-400">{specText}</span>
            ) : null}
          </div>
          <span className="text-[11px] text-neutral-400">
            {t("onboardingGuide.localMode.recommendedSummary", {
              count: recommendedModels.length,
            })}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="onboarding-detect-hardware-btn"
            disabled={detectingHardware}
            onClick={() => void refreshEngine({ withProbe: true, manual: true })}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-white/[0.14] disabled:opacity-50"
          >
            {detectingHardware ? (
              <Loader2 size={12} strokeWidth={1.6} className="animate-spin" aria-hidden="true" />
            ) : (
              <Cpu size={12} strokeWidth={1.6} aria-hidden="true" />
            )}
            <span>
              {t(
                detectingHardware
                  ? "onboardingGuide.localMode.detectingHardware"
                  : "onboardingGuide.localMode.detectHardware",
              )}
            </span>
          </button>
          {downloadableModels.length > 0 ? (
            <button
              type="button"
              data-testid="onboarding-download-all-local-btn"
              onClick={() => {
                void (async () => {
                  for (const model of downloadableModels) {
                    await startDownload(model.id);
                  }
                })();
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

      {downloadNotice ? (
        <p
          data-testid="onboarding-local-download-notice"
          role="status"
          className="rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300"
        >
          {downloadNotice}
        </p>
      ) : null}

      {/* Hardware-recommended local models grouped by capability with descriptions & default selection */}
      <div
        data-testid="onboarding-local-recommended-grid"
        className="flex flex-col gap-2.5"
      >
        {groupedCapabilities.map(({ capability, models, activeDefaultId }) => {
          const CapIcon = CAPABILITY_ICONS[capability] ?? Cpu;
          const capKey = `onboardingGuide.localMode.cap.${capability}`;
          const capTitle = t(capKey);
          const capLabel = capTitle === capKey ? capability : capTitle;

          return (
            <section
              key={capability}
              data-testid={`onboarding-local-group-${capability}`}
              className="overflow-hidden rounded-2xl bg-white/[0.04]"
            >
              <div className="flex items-center justify-between gap-2 bg-white/[0.02] px-4 py-2">
                <div className="flex items-center gap-2 text-[11px] font-medium text-neutral-300">
                  <CapIcon
                    size={13}
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="shrink-0 text-neutral-400"
                  />
                  <span>{capLabel}</span>
                </div>
                <span className="text-[10px] text-neutral-500">
                  {models.length}
                </span>
              </div>

              <div className="divide-y divide-white/[0.05]">
                {models.map((model) => {
                  const isDownloading = model.id in downloading;
                  const pct = downloading[model.id] ?? 0;
                  const sizeLabel = formatBytes(model.expectedBytes);
                  const isDefault = model.id === activeDefaultId;
                  const descKey = `onboardingGuide.localMode.desc.${model.id}`;
                  const descText = t(descKey);
                  const description = descText === descKey ? "" : descText;

                  return (
                    <div
                      key={model.id}
                      data-testid={`onboarding-local-model-${model.id}`}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-xs font-medium text-neutral-100">
                            {model.name}
                          </span>
                          {sizeLabel ? (
                            <span className="shrink-0 text-[10px] text-neutral-400">
                              {sizeLabel}
                            </span>
                          ) : null}
                          {model.recommended ? (
                            <span
                              data-testid={`onboarding-local-recommended-badge-${model.id}`}
                              className="inline-flex shrink-0 items-center rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-neutral-200"
                            >
                              {t("onboardingGuide.localMode.recommendedBadge")}
                            </span>
                          ) : null}
                          {model.exceedsHardware && model.peakMemoryGb > 0 ? (
                            <span className="inline-flex shrink-0 items-center rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-400">
                              {t("onboardingGuide.localMode.highSpecHint", {
                                gb: Math.round(model.peakMemoryGb),
                              })}
                            </span>
                          ) : null}
                          {isDefault ? (
                            <span
                              data-testid={`onboarding-local-default-badge-${model.id}`}
                              className="inline-flex shrink-0 items-center rounded-md bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-white"
                            >
                              {t("onboardingGuide.localMode.defaultBadge")}
                            </span>
                          ) : null}
                        </div>
                        {description ? (
                          <p className="text-[11px] leading-snug text-neutral-400">
                            {description}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {!isDefault ? (
                          <button
                            type="button"
                            data-testid={`onboarding-local-set-default-${model.id}`}
                            onClick={() => handleSetDefault(capability, model.id)}
                            className="h-7 shrink-0 rounded-lg bg-white/[0.06] px-2.5 text-[11px] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-neutral-100"
                          >
                            {t("onboardingGuide.localMode.setDefault")}
                          </button>
                        ) : null}

                        {model.installed ? (
                          <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-white/[0.08] px-2.5 text-[11px] font-medium text-neutral-100">
                            <IconCheck size={11} strokeWidth={2.5} aria-hidden="true" />
                            <span>{t("onboardingGuide.localMode.installed")}</span>
                          </span>
                        ) : isDownloading ? (
                          <span className="inline-flex h-7 shrink-0 items-center rounded-lg bg-white/[0.08] px-2.5 text-[11px] tabular-nums text-neutral-200">
                            {t("onboardingGuide.localMode.downloading", { pct })}
                          </span>
                        ) : needsDesktopApp(model) ? (
                          <a
                            href={DESKTOP_APP_DOWNLOAD_URL}
                            target="_blank"
                            rel="noreferrer"
                            data-testid={`onboarding-local-needs-app-${model.id}`}
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-white/[0.08] px-2.5 text-[11px] font-medium text-neutral-200 transition-colors hover:bg-white/[0.14]"
                          >
                            <Download size={11} strokeWidth={1.8} aria-hidden="true" />
                            <span>{downloadAppLabel}</span>
                          </a>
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
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

StepLocalModeConfig.propTypes = {
  onOpenLocalModels: PropTypes.func,
};
