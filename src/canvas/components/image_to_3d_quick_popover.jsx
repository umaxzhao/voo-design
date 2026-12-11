import { useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { HY3D_MODE } from "../../shared/hy3d_swift_contract.js";
import { IconBox3, IconSettings } from "../icons.jsx";
import { useI18n } from "../use_i18n.js";
import {
  bitmapToPngDataUrl,
  loadHy3dPreferences,
  saveHy3dPreferences,
} from "./hy3d_preferences.js";
import { usePopoverFocus } from "./use_popover_focus.js";
import EditorTooltip from "./editor_tooltip.jsx";

const QUALITY_PRESETS = [
  { id: "fast", labelKey: "hy3d.quick.qualityFast", steps: 20, octree: 192 },
  { id: "standard", labelKey: "hy3d.quick.qualityStandard", steps: 30, octree: 256 },
  { id: "high", labelKey: "hy3d.quick.qualityHigh", steps: 50, octree: 384 },
];

function qualityIdFromPrefs(prefs) {
  if ((prefs?.steps ?? 30) <= 22) return "fast";
  if ((prefs?.steps ?? 30) >= 45) return "high";
  return "standard";
}

export default function ImageTo3dQuickPopover({
  node = null,
  engine = null,
  getBitmap = null,
  busy = false,
  onGenerate,
  onOpenSettings = null,
  onClose,
}) {
  const { t } = useI18n();
  const [prefs, setPrefs] = useState(() => loadHy3dPreferences());
  const panelRef = useRef(null);
  usePopoverFocus({ open: true, surfaceRef: panelRef, onClose });

  const previewUrl = useMemo(() => {
    if (!node) return null;
    return (
      bitmapToPngDataUrl(getBitmap?.(node)) ||
      (node.id ? engine?.exportNodePng?.(node.id) : null) ||
      node.dataUrl ||
      node.src ||
      null
    );
  }, [node, engine, getBitmap]);

  const activeQuality = qualityIdFromPrefs(prefs);

  const updatePrefs = (patch) => {
    const next = saveHy3dPreferences({ ...prefs, ...patch });
    setPrefs(next);
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t("hy3d.quick.title")}
      data-testid="image-to-3d-quick-popover"
      className="absolute bottom-full right-8 z-50 mb-2 w-64 rounded-2xl bg-[#181818] p-3 text-neutral-100 shadow-pop"
    >
      {/* Selected object preview (automatic, no upload needed) */}
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-neutral-800">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt=""
              className="h-full w-full object-contain"
            />
          ) : (
            <IconBox3 size={15} strokeWidth={1.5} className="text-accent-purple" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-medium text-neutral-100">
            {node?.name || t("hy3d.quick.currentObject")}
          </div>
          <div className="text-[10px] text-neutral-400">
            {t("hy3d.quick.title")}
          </div>
        </div>
        {onOpenSettings ? (
          <EditorTooltip title={t("hy3d.quick.modelSettings")} className="shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onOpenSettings();
              }}
              title={t("hy3d.quick.modelSettings")}
              aria-label={t("hy3d.quick.modelSettings")}
              data-testid="image-to-3d-open-settings"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-100"
            >
              <IconSettings size={13} strokeWidth={1.5} />
            </button>
          </EditorTooltip>
        ) : null}
      </div>

      {/* Output mode: Clay vs Textured */}
      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-neutral-400">{t("hy3d.quick.mode")}</span>
          <div className="flex h-7 w-36 items-center gap-0.5 rounded-xl bg-neutral-800 p-0.5">
            {[
              { id: HY3D_MODE.SHAPE, label: t("hy3d.quick.modeShape") },
              { id: HY3D_MODE.GENERATE, label: t("hy3d.quick.modeTexture") },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={prefs.mode === item.id}
                data-testid={`image-to-3d-mode-${item.id}`}
                onClick={() => updatePrefs({ mode: item.id })}
                className={`flex h-full flex-1 items-center justify-center rounded-lg px-2 text-[11px] font-medium transition-colors ${
                  prefs.mode === item.id
                    ? "bg-white/15 text-neutral-100"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Quality preset: Fast / Standard / High */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-neutral-400">{t("hy3d.quick.quality")}</span>
          <div className="flex h-7 w-36 items-center gap-0.5 rounded-xl bg-neutral-800 p-0.5">
            {QUALITY_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={activeQuality === preset.id}
                data-testid={`image-to-3d-quality-${preset.id}`}
                onClick={() =>
                  updatePrefs({ steps: preset.steps, octree: preset.octree })
                }
                className={`flex h-full flex-1 items-center justify-center rounded-lg px-1.5 text-[11px] font-medium transition-colors ${
                  activeQuality === preset.id
                    ? "bg-white/15 text-neutral-100"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                {t(preset.labelKey)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Primary Generate CTA */}
      <button
        type="button"
        disabled={busy}
        data-testid="image-to-3d-quick-submit"
        onClick={() => {
          onClose?.();
          void onGenerate?.();
        }}
        className="mt-3 flex h-8 w-full items-center justify-center rounded-xl bg-white text-[12px] font-medium text-black transition-colors hover:bg-neutral-200 disabled:opacity-50"
      >
        {busy ? t("hy3d.quick.generating") : t("hy3d.quick.generate")}
      </button>
    </div>
  );
}

ImageTo3dQuickPopover.propTypes = {
  node: PropTypes.object,
  engine: PropTypes.object,
  getBitmap: PropTypes.func,
  busy: PropTypes.bool,
  onGenerate: PropTypes.func.isRequired,
  onOpenSettings: PropTypes.func,
  onClose: PropTypes.func,
};
