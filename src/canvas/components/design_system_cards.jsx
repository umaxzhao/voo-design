import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { ChevronDown, Sparkles } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { designSystemName } from "../editor/design_system_registry.js";
import SettingsTabStrip from "./settings_tab_strip.jsx";

/** Cards visible before "Show more": two full rows at lg (5 columns). */
export const COLLAPSED_COUNT = 10;
const MAX_COVER_COLORS = 6;

/** Compact tab tile: system name + palette swatches only (preview lives in DesignSystemBoard). */
const CARD_LAYOUT = "flex flex-col gap-1.5 px-2.5 py-2";
const CARD_COLUMNS = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5";
export const DESIGN_SYSTEM_TAB_PREFIX = "design-system";
const BADGE_CLASS = "shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-neutral-400";
const EXPAND_BTN_CLASS =
  "flex size-6 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-neutral-300 outline-none transition-colors hover:bg-white/[0.12] hover:text-neutral-100 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";

/** The system's own palette: first distinct colour tokens, in token order. */
export function coverColors(system) {
  const values = Object.values(system.designTokens?.colors ?? {});
  const distinct = values.filter(
    (value, index) => typeof value === "string" && value.trim() && values.indexOf(value) === index,
  );
  return distinct.slice(0, MAX_COVER_COLORS);
}

/** Compact downward chevron button to expand/collapse the full system list. */
export function DesignSystemExpandButton({ expanded, hiddenCount, onToggle }) {
  const { t } = useI18n();
  const label = expanded
    ? t("designSystems.showLess")
    : t("designSystems.showMore", { count: hiddenCount });
  return (
    <button
      type="button"
      data-testid="design-system-more"
      aria-expanded={expanded}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={EXPAND_BTN_CLASS}
    >
      <ChevronDown
        size={14}
        strokeWidth={1.6}
        aria-hidden="true"
        className={`transition-transform ${expanded ? "rotate-180" : ""}`}
      />
    </button>
  );
}

DesignSystemExpandButton.propTypes = {
  expanded: PropTypes.bool.isRequired,
  hiddenCount: PropTypes.number.isRequired,
  onToggle: PropTypes.func.isRequired,
};

/** Name, palette swatches and optional badges shown inside one compact tab tile. */
function DesignSystemTile({ system, applied }) {
  const { t } = useI18n();
  const colors = coverColors(system);
  const showCustom = !system.builtIn;
  return (
    <>
      <div className="flex items-center justify-between gap-1.5">
        <span className="min-w-0 truncate text-xs font-medium text-neutral-100">
          {designSystemName(system, t)}
        </span>
        {(applied || showCustom) && (
          <span className="flex shrink-0 items-center gap-1">
            {applied && <span className={BADGE_CLASS}>{t("designSystems.inUse")}</span>}
            {showCustom && <span className={BADGE_CLASS}>{t("designSystems.custom")}</span>}
          </span>
        )}
      </div>
      {system.isAuto ? (
        <span className="flex items-center gap-1 truncate text-[10px] text-neutral-400">
          <Sparkles size={11} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-[#a7ffd4]" />
          <span className="truncate">{t("designSystems.auto.short")}</span>
        </span>
      ) : colors.length > 0 ? (
        <span
          aria-hidden="true"
          className="flex items-center gap-1"
          data-testid="design-system-swatches"
        >
          {colors.map((color) => (
            <span
              key={color}
              data-testid="design-system-cover-swatch"
              className="size-3 shrink-0 rounded-full border border-white/15"
              style={{ backgroundColor: color }}
            />
          ))}
        </span>
      ) : null}
    </>
  );
}

DesignSystemTile.propTypes = {
  system: PropTypes.shape({ id: PropTypes.string.isRequired, builtIn: PropTypes.bool }).isRequired,
  applied: PropTypes.bool.isRequired,
};

export default function DesignSystemCards({
  systems,
  selectedId,
  appliedId,
  onSelect,
  expanded: controlledExpanded,
  onToggleExpanded,
}) {
  const { t } = useI18n();
  const selectedIndex = systems.findIndex((system) => system.id === selectedId);
  const isControlled = typeof controlledExpanded === "boolean";
  const [internalExpanded, setInternalExpanded] = useState(selectedIndex >= COLLAPSED_COUNT);

  useEffect(() => {
    if (!isControlled && selectedIndex >= COLLAPSED_COUNT) setInternalExpanded(true);
  }, [isControlled, selectedIndex]);

  const expanded = isControlled ? controlledExpanded : internalExpanded;
  const toggleExpanded = isControlled
    ? onToggleExpanded
    : () => setInternalExpanded((open) => !open);

  const visible = expanded ? systems : systems.slice(0, COLLAPSED_COUNT);
  const tabs = visible.map((system) => ({
    id: system.id,
    label: designSystemName(system, t),
    testId: `design-system-item-${system.id}`,
    content: <DesignSystemTile system={system} applied={system.id === appliedId} />,
  }));

  return (
    <div data-testid="design-system-list" className="flex flex-col gap-2">
      {!isControlled && systems.length > COLLAPSED_COUNT && (
        <div className="flex justify-end">
          <DesignSystemExpandButton
            expanded={expanded}
            hiddenCount={systems.length - COLLAPSED_COUNT}
            onToggle={toggleExpanded}
          />
        </div>
      )}
      <SettingsTabStrip
        tabs={tabs}
        selectedId={selectedId}
        onSelect={onSelect}
        label={t("designSystems.listLabel")}
        idPrefix={DESIGN_SYSTEM_TAB_PREFIX}
        columnsClass={CARD_COLUMNS}
        tileLayoutClass={CARD_LAYOUT}
      />
    </div>
  );
}

DesignSystemCards.propTypes = {
  systems: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired })).isRequired,
  selectedId: PropTypes.string.isRequired,
  appliedId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  expanded: PropTypes.bool,
  onToggleExpanded: PropTypes.func,
};
