import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useI18n } from "../use_i18n.js";
import { designSystemName } from "../editor/design_system_registry.js";
import SettingsTabStrip from "./settings_tab_strip.jsx";

/** Cards visible before "Show more": two full rows at lg (5 columns). */
export const COLLAPSED_COUNT = 10;
const MAX_COVER_COLORS = 6;

/** Tile layout inside the shared tab strip: portrait phone cover on top, name below. */
const CARD_LAYOUT = "flex flex-col gap-1.5 p-1.5";
/** Five portrait phone-ratio cards per row on desktop, scaling down on narrower screens. */
const CARD_COLUMNS = "grid-cols-3 sm:grid-cols-4 lg:grid-cols-5";
export const DESIGN_SYSTEM_TAB_PREFIX = "design-system";
const BADGE_CLASS = "shrink-0 rounded-md bg-white/[0.06] px-2 py-0.5 text-xs text-neutral-400";
const MORE_CLASS =
  "min-h-9 self-start rounded-lg bg-white/10 px-4 py-1.5 text-xs text-neutral-100 outline-none hover:bg-white/[0.14] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";

/** The system's own palette: first distinct colour tokens, in token order. */
export function coverColors(system) {
  const values = Object.values(system.designTokens?.colors ?? {});
  const distinct = values.filter((value, index) => typeof value === "string" && value.trim() && values.indexOf(value) === index);
  return distinct.slice(0, MAX_COVER_COLORS);
}

/** Live DESIGN.md specimen preview (or image cover when provided). */
function Cover({ system }) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [system.id, system.coverImage]);

  if (system.coverImage && !imageFailed) {
    return (
      <div
        aria-hidden="true"
        data-testid="design-system-cover"
        className="relative aspect-[9/16] w-full overflow-hidden rounded-lg bg-white/[0.08]"
      >
        <img
          src={system.coverImage}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="absolute inset-0 size-full object-cover object-top"
        />
      </div>
    );
  }

  const c = system.designTokens?.colors ?? {};
  const canvasBg = c.canvas || "#141414";
  const surfaceBg = c.surface || c.surfaceMuted || "#1f1f1f";
  const textInk = c.text || "#f5f5f5";
  const mutedInk = c.textMuted || "#888888";
  const actionBg = c.action || "#ffffff";
  const actionInk = c.actionText || "#000000";
  const divider = c.divider || "rgba(255,255,255,0.12)";

  return (
    <div
      aria-hidden="true"
      data-testid="design-system-cover"
      className="relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden rounded-lg p-2"
      style={{ backgroundColor: canvasBg, border: `1px solid ${divider}` }}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className="text-[15px] font-semibold leading-none tracking-tight"
          style={{ color: textInk }}
        >
          Aa
        </span>
        <span
          className="h-3 rounded-full px-1.5 text-[9px] font-medium leading-3"
          style={{ backgroundColor: actionBg, color: actionInk }}
        >
          CTA
        </span>
      </div>
      <div
        className="flex flex-col gap-1 rounded-md p-1.5"
        style={{ backgroundColor: surfaceBg, border: `1px solid ${divider}` }}
      >
        <span
          className="h-1 w-3/4 rounded-full"
          style={{ backgroundColor: textInk, opacity: 0.7 }}
        />
        <span
          className="h-1 w-1/2 rounded-full"
          style={{ backgroundColor: mutedInk, opacity: 0.65 }}
        />
      </div>
    </div>
  );
}

Cover.propTypes = {
  system: PropTypes.shape({
    id: PropTypes.string.isRequired,
    coverImage: PropTypes.string,
    sourceName: PropTypes.string,
    designTokens: PropTypes.shape({ colors: PropTypes.objectOf(PropTypes.string) }),
  }).isRequired,
};

/** Cover, name, palette swatches and optional badges shown inside one design-system tab tile. */
function DesignSystemTile({ system, applied }) {
  const { t } = useI18n();
  const colors = coverColors(system);
  const showCustom = !system.builtIn;
  return (
    <>
      <Cover system={system} />
      <span className="min-w-0 truncate px-0.5 text-xs text-neutral-100">{designSystemName(system, t)}</span>
      {colors.length > 0 && (
        <span aria-hidden="true" className="flex items-center gap-1 px-0.5" data-testid="design-system-swatches">
          {colors.map((color) => (
            <span
              key={color}
              data-testid="design-system-cover-swatch"
              className="size-3 shrink-0 rounded-full border border-white/15"
              style={{ backgroundColor: color }}
            />
          ))}
        </span>
      )}
      {(applied || showCustom) && (
        <span className="flex min-w-0 flex-wrap items-center gap-1 px-0.5">
          {applied && <span className={BADGE_CLASS}>{t("designSystems.inUse")}</span>}
          {showCustom && <span className={BADGE_CLASS}>{t("designSystems.custom")}</span>}
        </span>
      )}
    </>
  );
}

DesignSystemTile.propTypes = {
  system: PropTypes.shape({ id: PropTypes.string.isRequired, builtIn: PropTypes.bool }).isRequired,
  applied: PropTypes.bool.isRequired,
};

export default function DesignSystemCards({ systems, selectedId, appliedId, onSelect }) {
  const { t } = useI18n();
  const selectedIndex = systems.findIndex((system) => system.id === selectedId);
  // Start expanded when the selection would otherwise be hidden.
  const [expanded, setExpanded] = useState(selectedIndex >= COLLAPSED_COUNT);

  // A selection that moves into the hidden range (e.g. a new duplicate) must stay visible.
  useEffect(() => {
    if (selectedIndex >= COLLAPSED_COUNT) setExpanded(true);
  }, [selectedIndex]);

  const visible = expanded ? systems : systems.slice(0, COLLAPSED_COUNT);
  const tabs = visible.map((system) => ({
    id: system.id,
    label: designSystemName(system, t),
    testId: `design-system-item-${system.id}`,
    content: <DesignSystemTile system={system} applied={system.id === appliedId} />,
  }));
  return (
    <div className="flex flex-col gap-2" data-testid="design-system-list">
      <SettingsTabStrip
        tabs={tabs}
        selectedId={selectedId}
        onSelect={onSelect}
        label={t("designSystems.listLabel")}
        idPrefix={DESIGN_SYSTEM_TAB_PREFIX}
        columnsClass={CARD_COLUMNS}
        tileLayoutClass={CARD_LAYOUT}
      />
      {systems.length > COLLAPSED_COUNT && (
        <button type="button" aria-expanded={expanded} data-testid="design-system-more" onClick={() => setExpanded(!expanded)} className={MORE_CLASS}>
          {t(expanded ? "designSystems.showLess" : "designSystems.showMore")}
        </button>
      )}
    </div>
  );
}

DesignSystemCards.propTypes = {
  systems: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired, builtIn: PropTypes.bool })).isRequired,
  selectedId: PropTypes.string.isRequired,
  appliedId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
};
