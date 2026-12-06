/** Export section: preset rows (format · scale · suffix) and one Export action. */

import PropTypes from "prop-types";
import { useMemo, useState } from "react";
import { useI18n } from "../../use_i18n.js";
import { StaticSection, SectionAddButton, fieldClass } from "./property_section.jsx";
import FlatSelect from "../flat_select.jsx";
import { saveMediaExport } from "../../media_export.js";
import { IconDownload } from "../../icons.jsx";
import { exportModel3dNodeGlb } from "../../editor/model3d_export.js";

import {
  FORMATS, SCALES, QUALITIES, MAX_PRESETS,
  createExportPreset, normalizeExportPresets, updateExportPresets,
} from "./export-presets.js";

export { normalizeExportPresets } from "./export-presets.js";

export default function ExportSection({ object, selectedNodes = [], engine, resolveCanvas }) {
  const { t } = useI18n();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  // Export is opt-in. Derive rows from the document so undo, redo and layer
  // changes cannot revive removed presets or leave a stale local copy behind.
  const presets = useMemo(
    () => normalizeExportPresets(object?.exportPresets),
    [object?.exportPresets],
  );

  const isModel3d = object?.kind === "model3d";
  if (!isModel3d && !engine?.exportSelectionPng) return null;

  const persist = (next, coalesced = false) =>
    updateExportPresets(engine, object?.id, next, coalesced);

  const ids = selectedNodes.length
    ? selectedNodes.map((node) => node.id)
    : object?.id
      ? [object.id]
      : [];

  const patch = (id, changes) =>
    persist(
      presets.map((row) => (row.id === id ? { ...row, ...changes } : row)),
      true,
    );

  const exportPreset = async (preset) => {
    if (!ids.length) return;
    const format = FORMATS.find((entry) => entry.value === preset.type);
    const suffix = preset.suffix.trim();
    if (format.id === "svg") {
      const { exportEditorImage } = await import("../editor_hooks/export_editor_image.js");
      await exportEditorImage({
        engine, format: "svg", scale: 1, suffix,
        name: object?.name, title: t("editor.export"),
        range: "selection", selectedIds: ids, resolveCanvas,
        transparent: preset.transparent !== false,
      });
      return;
    }
    const result = engine.exportSelectionPng(ids, {
      scale: preset.scale,
      type: preset.type,
      ...(preset.type !== "image/png"
        ? { quality: Number(preset.quality ?? 0.92) }
        : {}),
      transparent: preset.transparent !== false,
    });
    const dataUrl = typeof result === "string" ? result : result?.dataUrl;
    if (!dataUrl) return;
    const base =
      selectedNodes.length > 1
        ? `${(object?.name || "export").trim() || "export"}-${selectedNodes.length}`
        : (object?.name || "export").trim() || "export";
    await saveMediaExport({
      dataUrl, format: format.id, title: t("editor.export"),
      name: `${base}${suffix ? `-${suffix}` : ""}@${preset.scale}x`,
    });
  };

  const exportAll = async () => {
    setExporting(true);
    setExportError(false);
    try {
      for (const preset of presets) await exportPreset(preset);
    } catch (error) {
      console.error("Layer export failed", error);
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  const chooseFormat = (preset, type) => {
    if (type === "more") {
      window.dispatchEvent(new CustomEvent("voo:editor-export", {
        detail: { format: FORMATS.find((entry) => entry.value === preset.type).id, range: "selection" },
      }));
      return;
    }
    patch(preset.id, { type });
  };

  return (
    <StaticSection
      title={t("editor.props.exportTitle")}
      storageKey="export"
      emptyState={!isModel3d && presets.length === 0}
      extra={
        engine?.exportSelectionPng && presets.length < MAX_PRESETS ? (
          <SectionAddButton
            label={t("editor.props.addExportSettings")}
            onClick={() => persist([...presets, createExportPreset()])}
          />
        ) : null
      }
    >
      <div className="flex flex-col gap-1.5">
        {isModel3d ? (
          <button
            type="button"
            data-testid="model3d-export-glb"
            onClick={() => void exportModel3dNodeGlb(object)}
            className="flex h-7 w-full items-center justify-center gap-1.5 rounded-xl bg-neutral-800 px-2.5 text-[11px] text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <IconDownload size={12} strokeWidth={1.5} className="shrink-0" />
            <span>{t("hy3d.exportGlb")}</span>
          </button>
        ) : null}
        {presets.map((preset) => (
          <div key={preset.id} className="flex flex-col gap-1">
          <div className="flex min-h-7 items-center gap-1.5">
            <FlatSelect
              value={preset.type}
              onChange={(type) => chooseFormat(preset, type)}
              label={t("editor.props.exportFormat")}
              options={[
                ...FORMATS.map((format) => ({ value: format.value, label: t(format.labelKey) })),
                { value: "more", label: t("editor.exportMoreFormats") },
              ]}
              portal
              className="min-w-0 flex-1"
              triggerClassName="!h-7 !w-full !rounded-xl !bg-neutral-800 !px-2 !text-[10px] !font-mono !text-neutral-100 hover:!bg-neutral-800/80"
              widthClass="w-40"
            />
            {preset.type !== "image/svg+xml" && <FlatSelect
              value={String(preset.scale)}
              onChange={(value) => patch(preset.id, { scale: Number(value) })}
              label={t("editor.exportScale")}
              options={SCALES.map((scale) => ({
                value: String(scale),
                label: `${scale}x`,
              }))}
              className="w-[58px] shrink-0"
              triggerClassName="!h-7 !w-full !rounded-xl !bg-neutral-800 !px-2 !text-[10px] !font-mono !text-neutral-100 hover:!bg-neutral-800/80"
              widthClass="w-24"
            />}
            <input
              value={preset.suffix}
              onChange={(event) =>
                patch(preset.id, { suffix: event.target.value })
              }
              placeholder={t("editor.props.exportSuffix")}
              aria-label={t("editor.props.exportSuffix")}
              className={`${fieldClass} !w-[64px] shrink-0 !px-2 !text-[10px]`}
            />
            <button
              type="button"
              aria-label={t("editor.props.removeExportSettings")}
              title={t("editor.props.removeExportSettings")}
              onClick={() =>
                persist(presets.filter((row) => row.id !== preset.id))
              }
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              ×
            </button>
          </div>
          {preset.type !== "image/jpeg" ? (
            <label className="flex min-h-7 items-center gap-2 px-0.5 text-[10px] font-mono text-neutral-400">
              <input
                type="checkbox"
                className="flat-check"
                checked={preset.transparent !== false}
                onChange={(event) =>
                  patch(preset.id, { transparent: event.target.checked })
                }
                aria-label={t("editor.exportTransparent")}
              />
              {t("editor.exportTransparent")}
            </label>
          ) : null}
          {["image/jpeg", "image/webp"].includes(preset.type) ? (
            <div className="flex min-h-7 items-center gap-1.5 pl-0.5">
              <span className="w-[64px] shrink-0 text-[9px] font-mono uppercase tracking-tight text-neutral-400">
                {t("editor.exportQuality")}
              </span>
              <FlatSelect
                value={String(preset.quality ?? "0.92")}
                onChange={(quality) => patch(preset.id, { quality })}
                label={t("editor.exportQuality")}
                options={QUALITIES.map((quality) => ({
                  value: quality.value,
                  label: t(quality.labelKey),
                }))}
                className="min-w-0 flex-1"
                triggerClassName="!h-7 !w-full !rounded-xl !bg-neutral-800 !px-2 !text-[10px] !font-mono !text-neutral-100 hover:!bg-neutral-800/80"
                widthClass="w-full"
              />
            </div>
          ) : null}
          </div>
        ))}
        {presets.length > 0 ? (
          <button
            type="button"
            onClick={() => void exportAll()}
            disabled={exporting}
            className="flex min-h-7 w-full items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] text-[11px] font-mono text-neutral-100 transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <IconDownload size={12} />
            {t("editor.export")}
          </button>
        ) : null}
        {exportError && <p role="alert" className="text-[11px] text-rose-400">{t("editor.applyError")}</p>}
      </div>
    </StaticSection>
  );
}

ExportSection.propTypes = {
  object: PropTypes.object.isRequired,
  selectedNodes: PropTypes.array,
  engine: PropTypes.object,
  resolveCanvas: PropTypes.func,
};
