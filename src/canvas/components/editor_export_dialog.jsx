import { hasBlendModes } from "../editor/scene_model_core.js";
import { needsSvgRaster } from "../editor/svg-raster-support.js";
import { sceneVideoFormatSupported } from "../editor/scene-video-export.js";
import { replaceDocumentExtension } from "../store/save_formats.js";
import { exportFilename, isSourceFormat } from "../editor/export_filename.js";
import PropTypes from "prop-types";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../use_i18n.js";
import { CAPABILITY, isCapabilitySupported } from "../platform_capabilities.js";
import { useExportDialogKeyboard } from "./editor_hooks/use_export_dialog_keyboard.js";
import {
  nextEnabledRadioIndex,
  rovingRadioTabStop,
} from "./ui/radio_group.js";
import ScrubField from "./scrub_field.jsx";
import { IconAlertTriangle, IconChevronDown } from "../icons.jsx";

export async function serializeVooToFig(doc, options = {}) {
  const [{ buildFigContainer }, { createFigmaExportTemplate }, { serializeFigArchive },
    { collectFigmaImageAssets }, { readRequiredAsset }] = await Promise.all([
    import("../figma/voo-to-fig.js"), import("../figma/figma-schema.js"),
    import("../figma/fig-file.js"), import("../figma/figma-image-assets.js"),
    import("../store/project_io.js")]);
  const template = await createFigmaExportTemplate();
  const name = options.name || doc?.name || "Page 1";
  // A referenced picture must be written into the archive, not just named by a paint.
  const imageAssets = await collectFigmaImageAssets(doc, readRequiredAsset);
  const container = buildFigContainer(doc, template, { pageName: name, imageAssets });
  return serializeFigArchive(container, { name, images: imageAssets });
}

export const FORMATS = [
  Object.assign(["png", "editor.exportPng"], {
    id: "png",
    label: "editor.exportPng",
    extension: "png",
    mimeType: "image/png",
    description: "Export as PNG image",
  }),
  Object.assign(["jpeg", "editor.exportJpeg"], {
    id: "jpeg",
    label: "editor.exportJpeg",
    extension: "jpg",
    mimeType: "image/jpeg",
    description: "Export as JPEG image",
  }),
  Object.assign(["webp", "editor.exportWebp"], {
    id: "webp",
    label: "editor.exportWebp",
    extension: "webp",
    mimeType: "image/webp",
    description: "Export as WebP image",
  }),
  Object.assign(["svg", "editor.exportSvg"], {
    id: "svg",
    label: "editor.exportSvg",
    extension: "svg",
    mimeType: "image/svg+xml",
    description: "Export as SVG vector",
  }),
  Object.assign(["psd", "editor.exportPsd"], {
    id: "psd",
    label: "editor.exportPsd",
    extension: "psd",
    mimeType: "image/vnd.adobe.photoshop",
    description: "Export as Photoshop PSD file",
  }),
  Object.assign(["pdf", "editor.exportPdf"], {
    id: "pdf",
    label: "editor.exportPdf",
    extension: "pdf",
    mimeType: "application/pdf",
    description: "Export as PDF document",
  }),
  Object.assign(["fig", "editor.exportFigma"], {
    id: "fig",
    label: "editor.exportFigma",
    extension: "fig",
    mimeType: "application/octet-stream",
    description: "Export as Figma .fig file",
    serializer: serializeVooToFig,
  }),
];

const VIDEO_FORMATS = [["mp4", "MP4"], ["webm", "WebM"]];

function isVideo(format) {
  return VIDEO_FORMATS.some(([id]) => id === format);
}

/** Mirrors exportEditorImage: raster scales; vector and web formats keep document size. */
export function designExportDimensions({ width, height, format, scale }) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    return null;
  const factor = ["svg", "fig", "psd", "pdf", "zip"].includes(format)
    ? 1
    : scale;
  if (!Number.isFinite(factor) || factor <= 0) return null;
  const outputWidth = Math.max(1, Math.round(width * factor));
  const outputHeight = Math.max(1, Math.round(height * factor));
  return {
    width: format === "mp4" ? outputWidth + outputWidth % 2 : outputWidth,
    height: format === "mp4" ? outputHeight + outputHeight % 2 : outputHeight,
  };
}

export function EditorExportSummary({ dimensions, canChooseSaveLocation }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2 text-[11px] text-neutral-400">
      <dl className="flex flex-wrap items-center justify-between gap-2">
        <dt>{t("editor.exportResolution")}</dt>
        <dd
          data-testid="design-export-dimensions"
          aria-live="polite"
          className="tabular-nums text-neutral-200"
        >
          {dimensions
            ? `${dimensions.width} × ${dimensions.height} px`
            : t("editor.pen.unavailable")}
        </dd>
      </dl>
      <p>
        {t(
          canChooseSaveLocation
            ? "editor.exportChooseLocation"
            : "editor.exportBrowserLocation",
        )}
      </p>
    </div>
  );
}

EditorExportSummary.propTypes = {
  dimensions: PropTypes.shape({
    width: PropTypes.number.isRequired,
    height: PropTypes.number.isRequired,
  }),
  canChooseSaveLocation: PropTypes.bool.isRequired,
};

/**
 * Export range radio group: APG keys with roving tabindex, skipping the
 * ranges that are disabled (selection with nothing selected, all while busy).
 */
export function ExportRangeToggle({
  range,
  onRange,
  busy = false,
  selectedCount = 0,
  slicesCount = 0,
  htmlProject = false,
  t,
}) {
  const options = [
    { value: "frame", label: t("editor.exportRange.pageFrame"), disabled: busy },
    { value: "selection", label: t("editor.exportRange.selection"), disabled: busy || selectedCount === 0 },
    ...(slicesCount > 0 && !htmlProject
      ? [{ value: "slices", label: t("editor.exportRange.slices"), disabled: busy }]
      : []),
  ];
  const activeIndex = options.findIndex((option) => option.value === range);
  const tabStop = rovingRadioTabStop(options, activeIndex);
  return (
    <div
      className="flex gap-1 rounded-xl bg-white/[0.04] p-0.5 text-[11px]"
      role="radiogroup"
      aria-label={t("editor.exportRange")}
      onKeyDown={(event) => {
        const next = nextEnabledRadioIndex(options, activeIndex, event.key);
        if (next === -1) return;
        event.preventDefault();
        onRange(options[next].value);
        event.currentTarget.querySelectorAll('[role="radio"]')[next]?.focus();
      }}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={range === option.value}
          tabIndex={index === tabStop ? 0 : -1}
          disabled={option.disabled}
          onClick={() => onRange(option.value)}
          className={`flex-1 rounded-lg py-1.5 text-center transition-colors ${range === option.value ? "bg-white/[0.12] text-white" : "text-neutral-400 hover:text-white"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

ExportRangeToggle.propTypes = {
  range: PropTypes.string.isRequired,
  onRange: PropTypes.func.isRequired,
  busy: PropTypes.bool,
  selectedCount: PropTypes.number,
  slicesCount: PropTypes.number,
  htmlProject: PropTypes.bool,
  t: PropTypes.func.isRequired,
};

export default function EditorExportDialog({
  format,
  quality,
  scale,
  exportName,
  doc,
  documentWidth,
  documentHeight,
  selectedCount = 0,
  slicesCount = 0,
  selectionBounds = null,
  exportRange = "frame",
  onExportRange = null,
  busy,
  exportProgress,
  onFormat,
  onQuality,
  audioTrack = 0,
  onAudioTrack = null,
  onScale,
  onExport,
  onClose,
}) {
  const { t } = useI18n();
  const dialogRef = useRef(null);
  const [transparent, setTransparent] = useState(() => !hasBlendModes(doc));
  const [rasterHintOpen, setRasterHintOpen] = useState(false);
  const video = isVideo(format);
  const htmlProject = format === "zip";
  const project = isSourceFormat(format);
  const range = project || video || (htmlProject && exportRange === "slices") ? "frame" : exportRange;
  const availableVideo = VIDEO_FORMATS.filter(([id]) => sceneVideoFormatSupported(id));
  const formatGroups = project ? [
    ["editor.saveProject", [
      ["voo", "editor.saveVooFormat"], ["pen", "Pencil (.pen)"],
      ...FORMATS.filter(([id]) => isSourceFormat(id)),
    ]],
  ] : [
    ["editor.exportGroup.artwork", FORMATS.filter(([id]) => !isSourceFormat(id))],
    ["editor.exportGroup.video", availableVideo],
    ["editor.exportGroup.web", [["zip", "editor.exportHtmlProject"]]],
  ];
  const targetWidth =
    range === "selection" && selectionBounds?.width
      ? selectionBounds.width
      : documentWidth;
  const targetHeight =
    range === "selection" && selectionBounds?.height
      ? selectionBounds.height
      : documentHeight;
  // PNG/JPEG are raster by definition; warning that effects rasterise would
  // be noise. The hint only matters for formats that could stay vector.
  const rasterNodes =
    format === "svg"
      ? (doc?.nodes ?? []).filter(
          (node) => node.visible !== false && needsSvgRaster(node),
        )
      : [];
  const dimensions = designExportDimensions({
    width: targetWidth,
    height: targetHeight,
    format,
    scale,
  });
  const canChooseSaveLocation = isCapabilitySupported(
    CAPABILITY.NATIVE_MEDIA_SAVE_LOCATION,
  );
  useExportDialogKeyboard(dialogRef, onClose);
  return createPortal(
    <div
      data-testid="design-export-overlay"
      className="editor-export-overlay fixed inset-0 z-[110] flex items-center justify-center sm:items-start sm:justify-end"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="design-export-title"
        data-testid="design-export-dialog"
        className="ui-scroll flex max-h-full w-64 max-w-full flex-col gap-3 overflow-y-auto rounded-3xl bg-neutral-900 p-4 font-mono shadow-menu"
      >
        <h2 id="design-export-title" className="sr-only">
          {t(project ? "editor.saveSource" : "editor.exportTitle")}
        </h2>
        <div role="group" aria-label={t("editor.fileAction")} className="flex shrink-0 gap-1 rounded-xl bg-neutral-950 p-1">
          {[[true, "editor.saveSource", "voo"], [false, "editor.exportTitle", "png"]].map(([source, label, initial]) => (
            <button
              type="button"
              key={label}
              data-testid={source ? "file-mode-source" : "file-mode-export"}
              aria-pressed={project === source}
              disabled={busy}
              onClick={() => { if (project !== source) onFormat(initial); }}
              className={`min-h-8 flex-1 rounded-lg text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 [@media(pointer:coarse)]:min-h-[44px] ${project === source ? "bg-neutral-800 text-white" : "text-neutral-400 hover:text-white"}`}
            >
              {t(label)}
            </button>
          ))}
        </div>
        {onExportRange && !project && !video ? (
          <ExportRangeToggle
            range={range}
            onRange={onExportRange}
            busy={busy}
            selectedCount={selectedCount}
            slicesCount={slicesCount}
            htmlProject={htmlProject}
            t={t}
          />
        ) : null}
        <fieldset
          disabled={busy}
          className="flex min-w-0 flex-col gap-3 disabled:opacity-40"
        >
          <legend className="sr-only">{t("editor.exportFormat")}</legend>
          {formatGroups.filter(([, formats]) => formats.length).map(([group, formats]) => (
            <div key={group} role="group" aria-label={t(group)} className="flex flex-wrap gap-1">
              <span className="w-full text-[11px] text-neutral-400">{t(group)}</span>
              {formats.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={format === id}
                  onClick={() => onFormat(id)}
                  className={`flex min-h-8 [@media(pointer:coarse)]:min-h-[44px] items-center rounded-lg px-2 py-1 text-left text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${format === id ? "bg-white/[0.12] text-white" : "text-neutral-300 hover:bg-white/[0.06]"}`}
                >
                  {label.startsWith("editor.") ? t(label) : label}
                </button>
              ))}
            </div>
          ))}
          {(format === "jpeg" || format === "webp") && (
            <div className="flex items-center gap-2 text-[11px] text-neutral-400">
              <span aria-hidden="true" className="shrink-0">
                {t("editor.exportQuality")}
              </span>
              <ScrubField
                value={Math.round(quality * 100)}
                min={50}
                max={100}
                step={2}
                suffix="%"
                onValueChange={(next) => onQuality(next / 100)}
                ariaLabel={t("editor.exportQuality")}
                scrubHint={t("editor.props.dragToAdjust")}
                showRange
                className="min-w-0 flex-1"
              />
            </div>
          )}
          {!project && !video && !htmlProject && format !== "svg" && (
            <div className="flex gap-2" role="group" aria-label={t("editor.exportScale")}>
              {[1, 2, 3].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={scale === value}
                  onClick={() => onScale(value)}
                  className={`min-h-8 [@media(pointer:coarse)]:min-h-[44px] rounded-lg px-3 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${scale === value ? "bg-white/[0.12] text-white" : "text-neutral-400 hover:bg-white/[0.06]"}`}
                >
                  {value}×
                </button>
              ))}
            </div>
          )}
        </fieldset>
        {video ? (
          <label className="flex items-center gap-2 text-[11px] text-neutral-400">
            {t("editor.exportAudioTrack")}
            <select
              value={audioTrack}
              aria-label={t("editor.exportAudioTrack")}
              onChange={(event) => onAudioTrack?.(Number(event.currentTarget.value))}
              className="h-8 rounded-lg bg-neutral-800 px-2 text-[11px] text-neutral-100 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            >
              <option value={0}>{t("editor.exportAudioTrack.first")}</option>
              <option value={1}>{t("editor.exportAudioTrack.second")}</option>
            </select>
          </label>
        ) : null}
        {range !== "slices" && (
          <p className="break-all text-[11px] text-neutral-300" aria-live="polite" data-testid="design-export-filename">
            {project ? replaceDocumentExtension(exportName || "Untitled", "." + format) : exportFilename(exportName, format, scale)}
          </p>
        )}
        {!project && (
          <EditorExportSummary
            dimensions={dimensions}
            canChooseSaveLocation={canChooseSaveLocation}
          />
        )}
        {["png", "jpeg", "webp", "svg", "pdf"].includes(format) && (
          <label className="flex items-center gap-2 text-[11px] text-neutral-300">
            <input
              type="checkbox"
              disabled={busy || format === "jpeg"}
              aria-describedby={format === "jpeg" ? "export-jpeg-background" : undefined}
              checked={format !== "jpeg" && transparent}
              onChange={(event) => setTransparent(event.target.checked)}
            />
            {t("editor.exportTransparentBackground")}
          </label>
        )}
        {format === "jpeg" && (
          <p id="export-jpeg-background" className="text-[11px] text-neutral-400">{t("editor.exportJpegOpaqueBackground")}</p>
        )}
        {rasterNodes.length > 0 && (
          <div data-testid="design-export-raster-hint" className="text-[11px] text-amber-300">
            <button
              type="button"
              aria-expanded={rasterHintOpen}
              aria-controls="export-raster-list"
              onClick={() => setRasterHintOpen((open) => !open)}
              className="flex w-full items-start gap-1.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            >
              <IconAlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{t("svg.save.rasterized")}</span>
              <IconChevronDown
                size={12}
                aria-hidden="true"
                className={`mt-0.5 shrink-0 transition-transform ${rasterHintOpen ? "rotate-180" : ""}`}
              />
            </button>
            <p data-testid="design-export-raster-summary" className="mt-1 pl-[18px] text-neutral-400">
              {rasterNodes.slice(0, 3).map((node) => node.name || node.kind).join(", ")}
              {!rasterHintOpen && rasterNodes.length > 3 ? ` +${rasterNodes.length - 3}` : ""}
            </p>
            {rasterHintOpen ? (
              <ul id="export-raster-list" data-testid="design-export-raster-list" className="mt-1 space-y-0.5 pl-[18px] text-neutral-400">
                {rasterNodes.map((node, index) => (
                  <li key={node.id ?? `${node.kind}-${index}`}>{node.name || node.kind}</li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
        {video && busy && Number.isFinite(exportProgress) && (
          <p
            role="progressbar"
            aria-label={t("editor.export")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(exportProgress * 100)}
            className="text-[11px] text-neutral-300"
          >
            {t("editor.motion.exportProgress", { percent: Math.round(exportProgress * 100) })}
          </p>
        )}
        {video && <p className="text-[11px] text-neutral-400">{t("editor.exportVideoSilent")}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-8 [@media(pointer:coarse)]:min-h-[44px] flex-1 rounded-lg px-3 text-[11px] text-neutral-300 hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("editor.cancel")}
          </button>
          <button
            type="button"
            disabled={busy || (video && !sceneVideoFormatSupported(format)) || (!project && !dimensions && range !== "slices")}
            onClick={() => onExport({ transparent: format !== "jpeg" && transparent })}
            className="min-h-8 [@media(pointer:coarse)]:min-h-[44px] flex-1 rounded-lg bg-white px-3 text-[11px] font-semibold text-black hover:bg-neutral-200 transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {range === "slices"
              ? t("editor.exportSlicesAction", { count: slicesCount })
              : t(project ? "common.save" : "editor.export")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

EditorExportDialog.propTypes = {
  exportName: PropTypes.string,
  format: PropTypes.string.isRequired,
  quality: PropTypes.number.isRequired,
  scale: PropTypes.number.isRequired,
  doc: PropTypes.object,
  documentWidth: PropTypes.number,
  documentHeight: PropTypes.number,
  selectedCount: PropTypes.number,
  slicesCount: PropTypes.number,
  selectionBounds: PropTypes.shape({
    width: PropTypes.number,
    height: PropTypes.number,
  }),
  exportRange: PropTypes.string,
  onExportRange: PropTypes.func,
  busy: PropTypes.bool,
  exportProgress: PropTypes.number,
  onFormat: PropTypes.func.isRequired,
  onQuality: PropTypes.func.isRequired,
  audioTrack: PropTypes.number,
  onAudioTrack: PropTypes.func,
  onScale: PropTypes.func.isRequired,
  onExport: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
