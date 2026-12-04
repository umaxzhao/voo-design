import { useCallback, useEffect, useState } from "react";
import {
  HY3D_DEFAULT_WEIGHTS_DIR,
  HY3D_MODEL_SLOTS,
} from "../../shared/hy3d_swift_contract.js";
import {
  cancelHy3dDownload,
  chooseHy3dBinary,
  chooseHy3dWeightsDir,
  downloadHy3dWeights,
  getHy3dSwiftStatus,
  onHy3dDownloadProgress,
  setHy3dSwiftConfig,
} from "../../shared/hy3d_swift_client.js";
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

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 ** 2);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export default function SettingsHy3dSwift() {
  const { t } = useI18n();
  const [status, setStatus] = useState(null);
  const [binaryPath, setBinaryPath] = useState("");
  const [weightsDir, setWeightsDir] = useState("");
  const [busy, setBusy] = useState("load");
  const [notice, setNotice] = useState("");
  const [downloadProgress, setDownloadProgress] = useState(null);

  const refresh = useCallback(async () => {
    setBusy("load");
    try {
      const next = await getHy3dSwiftStatus();
      setStatus(next);
      setBinaryPath(next.config?.binaryPath ?? "");
      setWeightsDir(next.config?.weightsDir ?? "");
    } finally {
      setBusy("");
    }
  }, []);

  useEffect(() => {
    void refresh();
    return onHy3dDownloadProgress((event) => {
      setDownloadProgress(event);
    });
  }, [refresh]);

  async function handleSave(event) {
    event?.preventDefault?.();
    if (busy) return;
    setBusy("save");
    setNotice("");
    try {
      const res = await setHy3dSwiftConfig({ binaryPath, weightsDir });
      if (res?.ok && res.status) {
        setStatus({ available: true, ...res.status });
        setNotice(t("hy3d.settings.saved"));
      }
    } finally {
      setBusy("");
    }
  }

  async function handleReset() {
    if (busy) return;
    setBusy("save");
    setNotice("");
    try {
      const res = await setHy3dSwiftConfig({ binaryPath: "", weightsDir: "" });
      if (res?.ok && res.status) {
        setBinaryPath("");
        setWeightsDir("");
        setStatus({ available: true, ...res.status });
        setNotice(t("hy3d.settings.saved"));
      }
    } finally {
      setBusy("");
    }
  }

  async function handleBrowseBinary() {
    if (busy) return;
    const res = await chooseHy3dBinary();
    if (res?.ok && res.status) {
      setBinaryPath(res.binaryPath || "");
      setStatus({ available: true, ...res.status });
      setNotice(t("hy3d.settings.saved"));
    }
  }

  async function handleBrowseWeights() {
    if (busy) return;
    const res = await chooseHy3dWeightsDir();
    if (res?.ok && res.status) {
      setWeightsDir(res.weightsDir || "");
      setStatus({ available: true, ...res.status });
      setNotice(t("hy3d.settings.saved"));
    }
  }

  async function handleDownloadSlot(slotId) {
    if (busy) return;
    setBusy(`download:${slotId}`);
    setNotice("");
    setDownloadProgress({ slotId, percent: 0 });
    try {
      const res = await downloadHy3dWeights({ slotId, weightsDir: weightsDir || undefined });
      if (res?.ok && res.status) {
        setStatus({ available: true, ...res.status });
      } else if (res?.code && res.code !== "hy3d.cancelled") {
        setNotice(t(`hy3d.error.${res.code.replace("hy3d.", "")}`));
      }
    } finally {
      setDownloadProgress(null);
      setBusy("");
    }
  }

  const desktopReady = Boolean(status?.available);
  const slots = status?.slots?.length ? status.slots : HY3D_MODEL_SLOTS.map((s) => ({ ...s, ready: false, sizeBytes: 0 }));

  return (
    <SettingsSection
      title={t("hy3d.settings.title")}
      hint={t("hy3d.settings.hint")}
      testId="hy3d-swift-settings"
    >
      {!desktopReady && busy !== "load" ? (
        <p role="status" className="text-xs text-neutral-400">
          {t("hy3d.status.desktopOnly")}
        </p>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={handleSave}>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {status?.ready ? (
                <IconCheck size={14} className="shrink-0 text-[#a7ffd4]" />
              ) : (
                <IconAlertTriangle size={14} className="shrink-0 text-amber-400" />
              )}
              <span className="truncate text-neutral-200">
                {status?.ready
                  ? t("hy3d.status.ready")
                  : !status?.binaryFound
                    ? t("hy3d.status.binaryMissing")
                    : !status?.metallibFound
                      ? t("hy3d.status.metallibMissing")
                      : t("hy3d.status.weightsMissing")}
              </span>
            </div>
            <span className="text-[11px] font-mono text-neutral-400">
              {status?.metallibFound
                ? t("hy3d.settings.metallibOk")
                : t("hy3d.settings.metallibMissing")}
            </span>
          </div>

          <SettingsField label={t("hy3d.settings.binaryPath")}>
            <div className="flex items-center gap-2">
              <input
                data-testid="hy3d-binary-path-input"
                className={`${SETTINGS_INPUT_CLASS} flex-1 font-mono text-[11px]`}
                type="text"
                spellCheck={false}
                value={binaryPath}
                disabled={Boolean(busy)}
                placeholder={status?.effectiveBinaryPath || t("hy3d.settings.binaryPlaceholder")}
                onChange={(event) => {
                  setBinaryPath(event.target.value);
                  setNotice("");
                }}
              />
              <Button
                type="button"
                size="lg"
                disabled={Boolean(busy)}
                onClick={handleBrowseBinary}
              >
                <IconFolderOpen size={13} className="mr-1.5 inline" />
                {t("hy3d.settings.browse")}
              </Button>
            </div>
          </SettingsField>

          <SettingsField label={t("hy3d.settings.weightsDir")}>
            <div className="flex items-center gap-2">
              <input
                data-testid="hy3d-weights-dir-input"
                className={`${SETTINGS_INPUT_CLASS} flex-1 font-mono text-[11px]`}
                type="text"
                spellCheck={false}
                value={weightsDir}
                disabled={Boolean(busy)}
                placeholder={status?.effectiveWeightsDir || HY3D_DEFAULT_WEIGHTS_DIR}
                onChange={(event) => {
                  setWeightsDir(event.target.value);
                  setNotice("");
                }}
              />
              <Button
                type="button"
                size="lg"
                disabled={Boolean(busy)}
                onClick={handleBrowseWeights}
              >
                <IconFolderOpen size={13} className="mr-1.5 inline" />
                {t("hy3d.settings.browse")}
              </Button>
            </div>
          </SettingsField>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="lg" variant="primary" disabled={Boolean(busy)}>
              {t("common.save")}
            </Button>
            <Button type="button" size="lg" disabled={Boolean(busy)} onClick={refresh}>
              <IconRefresh size={13} className="mr-1.5 inline" />
              {t("hy3d.settings.refresh")}
            </Button>
            {(binaryPath || weightsDir) ? (
              <Button type="button" size="lg" variant="ghost" disabled={Boolean(busy)} onClick={handleReset}>
                {t("hy3d.settings.reset")}
              </Button>
            ) : null}
          </div>

          <div className="mt-1 flex flex-col divide-y divide-white/[0.06] rounded-xl bg-white/[0.02] px-3">
            {slots.map((slot) => {
              const isDownloading = busy === `download:${slot.id}`;
              const canDownload = slot.kind === "shape" && !slot.ready;
              return (
                <div
                  key={slot.id}
                  data-testid={`hy3d-slot-${slot.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-neutral-200">
                      <span className="truncate">{t(slot.labelKey)}</span>
                      {slot.recommended ? (
                        <span className="rounded-md bg-[#a7ffd4]/15 px-1.5 py-0.5 text-[10px] font-mono text-[#a7ffd4]">
                          {t("hy3d.settings.recommendedBadge")}
                        </span>
                      ) : null}
                      {slot.highMemory ? (
                        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-mono text-amber-300">
                          {t("hy3d.settings.highMemoryBadge")}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[11px] text-neutral-400">
                      {isDownloading
                        ? t("hy3d.downloading", { percent: downloadProgress?.percent ?? 0 })
                        : slot.ready
                          ? t("hy3d.settings.slotReady", { size: formatBytes(slot.sizeBytes) })
                          : t("hy3d.settings.slotMissing")}
                    </div>
                  </div>
                  {isDownloading ? (
                    <Button type="button" onClick={() => void cancelHy3dDownload()}>
                      {t("common.cancel")}
                    </Button>
                  ) : canDownload ? (
                    <Button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void handleDownloadSlot(slot.id)}
                    >
                      <IconDownload size={12} className="mr-1 inline" />
                      {t("hy3d.settings.download")}
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>

          {notice ? (
            <p role="status" className="text-xs text-neutral-300">
              {notice}
            </p>
          ) : null}
        </form>
      )}
    </SettingsSection>
  );
}
