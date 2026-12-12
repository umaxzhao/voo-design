import PropTypes from "prop-types";
import { IconChevronDown, IconSwap } from "../../icons.jsx";
import EditorTooltip from "../editor_tooltip.jsx";
import { nextTabIndex } from "../settings_tab_strip.jsx";

/** Keep every tab inside its share of the row, leaving the mobile toggle reachable. */
export default function PropertiesPanelTabs({
  canPrototype,
  canInspect,
  value,
  onChange,
  onToggleSide,
  mobileExpanded,
  onMobileToggleExpanded,
  t,
}) {
  const tabs = [
    ...(canPrototype ? [
      { key: "design", label: t("editor.panel.design"), view: "properties" },
      { key: "prototype", label: t("editor.props.prototype"), view: "prototype" },
    ] : canInspect ? [{ key: "design", label: t("editor.panel.design"), view: "properties" }] : []),
    ...(canInspect ? [{ key: "code", label: t("editor.inspect.code"), view: "code" }] : []),
  ];
  // The panel content falls back to Design when the open view's tab no
  // longer exists (a selection that cannot prototype, for one), so the
  // selected tab must fall back the same way: a tablist with tabs always
  // has exactly one selected tab, and the indicator sits under it.
  const selectedIndex = tabs.findIndex((tab) => tab.view === value);
  const activeIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const effectiveValue = tabs[activeIndex]?.view;
  // APG tabs pattern, as in SettingsTabStrip: one roving tab stop, arrows
  // select and focus the neighbouring tab. The editor's shortcut guard
  // leaves plain navigation keys to the tablist (editor-shortcut-target.js).
  const handleKeyDown = (event) => {
    const target = nextTabIndex(event.key, activeIndex, tabs.length);
    if (target === null) return;
    event.preventDefault();
    onChange(tabs[target].view);
    event.currentTarget.querySelectorAll('[role="tab"]')[target]?.focus();
  };
  return (
    <div className="flex shrink-0 items-stretch overflow-hidden rounded-2xl">
      <div
        role="tablist"
        aria-label={t("editor.props.panelTabs")}
        data-testid="editor-panel-tabs"
        onKeyDown={handleKeyDown}
        className="relative flex min-w-0 flex-1 items-center rounded-2xl bg-white/[0.04] p-1"
      >
        {tabs.length ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1 left-1 top-1 rounded-xl bg-white/[0.12] transition-transform duration-200 ease-out"
            style={{
              width: `calc((100% - 8px) / ${tabs.length})`,
              transform: `translateX(${activeIndex * 100}%)`,
            }}
          />
        ) : null}
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-label={tab.label}
            title={tab.label}
            aria-selected={effectiveValue === tab.view}
            tabIndex={effectiveValue === tab.view ? 0 : -1}
            data-testid={`editor-panel-tab-${tab.key}`}
            onClick={() => onChange(tab.view)}
            className={`relative z-10 flex h-8 min-w-0 flex-1 items-center justify-center rounded-xl px-1 text-[10px] font-mono transition-colors ${effectiveValue === tab.view ? "text-white" : "text-neutral-400 hover:text-neutral-200"}`}
          >
            <span className="min-w-0 truncate">{tab.label}</span>
          </button>
        ))}
      </div>
      {onToggleSide ? (
        <EditorTooltip title={t("editor.pages.toggleAxis")} className="shrink-0">
          <button
            type="button"
            onClick={onToggleSide}
            title={t("editor.pages.toggleAxis")}
            aria-label={t("editor.pages.toggleAxis")}
            className="editor-panel-side-swap flex w-10 shrink-0 items-center justify-center text-neutral-400 transition-colors hover:text-white"
          >
            <IconSwap size={13} />
          </button>
        </EditorTooltip>
      ) : null}
      {onMobileToggleExpanded ? (
        <EditorTooltip title={t(mobileExpanded ? "editor.mobile.panels.collapseProperties" : "editor.mobile.panels.expandProperties")} className="shrink-0">
          <button
            type="button"
            className="editor-mobile-panel-toggle hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10"
            aria-expanded={mobileExpanded}
            aria-label={t(mobileExpanded ? "editor.mobile.panels.collapseProperties" : "editor.mobile.panels.expandProperties")}
            title={t(mobileExpanded ? "editor.mobile.panels.collapseProperties" : "editor.mobile.panels.expandProperties")}
            onClick={onMobileToggleExpanded}
          >
            <IconChevronDown size={16} className={mobileExpanded ? "" : "rotate-180"} />
          </button>
        </EditorTooltip>
      ) : null}
    </div>
  );
}

PropertiesPanelTabs.propTypes = {
  canPrototype: PropTypes.bool,
  canInspect: PropTypes.bool,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  onToggleSide: PropTypes.func,
  mobileExpanded: PropTypes.bool,
  onMobileToggleExpanded: PropTypes.func,
  t: PropTypes.func.isRequired,
};
