import PropTypes from "prop-types";
import { useEffect } from "react";
import {
  normalizeAdjustments,
  normalizeEffects,
} from "../../editor/scene_model.js";
import {
  adjustmentLabelKey,
  effectLabelKey,
  starterAdjustment,
  starterEffect,
} from "../../editor/adjustment_catalog.js";
import { useI18n } from "../../use_i18n.js";
import { usePropertyCommit } from "./use_property_commit.js";
import AdjustmentControls from "./adjustment_controls.jsx";
import EffectControls from "./effect_controls.jsx";
import ScrubField from "../scrub_field.jsx";
import { IconEye, IconEyeOff } from "../../icons.jsx";
import EditorTooltip from "../editor_tooltip.jsx";

export function LayerEffectControls({ kind, node, edit, commitNow, t }) {
  if (kind === "layerBlur" || kind === "backgroundBlur") {
    const label = t(kind === "layerBlur" ? "editor.props.layerBlur" : "editor.props.backgroundBlur");
    const value = node?.[kind] ?? 0;
    return (
      <div className="flex flex-col gap-1.5 py-0.5">
        <span className="px-0.5 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
          {label}
        </span>
        <ScrubField
          suffix="px"
          min={0}
          max={100}
          value={value}
          onValueChange={(next) => edit?.({ [kind]: next })}
          onCommit={commitNow}
          ariaLabel={label}
          scrubHint={t("editor.props.dragToAdjust")}
          showRange
        />
      </div>
    );
  }
  if (kind === "noise") {
    const noise = node?.noise ?? { opacity: 0.15, density: 0.5, size: 2 };
    const fields = [
      ["opacity", t("editor.props.noiseOpacity"), 0, 100, "%", (v) => v / 100, Math.round((noise.opacity ?? 0) * 100)],
      ["density", t("editor.props.noiseDensity"), 0, 100, "%", (v) => v / 100, Math.round((noise.density ?? 0) * 100)],
      ["size", t("editor.props.noiseSize"), 1, 12, "px", (v) => v, Math.round(noise.size ?? 2)],
    ];
    return (
      <div className="flex flex-col gap-2.5 py-0.5">
        {fields.map(([key, label, min, max, suffix, toStored, val]) => (
          <div key={key} className="flex flex-col gap-1">
            <span className="px-0.5 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
              {label}
            </span>
            <ScrubField
              suffix={suffix}
              min={min}
              max={max}
              value={val}
              onValueChange={(next) => edit?.({ noise: { ...noise, [key]: toStored(next) } })}
              onCommit={commitNow}
              ariaLabel={label}
              scrubHint={t("editor.props.dragToAdjust")}
              showRange
            />
          </div>
        ))}
      </div>
    );
  }
  return null;
}

const LAYER_EFFECT_LABEL_KEYS = {
  layerBlur: "editor.props.layerBlur",
  backgroundBlur: "editor.props.backgroundBlur",
  noise: "editor.props.noise",
};

/**
 * The Figma-style floating editor for one adjustment or effect kind, opened
 * from the layers or effects panel. Edits go through the shared write path
 * (live mutate, one history snapshot per burst).
 */
export default function AdjustmentPopover({
  node,
  kind,
  isEffect = false,
  isLayerEffect = false,
  layerEffectEnabled = true,
  onToggleLayerEffect = null,
  bitmap = null,
  onMutate,
  onCommit,
  onClose,
  side = "left",
}) {
  const { t } = useI18n();
  const { edit, editAndCommit, commitNow } = usePropertyCommit({
    onMutate: (patch) => onMutate?.(node.id, patch),
    onCommit,
  });

  const title = isLayerEffect
    ? t(LAYER_EFFECT_LABEL_KEYS[kind] ?? kind)
    : t(isEffect ? effectLabelKey(kind) : adjustmentLabelKey(kind));
  const adjusted = isEffect || isLayerEffect ? null : normalizeAdjustments(node.adjustments);
  const effects = isEffect ? (normalizeEffects(node.effects) ?? {}) : null;

  // Determine enabled state for current kind
  const isEnabled = isLayerEffect
    ? Boolean(layerEffectEnabled)
    : isEffect
      ? Boolean(effects?.[kind]?.enabled)
      : adjusted?.[kind]?.enabled !== false;

  const toggleEnabled = () => {
    if (isLayerEffect) {
      onToggleLayerEffect?.();
      return;
    }
    if (isEffect) {
      const current = effects?.[kind] ?? starterEffect(kind);
      editAndCommit({
        effects: {
          ...(node.effects ?? {}),
          [kind]: { ...current, enabled: !isEnabled },
        },
      });
    } else {
      const current = adjusted?.[kind] ?? starterAdjustment(kind);
      editAndCommit({
        adjustments: {
          ...(node.adjustments ?? {}),
          [kind]: { ...current, enabled: !isEnabled },
        },
      });
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-40 cursor-default bg-transparent"
        aria-label={t("editor.popover.close")}
        onClick={onClose}
      />
      <div
        className={`absolute top-1/2 -translate-y-1/2 z-50 w-80 max-w-[calc(100vw-32px)] rounded-3xl bg-neutral-900 p-4 shadow-panel font-mono text-neutral-200 ${
          side === "right" ? "right-full mr-3" : "left-full ml-3"
        } max-md:fixed max-md:left-1/2 max-md:top-1/2 max-md:-translate-x-1/2 max-md:m-0`}
      >
        <div className="mb-3 flex items-center justify-between pb-2.5 px-0.5">
          <span className="text-[12px] font-medium font-mono text-neutral-100 uppercase tracking-wider">
            {title}
          </span>
          <div className="flex items-center gap-1.5">
            <EditorTooltip title={t(isEnabled ? "editor.hide" : "editor.show")}>
              <button
                type="button"
                onClick={toggleEnabled}
                className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                  isEnabled
                    ? "text-neutral-300 hover:bg-white/10 hover:text-white"
                    : "text-neutral-400 hover:bg-white/10 hover:text-neutral-300"
                }`}
                title={t(isEnabled ? "editor.hide" : "editor.show")}
                aria-label={t(isEnabled ? "editor.hide" : "editor.show")}
              >
                {isEnabled ? <IconEye size={14} /> : <IconEyeOff size={14} />}
              </button>
            </EditorTooltip>
            <button
              type="button"
              onClick={onClose}
              className="flex h-6 w-6 items-center justify-center rounded-full text-neutral-400 hover:bg-white/10 hover:text-white transition-colors text-[11px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
              aria-label={t("editor.popover.close")}
            >
              ✕
            </button>
          </div>
        </div>
        <div className="no-scrollbar max-h-[65vh] overflow-y-auto">
          {isLayerEffect ? (
            <LayerEffectControls
              kind={kind}
              node={node}
              edit={edit}
              commitNow={commitNow}
              t={t}
            />
          ) : isEffect ? (
            <EffectControls
              kind={kind}
              effects={effects}
              rawEffects={node.effects}
              edit={edit}
              editAndCommit={editAndCommit}
              commitNow={commitNow}
              t={t}
            />
          ) : (
            <AdjustmentControls
              kind={kind}
              adjustments={adjusted}
              edit={edit}
              editAndCommit={editAndCommit}
              commitNow={commitNow}
              bitmap={bitmap}
              t={t}
            />
          )}
        </div>
      </div>
    </>
  );
}

AdjustmentPopover.propTypes = {
  node: PropTypes.object.isRequired,
  kind: PropTypes.string.isRequired,
  isEffect: PropTypes.bool,
  isLayerEffect: PropTypes.bool,
  layerEffectEnabled: PropTypes.bool,
  onToggleLayerEffect: PropTypes.func,
  /** The adjusted layer's bitmap: the levels/curves histogram source. */
  bitmap: PropTypes.object,
  onMutate: PropTypes.func.isRequired,
  onCommit: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  side: PropTypes.oneOf(["left", "right"]),
};
