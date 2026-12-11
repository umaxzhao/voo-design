import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  SectionAddButton,
  StaticSection,
  sectionActionClass,
} from "./property_section.jsx";
import { useI18n } from "../../use_i18n.js";
import {
  listConfiguredAdjustments,
  listConfiguredEffects,
  starterAdjustment,
  starterEffect,
  adjustmentLabelKey,
  effectLabelKey,
  FILTER_KINDS,
} from "../../editor/adjustment_catalog.js";
import { IconEye, IconEyeOff, IconMinus } from "../../icons.jsx";
import AddKindPicker from "./add_kind_picker.jsx";
import AdjustmentPopover from "./adjustment_popover.jsx";
import LiveFilterStack from "./live_filter_stack.jsx";
import KindIcon from "./kind_icons.jsx";
import {
  createLiveFilterEntry,
  normalizeLiveFilterStack,
} from "../../editor/live_filter_stack.js";
import EditorTooltip from "../editor_tooltip.jsx";

/** One uniform row for every adjustment, effect, blur, or noise entry. */
function EffectStackRow({
  iconKind,
  label,
  enabled,
  active,
  onOpen,
  onToggle,
  onRemove,
  removeLabel,
  t,
}) {
  return (
    <div
      data-testid={`effect-stack-row-${iconKind}`}
      className={`flex h-7 items-center justify-between rounded-xl px-2.5 transition-all ${
        active
          ? "bg-neutral-800"
          : "bg-neutral-900/80 hover:bg-neutral-800/80"
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={label}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[#a7ffd4]"
      >
        <span
          className={`shrink-0 ${enabled ? "text-neutral-300" : "text-neutral-500"}`}
        >
          <KindIcon kind={iconKind} />
        </span>
        <span
          className={`truncate text-[11px] font-mono uppercase ${
            enabled ? "text-neutral-200" : "text-neutral-500"
          }`}
        >
          {label}
        </span>
      </button>

      <div
        className="flex shrink-0 items-center gap-1"
        onClick={(e) => e.stopPropagation()}
      >
        <EditorTooltip title={t(enabled ? "editor.hide" : "editor.show")}>
          <button
            type="button"
            onClick={onToggle}
            title={t(enabled ? "editor.hide" : "editor.show")}
            aria-label={t(enabled ? "editor.hide" : "editor.show")}
            className="p-1 text-neutral-400 transition-colors hover:text-white"
          >
            {enabled ? (
              <IconEye size={12} />
            ) : (
              <IconEyeOff size={12} className="text-neutral-400" />
            )}
          </button>
        </EditorTooltip>
        <EditorTooltip title={removeLabel}>
          <button
            type="button"
            onClick={onRemove}
            title={removeLabel}
            aria-label={removeLabel}
            className={sectionActionClass}
          >
            <IconMinus size={12} />
          </button>
        </EditorTooltip>
      </div>
    </div>
  );
}

const OPEN_EFFECT_POPOVER_EVENT = "voo:open-effect-popover";
let pendingEffectPopover = null;

/** Requests LayerEffectsSection to open the floating sub-panel for a newly added effect. */
export function requestOpenEffectPopover(detail) {
  if (!detail?.kind) return;
  pendingEffectPopover = {
    kind: detail.kind,
    isEffect: Boolean(detail.isEffect),
    isLayerEffect: Boolean(detail.isLayerEffect),
  };
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_EFFECT_POPOVER_EVENT, { detail: pendingEffectPopover }));
  }
}

/**
 * The one stack of everything applied to a layer: tone adjustments, pixel
 * filters, layer-style effects, blur, and noise. Every entry shares the same
 * collapsed `[Icon] [Title] [Eye] [−]` row and opens its floating editor
 * popover beside the properties panel when clicked.
 */
export default function LayerEffectsSection({
  object = null,
  edit: _edit,
  editAndCommit,
  commitNow: _commitNow,
  onMutate = () => {},
  onCommit = () => {},
  defaultOpen = true,
  swapSide = false,
  panelRef = null,
  getBitmap = null,
  engine = null,
  /** Controlled picker state: the panel's add menu opens the picker for an empty stack. */
  addPickerOpen = undefined,
  onAddPickerChange = undefined,
}) {
  const { t } = useI18n();
  // Popover state: { kind, isEffect?, isLayerEffect? }
  const [popover, setPopover] = useState(() => {
    const initial = pendingEffectPopover;
    pendingEffectPopover = null;
    return initial;
  });
  const [localPickerOpen, setLocalPickerOpen] = useState(false);

  useEffect(() => {
    const onOpen = (event) => {
      const detail = event?.detail;
      if (!detail?.kind) return;
      pendingEffectPopover = null;
      setPopover({
        kind: detail.kind,
        isEffect: Boolean(detail.isEffect),
        isLayerEffect: Boolean(detail.isLayerEffect),
      });
    };
    window.addEventListener(OPEN_EFFECT_POPOVER_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EFFECT_POPOVER_EVENT, onOpen);
  }, []);
  // Stash last non-zero blur/noise values when toggled hidden via the Eye icon.
  const [hiddenLayerEffects, setHiddenLayerEffects] = useState({});
  const hiddenRef = useRef(hiddenLayerEffects);
  hiddenRef.current = hiddenLayerEffects;

  const controlled = typeof onAddPickerChange === "function";
  const showAddPicker = controlled ? Boolean(addPickerOpen) : localPickerOpen;
  const setShowAddPicker = controlled ? onAddPickerChange : setLocalPickerOpen;

  if (!object || object.kind === "region") return null;

  const configuredAdjustments = listConfiguredAdjustments(object.adjustments);
  const configuredEffects = listConfiguredEffects(object.effects);
  const liveFilters = normalizeLiveFilterStack(object.adjustments?.liveFilters);
  const hasFilterStack = liveFilters.length > 0;
  const isStackFilterHost =
    object.kind === "image" || object.kind === "raster";

  const hasLayerBlur =
    (object.layerBlur ?? 0) > 0 || hiddenLayerEffects.layerBlur !== undefined;
  const hasBackgroundBlur =
    (object.backgroundBlur ?? 0) > 0 ||
    hiddenLayerEffects.backgroundBlur !== undefined;
  const hasNoise =
    Boolean(object.noise) || hiddenLayerEffects.noise !== undefined;

  const activeLayerEffects = [
    ...(hasLayerBlur
      ? [
          {
            kind: "layerBlur",
            label: t("editor.props.layerBlur"),
            enabled: (object.layerBlur ?? 0) > 0,
            removeLabel: t("editor.props.removeEffect"),
          },
        ]
      : []),
    ...(hasBackgroundBlur
      ? [
          {
            kind: "backgroundBlur",
            label: t("editor.props.backgroundBlur"),
            enabled: (object.backgroundBlur ?? 0) > 0,
            removeLabel: t("editor.props.removeEffect"),
          },
        ]
      : []),
    ...(hasNoise
      ? [
          {
            kind: "noise",
            label: t("editor.props.noise"),
            enabled: Boolean(object.noise),
            removeLabel: t("editor.props.removeNoise"),
          },
        ]
      : []),
  ];

  const hasAny =
    configuredAdjustments.length > 0 ||
    configuredEffects.length > 0 ||
    activeLayerEffects.length > 0 ||
    hasFilterStack;

  const popoverSide = swapSide ? "left" : "right";

  const handleAdd = (kind, isEffect) => {
    setShowAddPicker(false);
    const joinsFilterStack =
      !isEffect && isStackFilterHost && FILTER_KINDS.includes(kind);
    if (joinsFilterStack) {
      const starter = Number(starterAdjustment(kind).value ?? 50);
      const params =
        kind === "motionBlur"
          ? { value: starter, angle: 0 }
          : { value: starter };
      editAndCommit({
        adjustments: {
          ...(object.adjustments ?? {}),
          liveFilters: [...liveFilters, createLiveFilterEntry(kind, params)],
        },
      });
      setPopover(null);
      return;
    }
    if (isEffect) {
      const initial = starterEffect(kind);
      editAndCommit({
        effects: {
          ...(object.effects ?? {}),
          [kind]: initial,
        },
      });
      setPopover({ kind, isEffect: true, isLayerEffect: false });
    } else {
      const initial = starterAdjustment(kind);
      editAndCommit({
        adjustments: {
          ...(object.adjustments ?? {}),
          [kind]: initial,
        },
      });
      setPopover({ kind, isEffect: false, isLayerEffect: false });
    }
  };

  const removeKind = (kind, isEffect) => {
    if (isEffect) {
      const next = { ...(object.effects ?? {}) };
      delete next[kind];
      editAndCommit({ effects: next });
    } else {
      const next = { ...(object.adjustments ?? {}) };
      delete next[kind];
      editAndCommit({ adjustments: next });
    }
    if (
      popover?.kind === kind &&
      Boolean(popover?.isEffect) === isEffect &&
      !popover?.isLayerEffect
    ) {
      setPopover(null);
    }
  };

  const toggleEnable = (kind, isEffect, currentEnabled) => {
    if (isEffect) {
      const current = object.effects?.[kind] ?? starterEffect(kind);
      editAndCommit({
        effects: {
          ...(object.effects ?? {}),
          [kind]: { ...current, enabled: !currentEnabled },
        },
      });
    } else {
      const current = object.adjustments?.[kind] ?? starterAdjustment(kind);
      editAndCommit({
        adjustments: {
          ...(object.adjustments ?? {}),
          [kind]: { ...current, enabled: !currentEnabled },
        },
      });
    }
  };

  const toggleLayerEffect = (kind) => {
    if (kind === "layerBlur" || kind === "backgroundBlur") {
      const current = object[kind] ?? 0;
      if (current > 0) {
        setHiddenLayerEffects((prev) => ({ ...prev, [kind]: current }));
        editAndCommit({ [kind]: 0 });
      } else {
        const restored =
          hiddenRef.current[kind] || (kind === "layerBlur" ? 8 : 12);
        setHiddenLayerEffects((prev) => {
          const next = { ...prev };
          delete next[kind];
          return next;
        });
        editAndCommit({ [kind]: restored });
      }
      return;
    }
    if (kind === "noise") {
      if (object.noise) {
        setHiddenLayerEffects((prev) => ({ ...prev, noise: object.noise }));
        editAndCommit({ noise: null });
      } else {
        const restored = hiddenRef.current.noise ?? {
          opacity: 0.18,
          density: 0.35,
          size: 2,
        };
        setHiddenLayerEffects((prev) => {
          const next = { ...prev };
          delete next.noise;
          return next;
        });
        editAndCommit({ noise: restored });
      }
    }
  };

  const removeLayerEffect = (kind) => {
    setHiddenLayerEffects((prev) => {
      if (!(kind in prev)) return prev;
      const next = { ...prev };
      delete next[kind];
      return next;
    });
    if (kind === "layerBlur") editAndCommit({ layerBlur: 0 });
    else if (kind === "backgroundBlur") editAndCommit({ backgroundBlur: 0 });
    else if (kind === "noise") editAndCommit({ noise: null });
    if (popover?.isLayerEffect && popover?.kind === kind) {
      setPopover(null);
    }
  };

  const applyPreset = (preset) => {
    setShowAddPicker(false);
    editAndCommit({
      adjustments: {
        ...(object.adjustments ?? {}),
        ...structuredClone(preset.adjustments),
      },
    });
  };

  /** Adds a layer-level blur/grain entry from the picker's "Blur & noise". */
  const addLayerEffect = (kind) => {
    setShowAddPicker(false);
    setHiddenLayerEffects((prev) => {
      if (!(kind in prev)) return prev;
      const next = { ...prev };
      delete next[kind];
      return next;
    });
    if (kind === "layerBlur") {
      editAndCommit({ layerBlur: Math.max(8, object.layerBlur ?? 0) });
    } else if (kind === "backgroundBlur") {
      editAndCommit({ backgroundBlur: Math.max(12, object.backgroundBlur ?? 0) });
    } else if (kind === "noise") {
      editAndCommit({
        noise: object.noise ?? { opacity: 0.18, density: 0.35, size: 2 },
      });
    }
    setPopover({ kind, isEffect: false, isLayerEffect: true });
  };

  /** Renders a popover onto the panel element once React has attached it. */
  const floating = (node) =>
    node && panelRef?.current ? createPortal(node, panelRef.current) : null;

  const activeLayerEffectEntry = popover?.isLayerEffect
    ? activeLayerEffects.find((entry) => entry.kind === popover.kind)
    : null;

  return (
    <>
      <StaticSection
        title={t("editor.props.effects")}
        storageKey="effects"
        emptyState={!hasAny}
        extra={
          <SectionAddButton
            label={t("editor.props.addEffect")}
            onClick={(event) => {
              event.stopPropagation();
              setShowAddPicker(true);
            }}
          />
        }
      >
        {!hasAny ? null : (
          <>
            <div className="flex flex-col gap-2">
              {configuredAdjustments.map((kind) => {
                const isEnabled = object.adjustments?.[kind]?.enabled !== false;
                const isEditing =
                  popover?.kind === kind &&
                  !popover?.isEffect &&
                  !popover?.isLayerEffect;
                return (
                  <EffectStackRow
                    key={`adj-${kind}`}
                    iconKind={kind}
                    label={t(adjustmentLabelKey(kind))}
                    enabled={isEnabled}
                    active={isEditing}
                    onOpen={() =>
                      setPopover(
                        isEditing
                          ? null
                          : { kind, isEffect: false, isLayerEffect: false },
                      )
                    }
                    onToggle={() => toggleEnable(kind, false, isEnabled)}
                    onRemove={() => removeKind(kind, false)}
                    removeLabel={t("editor.props.removeAdjustment")}
                    t={t}
                  />
                );
              })}

              {configuredEffects.map((kind) => {
                const isEnabled = Boolean(object.effects?.[kind]?.enabled);
                const isEditing =
                  popover?.kind === kind &&
                  Boolean(popover?.isEffect) &&
                  !popover?.isLayerEffect;
                return (
                  <EffectStackRow
                    key={`eff-${kind}`}
                    iconKind={kind}
                    label={t(effectLabelKey(kind))}
                    enabled={isEnabled}
                    active={isEditing}
                    onOpen={() =>
                      setPopover(
                        isEditing
                          ? null
                          : { kind, isEffect: true, isLayerEffect: false },
                      )
                    }
                    onToggle={() => toggleEnable(kind, true, isEnabled)}
                    onRemove={() => removeKind(kind, true)}
                    removeLabel={t("editor.props.removeEffect")}
                    t={t}
                  />
                );
              })}

              {activeLayerEffects.map((entry) => {
                const isEditing =
                  popover?.kind === entry.kind && Boolean(popover?.isLayerEffect);
                return (
                  <EffectStackRow
                    key={`layer-${entry.kind}`}
                    iconKind={entry.kind}
                    label={entry.label}
                    enabled={entry.enabled}
                    active={isEditing}
                    onOpen={() =>
                      setPopover(
                        isEditing
                          ? null
                          : {
                              kind: entry.kind,
                              isEffect: false,
                              isLayerEffect: true,
                            },
                      )
                    }
                    onToggle={() => toggleLayerEffect(entry.kind)}
                    onRemove={() => removeLayerEffect(entry.kind)}
                    removeLabel={entry.removeLabel}
                    t={t}
                  />
                );
              })}
            </div>

            {hasFilterStack ? (
              <div
                className="flex flex-col gap-2 pt-1"
                data-testid="effects-filter-stack"
              >
                <div className="px-0.5 text-[9px] font-mono uppercase tracking-[0.14em] text-neutral-500">
                  {t("editor.effects.filterStackTitle")}
                </div>
                <LiveFilterStack
                  object={object}
                  liveFilters={liveFilters}
                  edit={_edit}
                  editAndCommit={editAndCommit}
                  commitNow={_commitNow}
                  engine={engine}
                  renderFloating={floating}
                  popoverSide={popoverSide}
                  onOpenEntry={() => setPopover(null)}
                />
              </div>
            ) : null}
          </>
        )}
      </StaticSection>

      {floating(
        showAddPicker ? (
          <AddKindPicker
            isImage={object.kind === "image"}
            bitmap={getBitmap?.(object) ?? null}
            imageKey={object.imageId ?? object.src ?? null}
            adjustments={object.adjustments ?? null}
            onPick={handleAdd}
            onApplyPreset={applyPreset}
            onPickLayerEffect={addLayerEffect}
            onClose={() => setShowAddPicker(false)}
            side={popoverSide}
          />
        ) : null,
      )}

      {floating(
        popover ? (
          <AdjustmentPopover
            node={object}
            kind={popover.kind}
            isEffect={Boolean(popover.isEffect)}
            isLayerEffect={Boolean(popover.isLayerEffect)}
            layerEffectEnabled={activeLayerEffectEntry?.enabled ?? true}
            onToggleLayerEffect={
              popover.isLayerEffect
                ? () => toggleLayerEffect(popover.kind)
                : null
            }
            bitmap={getBitmap?.(object) ?? null}
            onMutate={(id, patch) =>
              patch ? onMutate?.(patch) : onMutate?.(id)
            }
            onCommit={onCommit}
            onClose={() => setPopover(null)}
            side={popoverSide}
          />
        ) : null,
      )}
    </>
  );
}

LayerEffectsSection.propTypes = {
  object: PropTypes.object,
  edit: PropTypes.func.isRequired,
  editAndCommit: PropTypes.func.isRequired,
  commitNow: PropTypes.func.isRequired,
  onMutate: PropTypes.func,
  onCommit: PropTypes.func,
  defaultOpen: PropTypes.bool,
  swapSide: PropTypes.bool,
  panelRef: PropTypes.object,
  getBitmap: PropTypes.func,
  engine: PropTypes.object,
  addPickerOpen: PropTypes.bool,
  onAddPickerChange: PropTypes.func,
};
