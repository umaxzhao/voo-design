/** The Live Filter entry stack: toggle / reorder / remove rows and their parameter sliders. */

import { useEffect, useState } from "react";
import { IconChevronDown, IconChevronUp } from "../../icons.jsx";
import PropTypes from "prop-types";
import { useI18n } from "../../use_i18n.js";
import ToolSliderField from "./tool_slider_field.jsx";
import FlatSelect from "../flat_select.jsx";
import {
  adjustmentLabelKey,
  SIMPLE_ADJUSTMENTS,
} from "../../editor/adjustment_kinds.js";
import {
  FILTER_KINDS,
  TONE_ADJUSTMENT_KINDS,
} from "../../editor/adjustment_catalog.js";
import {
  STACK_BLEND_MODES,
  normalizeFilterMask,
} from "../../editor/live_filter_stack.js";
import EditorTooltip from "../editor_tooltip.jsx";

export const DEFAULT_VALUE = 50;
const PARAM_VALUE_LABELS = {
  motionBlur: "editor.liveFilters.value",
};

const KIND_GROUP_ACCENT = {
  adjustment: "#7fd4a8",
  filter: "#38bdf8",
  effect: "#b3a0ff",
};

function accentForFilterKind(kind) {
  if (FILTER_KINDS.includes(kind)) return KIND_GROUP_ACCENT.filter;
  if (TONE_ADJUSTMENT_KINDS.includes(kind)) return KIND_GROUP_ACCENT.adjustment;
  return KIND_GROUP_ACCENT.effect;
}

/** Row and popover actions share one 24px target with a keyboard focus ring. */
const stackActionClass =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-neutral-400";

/** The enable switch: a 24px target wrapped around the small status dot. */
function FilterSwitch({ kind, enabled, label, onToggle, testId = undefined }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      onClick={onToggle}
      aria-label={label}
      data-testid={testId}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full transition-colors ${enabled ? "" : "bg-neutral-600"}`}
        style={enabled ? { backgroundColor: accentForFilterKind(kind) } : undefined}
      />
    </button>
  );
}

FilterSwitch.propTypes = {
  kind: PropTypes.string.isRequired,
  enabled: PropTypes.bool.isRequired,
  label: PropTypes.string.isRequired,
  onToggle: PropTypes.func.isRequired,
  testId: PropTypes.string,
};

export default function LiveFilterStack({
  object,
  liveFilters = object?.adjustments?.liveFilters ?? [],
  edit,
  editAndCommit,
  commitNow = null,
  engine = null,
  renderFloating = null,
  popoverSide = "right",
  onOpenEntry = null,
}) {
  const { t } = useI18n();
  const [activeEntryId, setActiveEntryId] = useState(null);

  const activeEntry = liveFilters.find((entry) => entry.id === activeEntryId) ?? null;

  useEffect(() => {
    if (!activeEntry) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setActiveEntryId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeEntry]);
  const blendLabelKey = (mode) =>
    mode === "normal"
      ? "editor.blend.sourceOver"
      : `editor.blend.${mode.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`;
  const setEntryBlend = (entryId, blendMode) => {
    setStack(
      liveFilters.map((entry) =>
        entry.id === entryId ? { ...entry, blendMode } : entry,
      ),
    );
  };

  const selection = engine?.getPixelSelection?.();
  const selectionContours = selection?.contours ?? [];
  const maskFromSelection = () => {
    if (!selectionContours.length || !object?.width || !object?.height) {
      return null;
    }
    const ox = object.x ?? 0;
    const oy = object.y ?? 0;
    const contours = selectionContours.map((ring) =>
      ring.map(([x, y]) => [
        Number(((x - ox) / object.width).toFixed(4)),
        Number(((y - oy) / object.height).toFixed(4)),
      ]),
    );
    return normalizeFilterMask({ contours });
  };
  const setEntryMask = (entry, mask) => {
    editAndCommit({
      adjustments: {
        ...(object.adjustments ?? {}),
        liveFilters: liveFilters.map((item) =>
          item.id === entry.id ? { ...item, mask } : item,
        ),
      },
    });
  };

  const setStack = (stack) => {
    editAndCommit({
      adjustments: {
        ...(object.adjustments ?? {}),
        liveFilters: stack,
      },
    });
  };

  const patchEntry = (entryId, patch) => {
    edit({
      adjustments: {
        ...(object.adjustments ?? {}),
        liveFilters: liveFilters.map((entry) =>
          entry.id === entryId ? { ...entry, ...patch } : entry,
        ),
      },
    });
  };

  const handleCommit = () => {
    if (typeof commitNow === "function") {
      commitNow();
    } else {
      editAndCommit({
        adjustments: {
          ...(object.adjustments ?? {}),
          liveFilters,
        },
      });
    }
  };

  const toggleEntry = (entryId) => {
    setStack(
      liveFilters.map((entry) =>
        entry.id === entryId ? { ...entry, enabled: !entry.enabled } : entry,
      ),
    );
  };

  const moveEntry = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= liveFilters.length) return;
    const next = [...liveFilters];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    setStack(next);
  };

  const removeEntry = (entryId) => {
    setStack(liveFilters.filter((entry) => entry.id !== entryId));
  };

  const renderPopover = () => {
    if (!activeEntry) return null;
    const entry = activeEntry;
    const hasRadius = entry.params?.radius !== undefined;
    const meta = SIMPLE_ADJUSTMENTS.find((item) => item.kind === entry.kind);
    const mainParamKey = hasRadius ? "radius" : "value";
    const mainParamLabel = hasRadius
      ? "editor.liveFilters.radius"
      : (PARAM_VALUE_LABELS[entry.kind] ?? "editor.liveFilters.value");
    const mainParamValue = Math.round(
      Number(entry.params?.[mainParamKey] ?? entry.params?.value ?? entry.params?.radius ?? DEFAULT_VALUE),
    );

    const content = (
      <>
        <button
          type="button"
          className="fixed inset-0 z-40 cursor-default bg-transparent"
          aria-label={t("editor.popover.close")}
          onClick={() => setActiveEntryId(null)}
        />
        <div
          data-testid={`live-filter-popover-${entry.kind}`}
          className={`absolute top-1/2 -translate-y-1/2 z-50 w-80 max-w-[calc(100vw-32px)] rounded-3xl bg-neutral-900 p-4 shadow-panel font-mono text-neutral-200 ${
            popoverSide === "right" ? "right-full mr-3" : "left-full ml-3"
          } max-md:fixed max-md:left-1/2 max-md:top-1/2 max-md:-translate-x-1/2 max-md:m-0`}
        >
          <div className="mb-3 flex items-center justify-between pb-2.5 px-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <FilterSwitch
                kind={entry.kind}
                enabled={entry.enabled}
                onToggle={() => toggleEntry(entry.id)}
                label={`${entry.kind}: ${entry.enabled ? t("editor.liveFilters.enabled") : t("editor.liveFilters.disabled")}`}
              />
              <span className="truncate text-[12px] font-medium font-mono text-neutral-100 uppercase tracking-wider">
                {t(adjustmentLabelKey(entry.kind))}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveEntryId(null)}
              className="flex h-6 w-6 items-center justify-center rounded-full text-neutral-400 hover:bg-white/10 hover:text-white transition-colors text-[11px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
              aria-label={t("editor.popover.close")}
            >
              ✕
            </button>
          </div>
          <div className="no-scrollbar max-h-[65vh] overflow-y-auto flex flex-col gap-2.5">
            {entry.params?.radius !== undefined && entry.params?.value !== undefined ? (
              <>
                <ToolSliderField
                  label={t("editor.liveFilters.value")}
                  labelClassName="w-[48px]"
                  fieldClassName="w-[72px]"
                  min={0}
                  max={100}
                  value={Math.round(Number(entry.params.value))}
                  onValueChange={(val) =>
                    patchEntry(entry.id, { params: { ...(entry.params ?? {}), value: val } })
                  }
                  onCommit={handleCommit}
                  ariaLabel={t("editor.liveFilters.value")}
                  scrubHint={t("editor.props.dragToAdjust")}
                />
                <ToolSliderField
                  label={t("editor.liveFilters.radius")}
                  labelClassName="w-[48px]"
                  fieldClassName="w-[72px]"
                  min={0}
                  max={100}
                  value={Math.round(Number(entry.params.radius))}
                  onValueChange={(val) =>
                    patchEntry(entry.id, { params: { ...(entry.params ?? {}), radius: val } })
                  }
                  onCommit={handleCommit}
                  ariaLabel={t("editor.liveFilters.radius")}
                  scrubHint={t("editor.props.dragToAdjust")}
                />
              </>
            ) : (
              <ToolSliderField
                label={t(mainParamLabel)}
                labelClassName="w-[48px]"
                fieldClassName="w-[72px]"
                min={hasRadius ? 0 : (meta?.min ?? 0)}
                max={hasRadius ? 100 : (meta?.max ?? 100)}
                value={mainParamValue}
                onValueChange={(val) =>
                  patchEntry(entry.id, { params: { ...(entry.params ?? {}), [mainParamKey]: val } })
                }
                onCommit={handleCommit}
                ariaLabel={t(mainParamLabel)}
                scrubHint={t("editor.props.dragToAdjust")}
              />
            )}

            {entry.kind === "motionBlur" ? (
              <ToolSliderField
                label={t("editor.liveFilters.angle")}
                labelClassName="w-[48px]"
                fieldClassName="w-[72px]"
                min={0}
                max={359}
                value={Math.round(Number(entry.params?.angle ?? 0))}
                onValueChange={(val) =>
                  patchEntry(entry.id, { params: { ...(entry.params ?? {}), angle: val } })
                }
                onCommit={handleCommit}
                ariaLabel={t("editor.liveFilters.angle")}
                scrubHint={t("editor.props.dragToAdjust")}
              />
            ) : null}

            <ToolSliderField
              label={t("editor.liveFilters.opacity")}
              labelClassName="w-[48px]"
              fieldClassName="w-[72px]"
              suffix="%"
              min={0}
              max={100}
              value={Math.round((Number(entry.opacity ?? 1)) * 100)}
              onValueChange={(val) => patchEntry(entry.id, { opacity: val / 100 })}
              onCommit={handleCommit}
              ariaLabel={t("editor.liveFilters.opacity")}
              scrubHint={t("editor.props.dragToAdjust")}
            />

            <div data-testid={`live-filter-blend-${entry.kind}`} className="pt-0.5">
              <FlatSelect
                value={entry.blendMode ?? "normal"}
                onChange={(next) => setEntryBlend(entry.id, next)}
                label={t("editor.props.blendMode")}
                triggerClassName="!h-7 !w-full !rounded-xl !bg-neutral-800 !px-2.5 !text-[11px] !font-mono !uppercase !text-neutral-200 hover:!bg-neutral-700"
                options={STACK_BLEND_MODES.map((mode) => ({
                  value: mode,
                  label: t(blendLabelKey(mode)),
                }))}
              />
            </div>
          </div>
        </div>
      </>
    );

    return renderFloating ? renderFloating(content) : content;
  };

  return (
    <>
      <div className="flex flex-col gap-1.5">
        {liveFilters.map((entry, index) => {
          const isEditing = activeEntryId === entry.id;
          return (
            <div
              key={entry.id}
              className={`flex h-7 min-w-0 items-center justify-between gap-1.5 rounded-xl px-2.5 transition-all ${
                isEditing
                  ? "bg-neutral-800"
                  : "bg-neutral-900/80 hover:bg-neutral-800/80"
              }`}
              data-testid={`live-filter-entry-${entry.kind}`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <FilterSwitch
                  kind={entry.kind}
                  enabled={entry.enabled}
                  onToggle={() => toggleEntry(entry.id)}
                  label={`${entry.kind}: ${entry.enabled ? t("editor.liveFilters.enabled") : t("editor.liveFilters.disabled")}`}
                  testId={`live-filter-toggle-${entry.kind}`}
                />
                <button
                  type="button"
                  onClick={() => {
                    const nextId = isEditing ? null : entry.id;
                    setActiveEntryId(nextId);
                    if (nextId) onOpenEntry?.(entry.id);
                  }}
                  aria-expanded={isEditing}
                  data-testid={`live-filter-open-${entry.kind}`}
                  className={`flex h-6 min-w-0 flex-1 items-center text-left text-[11px] font-mono uppercase transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
                    entry.enabled ? "text-neutral-200 hover:text-white" : "text-neutral-500"
                  }`}
                >
                  <span className="truncate">{t(adjustmentLabelKey(entry.kind))}</span>
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => moveEntry(index, -1)}
                  disabled={index === 0}
                  aria-label={t("editor.liveFilters.moveUp")}
                  data-testid={`live-filter-move-up-${entry.kind}`}
                  className={stackActionClass}
                >
                  <IconChevronUp size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => moveEntry(index, 1)}
                  disabled={index === liveFilters.length - 1}
                  aria-label={t("editor.liveFilters.moveDown")}
                  data-testid={`live-filter-move-down-${entry.kind}`}
                  className={stackActionClass}
                >
                  <IconChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <EditorTooltip title={
                    entry.mask
                      ? t("editor.liveFilters.maskRemove")
                      : t("editor.liveFilters.maskFromSelection")
                  }>
<button
                    type="button"
                    onClick={() =>
                      setEntryMask(
                        entry,
                        entry.mask ? null : maskFromSelection(),
                      )
                    }
                    disabled={!entry.mask && selectionContours.length === 0}
                    aria-pressed={Boolean(entry.mask)}
                    aria-label={
                      entry.mask
                        ? t("editor.liveFilters.maskRemove")
                        : t("editor.liveFilters.maskFromSelection")
                    }
                    title={
                      entry.mask
                        ? t("editor.liveFilters.maskRemove")
                        : t("editor.liveFilters.maskFromSelection")
                    }
                    data-testid={`live-filter-mask-${entry.kind}`}
                    className={`${stackActionClass} font-mono ${
                      entry.mask
                        ? "text-[#a7ffd4] hover:text-white"
                        : ""
                    }`}
                  >
                    M
                  </button>
                </EditorTooltip>
                <button
                  type="button"
                  onClick={() => {
                    if (activeEntryId === entry.id) setActiveEntryId(null);
                    removeEntry(entry.id);
                  }}
                  aria-label={t("editor.liveFilters.remove")}
                  data-testid={`live-filter-remove-${entry.kind}`}
                  className={`${stackActionClass} text-[11px]`}
                >
                  ×
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {renderPopover()}
    </>
  );
}

LiveFilterStack.propTypes = {
  object: PropTypes.object.isRequired,
  liveFilters: PropTypes.arrayOf(PropTypes.object),
  edit: PropTypes.func.isRequired,
  editAndCommit: PropTypes.func.isRequired,
  commitNow: PropTypes.func,
  engine: PropTypes.object,
  renderFloating: PropTypes.func,
  popoverSide: PropTypes.oneOf(["left", "right"]),
  onOpenEntry: PropTypes.func,
};
