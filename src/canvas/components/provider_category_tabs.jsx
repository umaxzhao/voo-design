import PropTypes from "prop-types";
import { PROVIDER_CATEGORY_TABS } from "./provider_definitions.js";
import { nextTabIndex } from "./tab_roving.js";

/**
 * Roving index for the AI providers category tablist. `activeId` that is not
 * in `tabs` starts from the first tab, matching the rendered selection.
 */
export function providerCategoryTabIndex(
  activeId,
  key,
  tabs = PROVIDER_CATEGORY_TABS,
) {
  const index = tabs.findIndex((tab) => tab.id === activeId);
  const target = nextTabIndex(key, Math.max(index, 0), tabs.length);
  return target === null ? null : tabs[target].id;
}

/**
 * AI providers category filter as an ARIA tablist: one tab stop on the
 * selected category, arrows move (wrapping), Home/End jump to the ends, and
 * focus follows selection.
 */
export default function ProviderCategoryTabs({
  activeId,
  onSelect,
  label,
  tabs = PROVIDER_CATEGORY_TABS,
  counts = {},
  t,
}) {
  const handleKeyDown = (event) => {
    const targetId = providerCategoryTabIndex(activeId, event.key, tabs);
    if (targetId === null) return;
    event.preventDefault();
    onSelect(targetId);
    // The tabs are siblings inside the tablist, so focus follows selection without refs.
    const targetIndex = tabs.findIndex((tab) => tab.id === targetId);
    event.currentTarget.querySelectorAll('[role="tab"]')[targetIndex]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className="flex flex-wrap items-center gap-1"
    >
      {tabs.map((cat) => {
        const active = cat.id === activeId;
        const count = counts[cat.id] ?? 0;
        return (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-testid={`provider-category-${cat.id}`}
            onClick={() => onSelect(cat.id)}
            className={`rounded-lg px-2.5 py-1 text-[11px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              active
                ? "bg-white/[0.12] font-medium text-neutral-100"
                : "text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
            }`}
          >
            {t(cat.labelKey)}
            {count > 0 ? ` (${count})` : ""}
          </button>
        );
      })}
    </div>
  );
}

ProviderCategoryTabs.propTypes = {
  activeId: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  label: PropTypes.string,
  tabs: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      labelKey: PropTypes.string.isRequired,
    }),
  ),
  counts: PropTypes.objectOf(PropTypes.number),
  t: PropTypes.func.isRequired,
};
