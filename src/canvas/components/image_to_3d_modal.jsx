import PropTypes from "prop-types";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  HY3D_DEFAULT_PAINT_SLOT,
  HY3D_DEFAULT_SHAPE_SLOT,
  HY3D_MODE,
  HY3D_MODEL_SLOTS,
  isHy3dHighMemoryRisk,
} from "../../shared/hy3d_swift_contract.js";
import {
  cancelHy3dDownload,
  cancelHy3dJob,
  downloadHy3dWeights,
  getHy3dSwiftStatus,
  glbBase64ToBlob,
  onHy3dDownloadProgress,
  onHy3dProgress,
  runHy3dImageTo3D,
  saveHy3dGlb,
} from "../../shared/hy3d_swift_client.js";
import {
  IconAlertTriangle,
  IconBox3,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconDownload,
  IconSettings,
  IconUpload,
} from "../icons.jsx";
import { useI18n } from "../use_i18n.js";
import { importEditorModel3dFile } from "./editor_media_import.js";
import { useModalFocus } from "./use_modal_focus.js";
import { Button } from "./ui/button.jsx";
import {
  bitmapToPngDataUrl,
  loadHy3dPreferences,
  saveHy3dPreferences,
} from "./hy3d_preferences.js";

function bitmapToDataUrl(bitmap) {
  if (!bitmap || typeof document === "undefined") return null;
  const w = bitmap.naturalWidth ?? bitmap.width;
  const h = bitmap.naturalHeight ?? bitmap.height;
  if (!w || !h) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

function errorKeyForCode(code) {
  const short = String(code || "").replace(/^hy3d\./, "");
  const known = new Set([
    "desktopOnly",
    "unsupportedPlatform",
    "binaryMissing",
    "metallibMissing",
    "weightsMissing",
    "invalidInput",
    "outOfMemory",
    "cancelled",
    "timeout",
    "processFailed",
    "downloadFailed",
  ]);
  return known.has(short) ? `hy3d.error.${short}` : "hy3d.error.processFailed";
}

export default function ImageTo3dModal({
  open = false,
  onClose,
  engine = null,
  selectedImage = null,
  getBitmap = null,
  onOpenSettings = null,
}) {
  const { t } = useI18n();
  const dialogRef = useRef(null);
  const fileInputRef = useRef(null);
  const activeJobIdRef = useRef(null);

  const initialPrefs = useRef(null);
  if (!initialPrefs.current) initialPrefs.current = loadHy3dPreferences();

  const [status, setStatus] = useState(null);
  const [sourceDataUrl, setSourceDataUrl] = useState(null);
  const [sourceName, setSourceName] = useState("");
  const [mode, setMode] = useState(initialPrefs.current.mode);
  const [shapeSlot, setShapeSlot] = useState(initialPrefs.current.shapeSlot);
  const [paintSlot, setPaintSlot] = useState(initialPrefs.current.paintSlot);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [steps, setSteps] = useState(initialPrefs.current.steps);
  const [octree, setOctree] = useState(initialPrefs.current.octree);
  const [quantize, setQuantize] = useState(initialPrefs.current.quantize);
  const [noSuperres, setNoSuperres] = useState(initialPrefs.current.noSuperres);

  useEffect(() => {
    saveHy3dPreferences({
      mode,
      shapeSlot,
      paintSlot,
      steps,
      octree,
      quantize,
      noSuperres,
    });
  }, [mode, shapeSlot, paintSlot, steps, octree, quantize, noSuperres]);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadPct, setDownloadPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [result, setResult] = useState(null);

  useModalFocus({ open, dialogRef, onClose: running ? undefined : onClose });

  const loadSelectedFromCanvas = useCallback(() => {
    if (!selectedImage || selectedImage.kind !== "image") return false;
    const bmp = getBitmap?.(selectedImage);
    const dataUrl = bitmapToPngDataUrl(bmp);
    if (!dataUrl) return false;
    setSourceDataUrl(dataUrl);
    setSourceName(selectedImage.name || "canvas-image.png");
    setErrorMsg("");
    setResult(null);
    return true;
  }, [selectedImage, getBitmap]);

  useEffect(() => {
    if (!open) return undefined;
    setErrorMsg("");
    setResult(null);
    setProgress(null);
    void getHy3dSwiftStatus().then(setStatus);
    loadSelectedFromCanvas();
    const unsubProgress = onHy3dProgress((event) => {
      if (activeJobIdRef.current && event?.jobId && event.jobId !== activeJobIdRef.current) {
        return;
      }
      setProgress(event);
    });
    const unsubDownload = onHy3dDownloadProgress((event) => {
      setDownloadPct(event?.percent ?? 0);
    });
    return () => {
      unsubProgress?.();
      unsubDownload?.();
    };
  }, [open, loadSelectedFromCanvas]);

  if (!open) return null;

  const totalRamGb = status?.totalMemoryBytes
    ? Math.round(status.totalMemoryBytes / (1024 ** 3))
    : 24;
  const highMemRisk = isHy3dHighMemoryRisk(status?.totalMemoryBytes, mode);

  const shapeSlots = (status?.slots?.length ? status.slots : HY3D_MODEL_SLOTS).filter(
    (s) => s.kind === "shape",
  );
  const paintSlots = (status?.slots?.length ? status.slots : HY3D_MODEL_SLOTS).filter(
    (s) => s.kind === "paint",
  );
  const activeShapeSlot = shapeSlots.find((s) => s.id === shapeSlot);
  const activePaintSlot = paintSlots.find((s) => s.id === paintSlot);
  const missingShapeWeights = Boolean(status?.available && !activeShapeSlot?.ready);
  const missingPaintWeights = Boolean(
    status?.available && mode === HY3D_MODE.GENERATE && !activePaintSlot?.ready,
  );
  const canGenerate =
    Boolean(sourceDataUrl) &&
    Boolean(status?.available) &&
    Boolean(status?.binaryFound) &&
    Boolean(status?.metallibFound) &&
    !missingShapeWeights &&
    !missingPaintWeights &&
    !running &&
    !downloading;

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSourceDataUrl(String(reader.result || ""));
      setSourceName(file.name);
      setErrorMsg("");
      setResult(null);
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadShapeSmall = async () => {
    if (downloading || running) return;
    setDownloading(true);
    setDownloadPct(0);
    setErrorMsg("");
    try {
      const res = await downloadHy3dWeights({ slotId: shapeSlot });
      if (res?.ok && res.status) {
        setStatus({ available: true, ...res.status });
      } else if (res?.code && res.code !== "hy3d.cancelled") {
        setErrorMsg(t(errorKeyForCode(res.code)));
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleGenerate = async () => {
    if (!canGenerate) return;
    const jobId = `hy3d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    activeJobIdRef.current = jobId;
    setRunning(true);
    setErrorMsg("");
    setResult(null);
    setProgress({ jobId, phase: "starting", percent: 0, stage: "starting" });

    try {
      const res = await runHy3dImageTo3D({
        jobId,
        mode,
        imageDataUrl: sourceDataUrl,
        shapeSlot,
        paintSlot: mode === HY3D_MODE.GENERATE ? paintSlot : undefined,
        steps,
        octree,
        quantize: quantize || undefined,
        noSuperres: mode === HY3D_MODE.GENERATE ? noSuperres : false,
      });

      if (!res?.ok) {
        setErrorMsg(t(errorKeyForCode(res?.code)));
        return;
      }

      setResult(res);
      if (engine && res.glbBase64) {
        const blob = glbBase64ToBlob(res.glbBase64);
        const baseName = (sourceName || "Model").replace(/\.[a-z0-9]+$/i, "");
        await importEditorModel3dFile(engine, blob, {
          name: `${baseName}-3d.glb`,
          modelMeta: {
            vertices: res.vertices,
            faces: res.faces,
            mode: res.mode,
            modelSlot: res.shapeSlot,
          },
        });
      }
    } catch {
      setErrorMsg(t("hy3d.error.processFailed"));
    } finally {
      activeJobIdRef.current = null;
      setRunning(false);
    }
  };

  const handleCancel = async () => {
    if (downloading) {
      await cancelHy3dDownload();
      return;
    }
    if (running && activeJobIdRef.current) {
      await cancelHy3dJob(activeJobIdRef.current);
    }
  };

  return createPortal(
    <div
      role="presentation"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onPointerDown={(event) => {
        if (!running && event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-label={t("hy3d.modalTitle")}
        data-testid="image-to-3d-modal"
        className="flex w-full max-w-[520px] flex-col overflow-hidden rounded-3xl bg-neutral-950 text-neutral-200 shadow-panel"
      >
        <header className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-2">
            <IconBox3 size={16} className="text-accent-purple" />
            <h2 className="text-xs font-medium tracking-wide text-neutral-100">
              {t("hy3d.modalTitle")}
            </h2>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex size-8 items-center justify-center rounded-lg bg-white/[0.04] text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 disabled:opacity-40"
          >
            <IconClose size={14} />
          </button>
        </header>

        <div className="flex flex-col gap-4 px-5 pb-5">
          {/* Reference image picker */}
          <div className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-3">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-neutral-900">
              {sourceDataUrl ? (
                <img
                  src={sourceDataUrl}
                  alt={sourceName}
                  className="h-full w-full object-contain"
                />
              ) : (
                <IconBox3 size={22} className="text-neutral-500" />
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="truncate text-xs text-neutral-200">
                {sourceName || t("hy3d.noSourceImage")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  disabled={running}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <IconUpload size={12} className="mr-1.5 inline" />
                  {t("hy3d.chooseLocalImage")}
                </Button>
                {selectedImage?.kind === "image" ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={running}
                    onClick={loadSelectedFromCanvas}
                  >
                    {t("hy3d.useSelectedImage")}
                  </Button>
                ) : null}
              </div>
              <input
                ref={fileInputRef}
                data-testid="hy3d-file-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={handleFileChange}
              />
            </div>
          </div>

          {/* Mode & Model selection */}
          <div className="flex flex-col gap-2.5">
            <label className="flex flex-col gap-1 text-[11px] text-neutral-400">
              <span>{t("hy3d.modeLabel")}</span>
              <select
                data-testid="hy3d-mode-select"
                value={mode}
                disabled={running}
                onChange={(event) => setMode(event.target.value)}
                className="h-9 rounded-xl bg-neutral-900 px-3 text-xs text-neutral-100 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]"
              >
                <option value={HY3D_MODE.SHAPE}>{t("hy3d.mode.shape")}</option>
                <option value={HY3D_MODE.GENERATE}>{t("hy3d.mode.generate")}</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] text-neutral-400">
              <span>{t("hy3d.slotLabel")}</span>
              <select
                data-testid="hy3d-slot-select"
                value={shapeSlot}
                disabled={running}
                onChange={(event) => {
                  const id = event.target.value;
                  setShapeSlot(id);
                  const found = shapeSlots.find((s) => s.id === id);
                  if (found?.defaultSteps) setSteps(found.defaultSteps);
                }}
                className="h-9 rounded-xl bg-neutral-900 px-3 text-xs text-neutral-100 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]"
              >
                {shapeSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {t(slot.labelKey)}
                  </option>
                ))}
              </select>
            </label>

            {mode === HY3D_MODE.GENERATE ? (
              <label className="flex flex-col gap-1 text-[11px] text-neutral-400">
                <span>{t("hy3d.paintSlotLabel")}</span>
                <select
                  data-testid="hy3d-paint-slot-select"
                  value={paintSlot}
                  disabled={running}
                  onChange={(event) => setPaintSlot(event.target.value)}
                  className="h-9 rounded-xl bg-neutral-900 px-3 text-xs text-neutral-100 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]"
                >
                  {paintSlots.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {t(slot.labelKey)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {highMemRisk ? (
              <div
                role="alert"
                data-testid="hy3d-high-memory-warning"
                className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
              >
                <IconAlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-400" />
                <span>{t("hy3d.highMemoryWarning", { ramGb: totalRamGb })}</span>
              </div>
            ) : null}
          </div>

          {/* Progressive disclosure: Advanced knobs */}
          <div>
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-neutral-200"
            >
              {advancedOpen ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
              <span>{t("hy3d.advancedToggle")}</span>
            </button>
            {advancedOpen ? (
              <div className="mt-2 grid grid-cols-3 gap-2 rounded-xl bg-white/[0.03] p-3 text-[11px] text-neutral-400">
                <label className="flex flex-col gap-1">
                  <span>{t("hy3d.steps")}</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={steps}
                    disabled={running}
                    onChange={(event) => setSteps(Number(event.target.value) || 30)}
                    className="h-8 rounded-lg bg-neutral-900 px-2 text-xs text-neutral-100 outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span>{t("hy3d.octree")}</span>
                  <select
                    value={octree}
                    disabled={running}
                    onChange={(event) => setOctree(Number(event.target.value))}
                    className="h-8 rounded-lg bg-neutral-900 px-2 text-xs text-neutral-100 outline-none"
                  >
                    <option value={128}>128</option>
                    <option value={192}>192</option>
                    <option value={256}>256</option>
                    <option value={384}>384</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span>{t("hy3d.quantize")}</span>
                  <select
                    value={quantize}
                    disabled={running}
                    onChange={(event) => setQuantize(Number(event.target.value))}
                    className="h-8 rounded-lg bg-neutral-900 px-2 text-xs text-neutral-100 outline-none"
                  >
                    <option value={0}>{t("hy3d.quantize.fp16")}</option>
                    <option value={8}>{t("hy3d.quantize.q8")}</option>
                    <option value={4}>{t("hy3d.quantize.q4")}</option>
                  </select>
                </label>
                {mode === HY3D_MODE.GENERATE ? (
                  <label className="col-span-3 mt-1 flex items-center gap-2 text-neutral-300">
                    <input
                      type="checkbox"
                      checked={noSuperres}
                      disabled={running}
                      onChange={(event) => setNoSuperres(event.target.checked)}
                      className="flat-check"
                    />
                    <span>{t("hy3d.noSuperres")}</span>
                  </label>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Runtime status & quick setup */}
          {status && (!status.available || !status.binaryFound || !status.metallibFound || missingShapeWeights || missingPaintWeights) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-xs">
              <span className="text-neutral-300">
                {!status.available
                  ? t("hy3d.status.desktopOnly")
                  : !status.binaryFound
                    ? t("hy3d.status.binaryMissing")
                    : !status.metallibFound
                      ? t("hy3d.status.metallibMissing")
                      : t("hy3d.status.weightsMissing")}
              </span>
              <div className="flex items-center gap-1.5">
                {status.available && status.binaryFound && status.metallibFound && missingShapeWeights && !downloading ? (
                  <Button type="button" onClick={handleDownloadShapeSmall}>
                    <IconDownload size={12} className="mr-1 inline" />
                    {t("hy3d.downloadShapeSmall")}
                  </Button>
                ) : null}
                {onOpenSettings ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      onClose?.();
                      onOpenSettings();
                    }}
                  >
                    <IconSettings size={12} className="mr-1 inline" />
                    {t("hy3d.openSettings")}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Live progress bar */}
          {(running || downloading) ? (
            <div data-testid="hy3d-progress" className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-neutral-300">
                <span className="truncate">
                  {downloading
                    ? t("hy3d.downloading", { percent: downloadPct })
                    : progress?.phase === "queued"
                      ? t("hy3d.queued")
                      : progress?.stage || t("hy3d.generating")}
                </span>
                <span>{downloading ? `${downloadPct}%` : `${progress?.percent ?? 0}%`}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#a7ffd4] transition-all"
                  style={{ width: `${downloading ? downloadPct : progress?.percent ?? 5}%` }}
                />
              </div>
            </div>
          ) : null}

          {/* Result summary */}
          {result?.ok ? (
            <div
              data-testid="hy3d-result-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#a7ffd4]/10 px-3 py-2 text-xs text-[#a7ffd4]"
            >
              <span>
                {t("hy3d.done", {
                  vertices: result.vertices ?? 0,
                  faces: result.faces ?? 0,
                  duration: result.durationSec ?? 0,
                })}
              </span>
              <Button
                type="button"
                onClick={() =>
                  void saveHy3dGlb({
                    glbBase64: result.glbBase64,
                    defaultName: `${(sourceName || "model").replace(/\.[a-z0-9]+$/i, "")}.glb`,
                  })
                }
              >
                {t("hy3d.exportGlb")}
              </Button>
            </div>
          ) : null}

          {errorMsg ? (
            <p role="alert" data-testid="hy3d-error" className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {errorMsg}
            </p>
          ) : null}

          {/* Footer actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            {(running || downloading) ? (
              <Button type="button" data-testid="hy3d-cancel-btn" onClick={handleCancel}>
                {t("hy3d.cancel")}
              </Button>
            ) : (
              <>
                <Button type="button" variant="ghost" onClick={onClose}>
                  {t("common.close")}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  data-testid="hy3d-generate-btn"
                  disabled={!canGenerate}
                  onClick={handleGenerate}
                >
                  {t("hy3d.generate")}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

ImageTo3dModal.propTypes = {
  open: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  engine: PropTypes.object,
  selectedImage: PropTypes.object,
  getBitmap: PropTypes.func,
  onOpenSettings: PropTypes.func,
};
