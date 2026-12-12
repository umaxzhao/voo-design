import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Cpu,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Maximize2,
  MessageSquare,
  PenTool,
  Scissors,
  Wand2,
} from "lucide-react";
import {
  VOO_ALL_CATALOG_MODELS,
  VOO_DEFAULT_MODELS_DIR_DISPLAY,
  VOO_HF_HUB_ORIGIN,
  VOO_HF_MIRROR_ORIGIN,
  VOO_LOCAL_ENGINE_CAPABILITY_ORDER,
  diskSpaceVerdict,
  VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
  VOO_LOCAL_ENGINE_SETTING_KEY,
  detectBrowserHardwareEstimate,
  isModelRecommendedForHardware,
  normalizeHfEndpoint,
  resolveModelPublicDownloadUrl,
} from "../../shared/local_engine_contract.js";
import {
  cancelVooEngineModelInstall,
  pauseVooEngineModelInstall,
  discoverVooLocalEngine,
  getVooEngineModelProgress,
  installVooEngineModel,
  removeVooEngineModel,
  setVooEngineStorageDir,
} from "../../shared/voo_engine_client.js";
import {
  readHfEndpointPreference,
  resolveHfEndpoint,
} from "../../shared/hf_endpoint_preference.js";
import { handleRadioGroupKeyDown } from "./ui/radio_group.js";
import { nextTabIndex } from "./tab_roving.js";

export const DOWNLOAD_SOURCE_VALUES = [VOO_HF_HUB_ORIGIN, VOO_HF_MIRROR_ORIGIN];

/**
 * APG radio keys for the download-source picker: arrows move the selection
 * (wrapping), Home/End jump to the ends, and focus follows the checked radio.
 */
export function handleDownloadSourceKeyDown(event, activeValue, onSelect) {
  handleRadioGroupKeyDown(event, DOWNLOAD_SOURCE_VALUES, activeValue, onSelect);
}

/**
 * Roving index for the capability category tablist. A selected category that
 * is no longer rendered starts from the first tab, matching the tab stop.
 */
export function localEngineCategoryTabIndex(ids, activeId, key) {
  const index = Math.max(ids.indexOf(activeId), 0);
  const target = nextTabIndex(key, index, ids.length);
  return target === null ? null : ids[target];
}

/** One tab stop on the selected category; unknown selections fall back to the first. */
export function localEngineCategoryTabStop(ids, activeId, id) {
  const selected = ids.includes(activeId) ? activeId : ids[0];
  return id === selected ? 0 : -1;
}

/**
 * Arrow keys move the selected category (wrapping), Home/End jump to the ends,
 * and focus follows the selection because the tabs are siblings in the tablist.
 */
export function handleCategoryTabsKeyDown(event, ids, activeId, onSelect) {
  const targetId = localEngineCategoryTabIndex(ids, activeId, event.key);
  if (targetId === null) return;
  event.preventDefault();
  onSelect?.(targetId);
  event.currentTarget.querySelectorAll('[role="tab"]')[ids.indexOf(targetId)]?.focus();
}
import { useI18n } from "../use_i18n.js";
import LocalModelDeleteConfirm from "./local_model_delete_confirm.jsx";
import { deleteBlockedReason, freedBytesForModel } from "./local_model_management.js";
import LocalModelDownloadProgress, {
  downloadSpeedBytesPerSecond,
  smoothSpeedBytesPerSecond,
} from "./local_model_download_progress.jsx";
import {
  IconAlertTriangle,
  IconCheck,
  IconDownload,
  IconFolderOpen,
  IconRefresh,
} from "../icons.jsx";
import SettingsSection, {
  SETTINGS_INPUT_CLASS,
  SettingsField,
} from "./settings_section.jsx";
import {
  LOCAL_MODEL_STATE,
  LOCAL_MODEL_STATE_LABEL_KEY,
  localModelStateOf,
} from "../../shared/local_model_states.js";
import { Button } from "./ui/button.jsx";

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / 1024 ** 2;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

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

function readStoredHfEndpoint() {
  return readHfEndpointPreference() ?? VOO_HF_HUB_ORIGIN;
}

function LocalModelIcon({ model }) {
  const id = String(model?.id || "").toLowerCase();
  if (id.startsWith("gemma")) {
    return (
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] font-mono text-[10px] font-medium text-neutral-100"
      >
        G4
      </span>
    );
  }
  if (id.startsWith("flux")) {
    return (
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] font-mono text-[10px] font-medium tracking-tight text-neutral-100"
      >
        FX
      </span>
    );
  }
  if (id.startsWith("qwen")) {
    return (
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] font-mono text-[10px] font-medium text-neutral-100"
      >
        QW
      </span>
    );
  }
  const Icon = CAPABILITY_ICONS[model?.capability] ?? Cpu;
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-neutral-300"
    >
      <Icon size={15} strokeWidth={1.5} />
    </span>
  );
}

function defaultModelList() {
  return VOO_ALL_CATALOG_MODELS.map((m) => ({
    ...m,
    status: "downloadable",
    installed: false,
    sizeBytes: 0,
    download: null,
  }));
}

/** Best-known on-disk location for a model, for manual placement instructions. */
export function manualPlacementPath(model, modelsRoot = "") {
  if (model?.path) return model.path;
  const subdir = model?.subdir || model?.id || "";
  const root = String(modelsRoot ?? "").replace(/\/+$/, "");
  return root && subdir ? `${root}/${subdir}` : subdir;
}

/** Turns an install failure into an actionable notice instead of a raw code. */
export function installFailureNotice(model, result, t, modelsRoot = "") {
  if (result?.error === "source_url_not_configured") {
    const params = {
      model: model?.name || model?.id || "",
      path: manualPlacementPath(model, modelsRoot),
    };
    return model?.repo
      ? t("localEngine.panel.manualPlacementNoticeRepo", { ...params, repo: model.repo })
      : t("localEngine.panel.manualPlacementNotice", params);
  }
  return t("localEngine.panel.installFailedReason", {
    reason: result?.error || result?.detail || "unknown",
  });
}

export default function SettingsLocalEngine() {
  const { t } = useI18n();
  const [endpoint, setEndpoint] = useState(VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT);
  const [storageDir, setStorageDir] = useState(VOO_DEFAULT_MODELS_DIR_DISPLAY);
  const [state, setState] = useState({
    connected: false,
    source: null,
    health: null,
    hardware: null,
    runtimes: null,
    storage: null,
    models: defaultModelList(),
  });
  const hardwareProfile = useMemo(
    () => state.hardware ?? state.health?.hardware ?? detectBrowserHardwareEstimate(),
    [state.hardware, state.health],
  );
  const [busy, setBusy] = useState("load");
  const [notice, setNotice] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [hfEndpoint, setHfEndpoint] = useState(readStoredHfEndpoint);
  const [progressByModel, setProgressByModel] = useState({});
  const [confirmRemoveId, setConfirmRemoveId] = useState(null);
  const pollTimersRef = useRef(new Map());
  const hfTouchedRef = useRef(false);

  const pickHfEndpoint = (next) => {
    hfTouchedRef.current = true;
    const normalized = normalizeHfEndpoint(next);
    setHfEndpoint(normalized);
    try {
      globalThis.localStorage?.setItem(
        VOO_LOCAL_ENGINE_SETTING_KEY.HF_ENDPOINT,
        normalized,
      );
    } catch {
      // ignore storage quota errors
    }
  };

  // No explicit choice yet: pick Hub vs HF-Mirror from IP country, falling
  // back to language / time zone when the lookup is unavailable.
  useEffect(() => {
    if (readHfEndpointPreference()) return undefined;
    let cancelled = false;
    void resolveHfEndpoint({ persist: false }).then((next) => {
      if (cancelled || hfTouchedRef.current) return;
      pickHfEndpoint(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const hasDesktopBridge =
    typeof window !== "undefined" && Boolean(window.vooDesktop?.localEngine);

  const refresh = useCallback(
    async ({ ensureDesktopRunning = false, targetEndpoint = endpoint } = {}) => {
      setBusy("load");
      try {
        const result = await discoverVooLocalEngine({
          endpoint: targetEndpoint,
          ensureDesktopRunning,
        });
        setState({
          connected: Boolean(result.connected),
          source: result.source || null,
          health: result.health || null,
          hardware: result.hardware || null,
          runtimes: result.runtimes || null,
          storage: result.storage ?? null,
          models: result.models?.length ? result.models : defaultModelList(),
        });
        if (result.endpoint) setEndpoint(result.endpoint);
        if (result.modelsRoot) setStorageDir(result.modelsRoot);
      } finally {
        setBusy("");
      }
    },
    [endpoint],
  );

  useEffect(() => {
    void refresh({ ensureDesktopRunning: hasDesktopBridge });
    const timers = pollTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
    };
  }, []);

  const pollDownload = useCallback(
    (modelId) => {
      const timers = pollTimersRef.current;
      if (timers.has(modelId)) return;
      const timer = setInterval(async () => {
        try {
          const res = await getVooEngineModelProgress(modelId, { endpoint });
          const progress = res?.progress;
          if (!progress) return;
          setProgressByModel((prev) => {
            const at = Date.now();
            const next = { ...progress, at };
            const sample = downloadSpeedBytesPerSecond(prev[modelId], next);
            next.speedBytesPerSecond = smoothSpeedBytesPerSecond(
              prev[modelId]?.speedBytesPerSecond,
              sample,
            );
            return { ...prev, [modelId]: next };
          });
          if (progress.status !== "downloading") {
            clearInterval(timer);
            timers.delete(modelId);
            if (progress.status === "failed") {
              const model = state.models.find((entry) => entry.id === modelId) ?? { id: modelId };
              setNotice(
                installFailureNotice(
                  model,
                  { error: progress.error || "unknown" },
                  t,
                  storageDir,
                ),
              );
            }
            void refresh({ targetEndpoint: endpoint });
          }
        } catch {
          clearInterval(timer);
          timers.delete(modelId);
        }
      }, 600);
      timers.set(modelId, timer);
    },
    [endpoint, refresh, t, state.models, storageDir],
  );

  // A download can already be running when the panel opens (or several at once).
  useEffect(() => {
    for (const model of state.models) {
      if (model.download?.status === "downloading") pollDownload(model.id);
    }
  }, [pollDownload, state.models]);

  async function handleStartOrReconnect() {
    setNotice("");
    await refresh({ ensureDesktopRunning: hasDesktopBridge, targetEndpoint: endpoint });
  }

  async function handleStop() {
    if (!hasDesktopBridge) return;
    setBusy("stop");
    setNotice("");
    try {
      await window.vooDesktop.localEngine.stop();
      await refresh({ targetEndpoint: endpoint });
    } finally {
      setBusy("");
    }
  }

  async function handleSaveStorage(event) {
    event?.preventDefault?.();
    if (!storageDir.trim() || busy) return;
    setBusy("storage");
    setNotice("");
    try {
      const res = await setVooEngineStorageDir(storageDir.trim(), { endpoint });
      if (res?.ok) {
        setNotice(t("localEngine.panel.storageSaved"));
        await refresh({ targetEndpoint: endpoint });
      } else {
        setNotice(t("localEngine.panel.storageFailed"));
      }
    } catch {
      setNotice(t("localEngine.panel.storageFailed"));
    } finally {
      setBusy("");
    }
  }

  async function handleBrowseStorage() {
    if (!hasDesktopBridge || busy) return;
    setBusy("storage");
    setNotice("");
    try {
      const res = await window.vooDesktop.localEngine.chooseStorageDir();
      if (res?.ok && res.modelsRoot) {
        setStorageDir(res.modelsRoot);
        setNotice(t("localEngine.panel.storageSaved"));
        await refresh({ targetEndpoint: endpoint });
      }
    } finally {
      setBusy("");
    }
  }

  async function handleInstall(modelId) {
    if (busy) return;
    const model = state.models.find((entry) => entry.id === modelId) ?? { id: modelId };
    setBusy(`install:${modelId}`);
    setNotice("");
    try {
      let targetEndpoint = endpoint;
      if (!state.connected && hasDesktopBridge) {
        const discovered = await discoverVooLocalEngine({
          endpoint,
          ensureDesktopRunning: true,
        });
        if (!discovered.connected) {
          setNotice(
            t("localEngine.panel.installFailedReason", {
              reason: discovered.error || "local_engine_unavailable",
            }),
          );
          return;
        }
        targetEndpoint = discovered.endpoint || endpoint;
        setEndpoint(targetEndpoint);
        setState({
          connected: true,
          source: discovered.source || null,
          health: discovered.health || null,
          hardware: discovered.hardware || null,
          runtimes: discovered.runtimes || null,
          storage: discovered.storage ?? null,
          models: discovered.models?.length ? discovered.models : defaultModelList(),
        });
      }
      const res = await installVooEngineModel(modelId, {
        endpoint: targetEndpoint,
        hfEndpoint,
      });
      if (res?.ok) {
        setProgressByModel((prev) => ({
          ...prev,
          [modelId]: res.download || { status: "downloading", percent: 0 },
        }));
        pollDownload(modelId);
      } else {
        setNotice(installFailureNotice(model, res, t, storageDir));
      }
    } catch (error) {
      setNotice(
        installFailureNotice(
          model,
          { error: error?.code || error?.message || "unknown" },
          t,
          storageDir,
        ),
      );
    } finally {
      setBusy("");
    }
  }

  async function handleCancelInstall(modelId) {
    setNotice("");
    try {
      await cancelVooEngineModelInstall(modelId, { endpoint });
      setProgressByModel((prev) => {
        const next = { ...prev };
        delete next[modelId];
        return next;
      });
      // The partial .part file is kept, so Download resumes instead of restarting.
      setNotice(t("localEngine.panel.downloadCancelled"));
      await refresh({ targetEndpoint: endpoint });
    } catch (error) {
      setNotice(
        t("localEngine.panel.installFailedReason", {
          reason: error?.code || error?.message || "cancel_failed",
        }),
      );
    }
  }

  async function handlePauseInstall(modelId) {
    setNotice("");
    try {
      await pauseVooEngineModelInstall(modelId, { endpoint });
      setNotice(t("localEngine.panel.downloadPaused"));
      const res = await getVooEngineModelProgress(modelId, { endpoint });
      if (res?.progress) {
        setProgressByModel((prev) => ({ ...prev, [modelId]: res.progress }));
      }
    } catch (error) {
      setNotice(
        t("localEngine.panel.installFailedReason", {
          reason: error?.code || error?.message || "pause_failed",
        }),
      );
    }
  }

  async function handleRemove(modelId) {
    if (busy) return;
    const model = state.models.find((entry) => entry.id === modelId);
    const live = progressByModel[modelId] || model?.download;
    const blocked = deleteBlockedReason({
      busy: Boolean(busy),
      downloading: live?.status === "downloading",
      connected: state.connected,
      hasDesktopBridge,
    });
    if (blocked) {
      setNotice(
        blocked === "downloading"
          ? t("localEngine.panel.deleteBlockedDownloading")
          : blocked === "disconnected"
            ? t("localEngine.panel.statusDisconnected")
            : t("localEngine.panel.deleteBlockedBusy"),
      );
      return;
    }
    const freedBytes = freedBytesForModel(model);
    setBusy(`remove:${modelId}`);
    setNotice("");
    setConfirmRemoveId(null);
    try {
      await removeVooEngineModel(modelId, { endpoint });
      setProgressByModel((prev) => {
        const next = { ...prev };
        delete next[modelId];
        return next;
      });
      await refresh({ targetEndpoint: endpoint });
      setNotice(
        t("localEngine.panel.deleteFreed", {
          name: model?.name || modelId,
          size: formatSize(freedBytes),
        }),
      );
    } catch (error) {
      setNotice(
        t("localEngine.panel.deleteFailed", {
          name: model?.name || modelId,
          reason: error?.code || error?.message || "unknown",
        }),
      );
    } finally {
      setBusy("");
    }
  }

  const groupedCategories = useMemo(() => {
    const known = new Set(VOO_LOCAL_ENGINE_CAPABILITY_ORDER);
    const byCap = new Map();
    for (const cap of VOO_LOCAL_ENGINE_CAPABILITY_ORDER) {
      byCap.set(cap, []);
    }
    for (const model of state.models) {
      if (model.capability === "vectorize" && model.id !== "unlimited-svg") continue;
      const cap = known.has(model.capability) ? model.capability : "other";
      if (!byCap.has(cap)) byCap.set(cap, []);
      byCap.get(cap).push(model);
    }
    const groups = [];
    for (const [id, models] of byCap.entries()) {
      if (models.length === 0) continue;
      groups.push({ id, models });
    }
    return groups;
  }, [state.models]);

  const categoryIds = useMemo(
    () => ["all", ...groupedCategories.map((group) => group.id)],
    [groupedCategories],
  );

  const visibleGroups =
    activeCategory === "all"
      ? groupedCategories
      : groupedCategories.filter((group) => group.id === activeCategory);

  const statusLabel =
    busy === "load"
      ? t("localEngine.panel.statusChecking")
      : !state.connected
        ? t("localEngine.panel.statusDisconnected")
        : state.source === "reused"
          ? t("localEngine.panel.statusReused")
          : state.source === "managed"
            ? t("localEngine.panel.statusManaged")
            : t("localEngine.panel.statusConnected");

  return (
    <SettingsSection
      title={t("localEngine.panel.title")}
      hint={t("localEngine.panel.hint")}
      testId="voo-local-engine-settings"
    >
      <div className="flex flex-col gap-3.5">
        {/* Compact service status banner with inline refresh/start action */}
        <div
          data-testid="local-engine-status-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2.5 text-xs"
        >
          <div className="flex min-w-0 items-center gap-2">
            {state.connected ? (
              <IconCheck size={14} className="shrink-0 text-[#a7ffd4]" />
            ) : (
              <IconAlertTriangle size={14} className="shrink-0 text-amber-400" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate font-medium text-neutral-100">
                  {statusLabel}
                </span>
                {state.health?.platform ? (
                  <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-neutral-300">
                    {state.health.platform}
                  </span>
                ) : null}
              </div>
              <div className="truncate text-[11px] text-neutral-400">
                {state.runtimes?.hy3d?.binaryFound
                  ? t("localEngine.panel.hy3dReady")
                  : t("localEngine.panel.sharedHint")}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="primary"
              data-testid="local-engine-connect-btn"
              disabled={Boolean(busy)}
              onClick={() => void handleStartOrReconnect()}
            >
              <IconRefresh size={12} className="mr-1 inline" />
              {!state.connected && hasDesktopBridge
                ? t("localEngine.panel.start")
                : state.connected
                  ? t("localEngine.panel.refresh")
                  : t("localEngine.panel.reconnect")}
            </Button>
            {hasDesktopBridge && state.connected && state.source === "managed" ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={Boolean(busy)}
                onClick={() => void handleStop()}
              >
                {t("localEngine.panel.stop")}
              </Button>
            ) : null}
          </div>
        </div>

        {!state.connected && !hasDesktopBridge ? (
          <p className="rounded-xl bg-white/[0.02] px-3 py-2 text-xs text-neutral-400">
            {t("localEngine.panel.webGuide")}{" "}
            <code className="rounded-md bg-black/40 px-1.5 py-0.5 font-mono text-[11px] text-neutral-200">
              npm run local-engine:start
            </code>
          </p>
        ) : null}

        <form className="flex flex-col gap-2" onSubmit={handleSaveStorage}>
          <SettingsField label={t("localEngine.panel.storageLabel")}>
            <div className="flex items-center gap-2">
              <input
                data-testid="local-engine-storage-input"
                className={`${SETTINGS_INPUT_CLASS} flex-1 font-mono text-[11px]`}
                type="text"
                spellCheck={false}
                value={storageDir}
                disabled={Boolean(busy)}
                placeholder={t("localEngine.panel.storagePlaceholder")}
                onChange={(event) => {
                  setStorageDir(event.target.value);
                  setNotice("");
                }}
              />
              {hasDesktopBridge ? (
                <Button
                  type="button"
                  size="lg"
                  disabled={Boolean(busy)}
                  onClick={() => void handleBrowseStorage()}
                >
                  <IconFolderOpen size={13} className="mr-1.5 inline" />
                  {t("localEngine.panel.browse")}
                </Button>
              ) : null}
              <Button
                type="submit"
                size="lg"
                disabled={Boolean(busy) || !state.connected || !storageDir.trim()}
              >
                {t("localEngine.panel.saveStorage")}
              </Button>
            </div>
          </SettingsField>
        </form>

        {/* Download source selector (Hugging Face Hub / HF-Mirror) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-neutral-400">
            {t("localEngine.panel.downloadSource")}
          </span>
          <div
            role="radiogroup"
            aria-label={t("localEngine.panel.downloadSource")}
            onKeyDown={(event) =>
              handleDownloadSourceKeyDown(event, hfEndpoint, pickHfEndpoint)
            }
            className="inline-flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5"
          >
            {[
              {
                id: "hub",
                value: VOO_HF_HUB_ORIGIN,
                label: t("localEngine.panel.downloadSourceHub"),
              },
              {
                id: "mirror",
                value: VOO_HF_MIRROR_ORIGIN,
                label: t("localEngine.panel.downloadSourceMirror"),
              },
            ].map((opt) => {
              const active = hfEndpoint === opt.value;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  data-testid={`local-engine-hf-${opt.id}`}
                  onClick={() => pickHfEndpoint(opt.value)}
                  className={`rounded-md px-2.5 py-1 text-[11px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                    active
                      ? "bg-white/[0.12] font-medium text-neutral-100"
                      : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Hardware-aware recommendation strip */}
        <div
          data-testid="local-engine-hardware-banner"
          data-hardware-tier={hardwareProfile.tier}
          className="flex flex-col gap-1 rounded-xl bg-white/[0.03] px-3 py-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-neutral-200">
              {t("localEngine.hardware.title")}
            </span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] ${
                hardwareProfile.tier === "pro"
                  ? "bg-[#a7ffd4]/15 text-[#a7ffd4]"
                  : hardwareProfile.tier === "standard"
                    ? "bg-white/[0.08] text-neutral-200"
                    : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {t(`localEngine.hardware.tier.${hardwareProfile.tier}`)}
            </span>
          </div>
          <p className="text-[11px] text-neutral-400">
            {t(`localEngine.hardware.desc.${hardwareProfile.tier}`)}
          </p>
        </div>

        {/* Capability category filter strip */}
        <div
          role="tablist"
          aria-label={t("localEngine.panel.title")}
          onKeyDown={(event) =>
            handleCategoryTabsKeyDown(event, categoryIds, activeCategory, setActiveCategory)
          }
          className="flex flex-wrap items-center gap-1 pt-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === "all"}
            tabIndex={localEngineCategoryTabStop(categoryIds, activeCategory, "all")}
            data-testid="local-engine-cat-all"
            onClick={() => setActiveCategory("all")}
            className={`rounded-lg px-2.5 py-1 text-[11px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              activeCategory === "all"
                ? "bg-white/[0.12] font-medium text-neutral-100"
                : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
            }`}
          >
            {t("localEngine.panel.catAll")}
          </button>
          {groupedCategories.map((group) => {
            const selected = activeCategory === group.id;
            return (
              <button
                key={group.id}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={localEngineCategoryTabStop(categoryIds, activeCategory, group.id)}
                data-testid={`local-engine-cat-${group.id}`}
                onClick={() => setActiveCategory(group.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                  selected
                    ? "bg-white/[0.12] font-medium text-neutral-100"
                    : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
                }`}
              >
                {t(`localEngine.panel.cat.${group.id}`)}
              </button>
            );
          })}
        </div>

        <div
          data-testid="local-engine-installed-summary"
          className="px-0.5 text-[11px] text-neutral-400"
        >
          {state.models.some((model) => model.installed)
            ? t("localEngine.panel.installedSummary", {
                count: state.models.filter((model) => model.installed).length,
                size: formatSize(
                  state.models
                    .filter((model) => model.installed)
                    .reduce(
                      (sum, model) => sum + (Number(model.sizeBytes) || Number(model.expectedBytes) || 0),
                      0,
                    ),
                ),
              })
            : t("localEngine.panel.noModelsInstalled")}
        </div>

        {/* Categorized model groups with clear purpose descriptions */}
        <div className="flex flex-col gap-3">
          {visibleGroups.map((group) => (
            <div
              key={group.id}
              data-testid={`local-engine-group-${group.id}`}
              className="flex flex-col gap-1.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
                <h3 className="text-xs font-medium text-neutral-200">
                  {t(`localEngine.panel.cat.${group.id}`)}
                </h3>
                <span className="text-[11px] text-neutral-400">
                  {t(`localEngine.panel.cat.${group.id}Desc`)}
                </span>
              </div>

              <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl bg-white/[0.03] px-3">
                {group.models.map((model) => {
                  const live = progressByModel[model.id] || model.download;
                  const isDownloading = live?.status === "downloading";
                  const isPaused = live?.status === "paused";
                  const pct = live?.percent ?? 0;
                  const diskFreeBytes = Number(state.storage?.freeBytes) || 0;
                  const diskSpace = diskSpaceVerdict({
                    freeBytes: diskFreeBytes,
                    requiredBytes: Number(model.expectedBytes) || 0,
                  });
                  const deleteBlocked = deleteBlockedReason({
                    busy: Boolean(busy),
                    downloading: isDownloading,
                    connected: state.connected,
                    hasDesktopBridge,
                  });
                  const deleteBlockedText =
                    deleteBlocked === "downloading"
                      ? t("localEngine.panel.deleteBlockedDownloading")
                      : deleteBlocked === "busy"
                        ? t("localEngine.panel.deleteBlockedBusy")
                        : deleteBlocked === "disconnected"
                          ? t("localEngine.panel.statusDisconnected")
                          : "";
                  const isBundled = model.tier === "bundled";
                  const stateId = localModelStateOf({ ...model, download: live ?? model.download });
                  const stateLabel = t(LOCAL_MODEL_STATE_LABEL_KEY[stateId], {
                    percent: pct,
                    reason: live?.error || model.download?.error || "unknown",
                  });
                  return (
                    <div
                      key={model.id}
                      data-testid={`local-engine-model-${model.id}`}
                      className="flex flex-col gap-1.5 py-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <LocalModelIcon model={model} />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-100">
                              <span className="truncate" title={model.name}>
                                {model.name}
                              </span>
                              {isModelRecommendedForHardware(model, hardwareProfile) ? (
                                <span className="rounded-md bg-[#a7ffd4]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#a7ffd4]">
                                  {t("localEngine.panel.recommended")}
                                </span>
                              ) : null}
                              {model.highMemory ? (
                                <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                                  {t("localEngine.panel.highMemory")}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-[11px] text-neutral-400">
                              {stateId === LOCAL_MODEL_STATE.DOWNLOADING
                                ? stateLabel
                                : model.installed
                                  ? `${stateLabel} · ${formatSize(model.sizeBytes || model.expectedBytes)}`
                                  : model.configurableSource
                                    ? `${formatSize(model.expectedBytes)} · ${t("localEngine.panel.sourceConfigurable")}`
                                    : `${formatSize(model.expectedBytes)} · ${t("localEngine.panel.downloadable")}${
                                        diskFreeBytes > 0
                                          ? ` · ${t("localEngine.panel.diskFree", { size: formatSize(diskFreeBytes) })}`
                                          : ""
                                      }`}
                            </div>
                            {diskSpace.status === "insufficient" ? (
                              <div
                                data-testid={`local-engine-disk-warning-${model.id}`}
                                className="mt-0.5 text-[10px] leading-4 text-amber-300"
                              >
                                {t("localEngine.panel.diskInsufficient", {
                                  needed: formatSize(diskSpace.neededBytes),
                                  free: formatSize(diskSpace.freeBytes),
                                })}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {(() => {
                            const publicDownloadUrl =
                              resolveModelPublicDownloadUrl(model, hfEndpoint);
                            if (!publicDownloadUrl) return null;
                            const sourceName =
                              hfEndpoint === VOO_HF_MIRROR_ORIGIN
                                ? t("localEngine.panel.downloadSourceMirror")
                                : t("localEngine.panel.downloadSourceHub");
                            const linkTitle = t(
                              "localEngine.panel.openPublicDownload",
                              { source: sourceName },
                            );
                            return (
                              <a
                                href={publicDownloadUrl}
                                target="_blank"
                                rel="noreferrer"
                                title={linkTitle}
                                aria-label={linkTitle}
                                data-testid={`local-engine-link-${model.id}`}
                                className="flex size-7 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
                              >
                                <ExternalLink
                                  size={12}
                                  strokeWidth={1.6}
                                  aria-hidden="true"
                                />
                              </a>
                            );
                          })()}
                      {isDownloading || isPaused ? (
                            <>
                              <Button
                                type="button"
                                data-testid={isPaused ? `local-engine-resume-${model.id}` : `local-engine-pause-${model.id}`}
                                onClick={() =>
                                  isPaused
                                    ? void handleInstall(model.id)
                                    : void handlePauseInstall(model.id)
                                }
                              >
                                {isPaused
                                  ? t("localEngine.panel.resume")
                                  : t("localEngine.panel.pause")}
                              </Button>
                              <Button
                                type="button"
                                onClick={() => void handleCancelInstall(model.id)}
                              >
                                {t("localEngine.panel.cancel")}
                              </Button>
                            </>
                          ) : model.installed ? (
                            isBundled ? (
                              <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                                {t("localEngine.panel.ready")}
                              </span>
                            ) : (
                              <>
                                <span
                                  data-testid={`local-engine-downloaded-${model.id}`}
                                  className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-400"
                                >
                                  {t("localEngine.panel.downloaded")}
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  data-testid={`local-engine-delete-${model.id}`}
                                  disabled={Boolean(deleteBlocked)}
                                  title={deleteBlockedText || undefined}
                                  onClick={() => setConfirmRemoveId(model.id)}
                                >
                                  {t("localEngine.panel.delete")}
                                </Button>
                              </>
                            )
                          ) : !model.configurableSource ? (() => {
                            const directUrl = resolveModelPublicDownloadUrl(
                              model,
                              hfEndpoint,
                            );
                            const canEngineInstall =
                              state.connected || hasDesktopBridge;
                            if (!canEngineInstall && directUrl) {
                              return (
                                <a
                                  href={directUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  data-testid={`local-engine-download-${model.id}`}
                                  className="inline-flex min-h-8 items-center rounded-lg bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-neutral-100 outline-none transition-colors hover:bg-white/[0.14] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                                >
                                  <IconDownload size={12} className="mr-1 inline" />
                                  {t("localEngine.panel.download")}
                                </a>
                              );
                            }
                            return (
                              <Button
                                type="button"
                                data-testid={`local-engine-download-${model.id}`}
                                disabled={
                                  Boolean(busy) ||
                                  !canEngineInstall ||
                                  diskSpace.status === "insufficient"
                                }
                                title={
                                  !canEngineInstall
                                    ? t("localEngine.panel.statusDisconnected")
                                    : diskSpace.status === "insufficient"
                                      ? t("localEngine.panel.diskInsufficient", {
                                          needed: formatSize(diskSpace.neededBytes),
                                          free: formatSize(diskSpace.freeBytes),
                                        })
                                      : undefined
                                }
                                onClick={() => void handleInstall(model.id)}
                              >
                                <IconDownload size={12} className="mr-1 inline" />
                                {t("localEngine.panel.download")}
                              </Button>
                            );
                          })() : null}
                        </div>
                      </div>

                      {confirmRemoveId === model.id ? (
                        <LocalModelDeleteConfirm
                          modelName={model.name}
                          sizeBytes={freedBytesForModel(model)}
                          disabledReason={deleteBlockedText}
                          onConfirm={() => void handleRemove(model.id)}
                          onKeep={() => setConfirmRemoveId(null)}
                          t={t}
                        />
                      ) : null}
                      {isDownloading || isPaused ? (
                        <LocalModelDownloadProgress
                          percent={pct}
                          downloadedBytes={live?.downloadedBytes ?? 0}
                          totalBytes={live?.totalBytes ?? 0}
                          speedBytesPerSecond={isDownloading ? live?.speedBytesPerSecond ?? 0 : 0}
                          paused={isPaused}
                          t={t}
                        />
                      ) : null}
                      {live?.status === "failed" ? (
                        <p role="alert" className="text-[11px] leading-4 text-rose-300">
                          {t("localEngine.panel.installFailedReason", {
                            reason: live.error || "unknown",
                          })}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {notice ? (
          <p role="status" className="text-xs text-neutral-300">
            {notice}
          </p>
        ) : null}
      </div>
    </SettingsSection>
  );
}
