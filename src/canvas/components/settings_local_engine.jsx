import { useCallback, useEffect, useRef, useState } from "react";
import {
  VOO_ALL_CATALOG_MODELS,
  VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
  VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR,
} from "../../shared/local_engine_contract.js";
import {
  cancelVooEngineModelInstall,
  discoverVooLocalEngine,
  getVooEngineModelProgress,
  installVooEngineModel,
  removeVooEngineModel,
  setVooEngineStorageDir,
} from "../../shared/voo_engine_client.js";
import { useI18n } from "../use_i18n.js";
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
import { Button } from "./ui/button.jsx";

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / 1024 ** 2;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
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

export default function SettingsLocalEngine() {
  const { t } = useI18n();
  const [endpoint, setEndpoint] = useState(VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT);
  const [storageDir, setStorageDir] = useState(VOO_LOCAL_ENGINE_DEFAULT_EXTERNAL_MODELS_DIR);
  const [state, setState] = useState({
    connected: false,
    source: null,
    health: null,
    runtimes: null,
    models: defaultModelList(),
  });
  const [busy, setBusy] = useState("load");
  const [notice, setNotice] = useState("");
  const [progressByModel, setProgressByModel] = useState({});
  const pollTimerRef = useRef(null);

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
          runtimes: result.runtimes || null,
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
    void refresh();
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const pollDownload = useCallback(
    (modelId) => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(async () => {
        try {
          const res = await getVooEngineModelProgress(modelId, { endpoint });
          const progress = res?.progress;
          if (!progress) return;
          setProgressByModel((prev) => ({ ...prev, [modelId]: progress }));
          if (progress.status !== "downloading") {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            if (progress.status === "failed") {
              setNotice(t("localEngine.panel.installFailed"));
            }
            void refresh({ targetEndpoint: endpoint });
          }
        } catch {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      }, 600);
    },
    [endpoint, refresh, t],
  );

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
    setBusy(`install:${modelId}`);
    setNotice("");
    try {
      const res = await installVooEngineModel(modelId, { endpoint });
      if (res?.ok) {
        setProgressByModel((prev) => ({
          ...prev,
          [modelId]: res.download || { status: "downloading", percent: 0 },
        }));
        pollDownload(modelId);
      } else {
        setNotice(t("localEngine.panel.installFailed"));
      }
    } catch {
      setNotice(t("localEngine.panel.installFailed"));
    } finally {
      setBusy("");
    }
  }

  async function handleCancelInstall(modelId) {
    try {
      await cancelVooEngineModelInstall(modelId, { endpoint });
      setProgressByModel((prev) => {
        const next = { ...prev };
        delete next[modelId];
        return next;
      });
      await refresh({ targetEndpoint: endpoint });
    } catch {
      // ignore
    }
  }

  async function handleRemove(modelId) {
    if (busy) return;
    setBusy(`remove:${modelId}`);
    setNotice("");
    try {
      await removeVooEngineModel(modelId, { endpoint });
      await refresh({ targetEndpoint: endpoint });
    } finally {
      setBusy("");
    }
  }

  const lightweightModels = state.models.filter((m) => m.tier === "bundled");
  const heavyModels = state.models.filter((m) => m.tier !== "bundled");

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
      <div className="flex flex-col gap-3">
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
              <div className="truncate font-medium text-neutral-100">{statusLabel}</div>
              <div className="truncate text-[11px] text-neutral-400">
                {t("localEngine.panel.sharedHint")}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {state.health?.platform ? (
              <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-neutral-300">
                {state.health.platform}
              </span>
            ) : null}
            <span className="font-mono text-[11px] text-neutral-400">
              {state.runtimes?.hy3d?.binaryFound
                ? t("localEngine.panel.hy3dReady")
                : t("localEngine.panel.hy3dMissing")}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="lg"
            variant="primary"
            data-testid="local-engine-connect-btn"
            disabled={Boolean(busy)}
            onClick={() => void handleStartOrReconnect()}
          >
            <IconRefresh size={13} className="mr-1.5 inline" />
            {!state.connected && hasDesktopBridge
              ? t("localEngine.panel.start")
              : state.connected
                ? t("localEngine.panel.refresh")
                : t("localEngine.panel.reconnect")}
          </Button>
          {hasDesktopBridge && state.connected && state.source === "managed" ? (
            <Button
              type="button"
              size="lg"
              variant="ghost"
              disabled={Boolean(busy)}
              onClick={() => void handleStop()}
            >
              {t("localEngine.panel.stop")}
            </Button>
          ) : null}
        </div>

        {!state.connected && !hasDesktopBridge ? (
          <p className="rounded-xl bg-white/[0.02] px-3 py-2 text-xs text-neutral-400">
            {t("localEngine.panel.webGuide")}{" "}
            <code className="rounded-md bg-black/40 px-1.5 py-0.5 font-mono text-[11px] text-neutral-200">
              npm run local-engine:start
            </code>
          </p>
        ) : null}

        <form className="flex flex-col gap-3" onSubmit={handleSaveStorage}>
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
            <p className="mt-1 text-[11px] text-neutral-500">
              {t("localEngine.panel.storageHint")}
            </p>
          </SettingsField>
        </form>

        <div className="flex flex-col gap-1.5">
          <h3 className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
            {t("localEngine.panel.lightweightTitle")}
          </h3>
          <div
            data-testid="local-engine-lightweight-list"
            className="flex flex-col divide-y divide-white/[0.06] rounded-xl bg-white/[0.02] px-3"
          >
            {lightweightModels.map((model) => (
              <div
                key={model.id}
                data-testid={`local-engine-model-${model.id}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-neutral-200">
                    <span className="truncate">{model.name}</span>
                    <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
                      {model.capability}
                    </span>
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    {formatSize(model.sizeBytes || model.expectedBytes)} ·{" "}
                    {model.installed
                      ? t("localEngine.panel.ready")
                      : t("localEngine.panel.downloadable")}
                  </div>
                </div>
                {model.installed ? (
                  <span className="rounded-md bg-[#a7ffd4]/15 px-2 py-0.5 font-mono text-[10px] text-[#a7ffd4]">
                    {t("localEngine.panel.ready")}
                  </span>
                ) : (
                  <Button
                    type="button"
                    disabled={Boolean(busy) || !state.connected}
                    onClick={() => void handleInstall(model.id)}
                  >
                    <IconDownload size={12} className="mr-1 inline" />
                    {t("localEngine.panel.download")}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <h3 className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
            {t("localEngine.panel.heavyTitle")}
          </h3>
          <div
            data-testid="local-engine-heavy-list"
            className="flex flex-col divide-y divide-white/[0.06] rounded-xl bg-white/[0.02] px-3"
          >
            {heavyModels.map((model) => {
              const live = progressByModel[model.id] || model.download;
              const isDownloading = live?.status === "downloading";
              const pct = live?.percent ?? 0;
              return (
                <div
                  key={model.id}
                  data-testid={`local-engine-model-${model.id}`}
                  className="flex flex-col gap-1.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-200">
                        <span className="truncate">{model.name}</span>
                        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
                          {model.capability}
                        </span>
                        {model.recommended ? (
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
                        {isDownloading
                          ? t("localEngine.panel.downloading", { percent: pct })
                          : model.installed
                            ? `${t("localEngine.panel.ready")} · ${formatSize(model.sizeBytes || model.expectedBytes)}`
                            : model.configurableSource
                              ? `${formatSize(model.expectedBytes)} · ${t("localEngine.panel.sourceConfigurable")}`
                              : `${formatSize(model.expectedBytes)} · ${t("localEngine.panel.downloadable")}`}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isDownloading ? (
                        <Button
                          type="button"
                          onClick={() => void handleCancelInstall(model.id)}
                        >
                          {t("localEngine.panel.cancel")}
                        </Button>
                      ) : model.installed ? (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={Boolean(busy) || !state.connected}
                          onClick={() => void handleRemove(model.id)}
                        >
                          {t("localEngine.panel.remove")}
                        </Button>
                      ) : !model.configurableSource ? (
                        <Button
                          type="button"
                          disabled={Boolean(busy) || !state.connected}
                          onClick={() => void handleInstall(model.id)}
                        >
                          <IconDownload size={12} className="mr-1 inline" />
                          {t("localEngine.panel.download")}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {isDownloading ? (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-[#a7ffd4] transition-all"
                        style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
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
