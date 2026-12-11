import { IconSearch, IconSwap, IconChevronDown, IconClose } from "../icons.jsx";
import { layerPanelModelType } from "./editor_layers_contract.js";
import EditorTooltip from "./editor_tooltip.jsx";
export default function EditorLayersHeader({
  model
}) {
  const {
    t,
    panelTab,
    setPanelTab,
    setShowSearch,
    searchInputRef,
    setSearch,
    showSearch,
    search,
    onToggleSide,
    onClosePanels,
    onMobileToggleExpanded,
    mobileExpanded,
    listRef
  } = model;
  const panelTabs = [{
    key: "layers",
    label: t("editor.layers")
  }, {
    key: "assets",
    label: t("editor.assets")
  }];
  const activePanelTab = Math.max(0, panelTabs.findIndex(tab => tab.key === panelTab));
  const panelHeader = <div
    className="flex items-center justify-between gap-2 px-1 pb-1.5 pt-1 mb-2"
  >
    <div
      role="tablist"
      aria-label={t("editor.props.panelTabs")}
      data-testid="editor-layers-tabs"
      className="relative flex min-w-0 flex-1 items-center rounded-xl bg-white/[0.04] p-0.5"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0.5 left-0.5 top-0.5 rounded-lg bg-white/[0.12] transition-transform duration-200 ease-out"
        style={{
          width: `calc((100% - 4px) / ${panelTabs.length})`,
          transform: `translateX(${activePanelTab * 100}%)`
        }}
      />
      {panelTabs.map(tab => <button
        key={tab.key}
        type="button"
        role="tab"
        aria-selected={panelTab === tab.key}
        aria-label={tab.label}
        title={tab.label}
        data-testid={`editor-layers-tab-${tab.key}`}
        onClick={() => setPanelTab(tab.key)}
        className={`relative z-10 flex h-7 min-w-0 flex-1 basis-0 items-center justify-center overflow-hidden rounded-lg px-1 text-[10px] font-mono transition-colors ${panelTab === tab.key ? "text-white" : "text-neutral-400 hover:text-neutral-200"}`}
      >
        <span className="truncate">{tab.label}</span>
      </button>)}
    </div>
    <div
      className="editor-layers-header-actions -my-1 flex shrink-0 items-center gap-1"
    >
      <EditorTooltip title={t(panelTab === "assets" ? "editor.assets.searchToggle" : "editor.layers.searchToggle")}>
        <button
          type="button"
          onClick={() => {
            if (showSearch) setSearch("");
            setShowSearch(!showSearch);
          }}
          aria-label={t(panelTab === "assets" ? "editor.assets.searchToggle" : "editor.layers.searchToggle")}
          title={t(panelTab === "assets" ? "editor.assets.searchToggle" : "editor.layers.searchToggle")}
          className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${showSearch || search ? "bg-neutral-800 text-white" : "text-neutral-400 hover:bg-neutral-800 hover:text-white"}`}
        >
          <IconSearch
            size={13}
          />
        </button>
      </EditorTooltip>
      {onToggleSide ? <EditorTooltip title={t("editor.pages.toggleAxis")}>
  <button
          type="button"
          onClick={onToggleSide}
          aria-label={t("editor.pages.toggleAxis")}
          title={t("editor.pages.toggleAxis")}
          className="editor-panel-side-swap flex h-7 w-7 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
        >
          <IconSwap
            size={13}
          />
        </button>
      </EditorTooltip> : null}
    </div>
    {onMobileToggleExpanded ? <EditorTooltip title={t(mobileExpanded ? "editor.mobile.panels.collapseLayers" : "editor.mobile.panels.expandLayers")} className="shrink-0">
  <button
        type="button"
        className="editor-mobile-panel-toggle hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10"
        aria-expanded={mobileExpanded}
        aria-label={t(mobileExpanded ? "editor.mobile.panels.collapseLayers" : "editor.mobile.panels.expandLayers")}
        title={t(mobileExpanded ? "editor.mobile.panels.collapseLayers" : "editor.mobile.panels.expandLayers")}
        onClick={onMobileToggleExpanded}
      >
        <IconChevronDown
          size={16}
          className={mobileExpanded ? "" : "rotate-180"}
        />
      </button>
      {onToggleSide ? <button
        type="button"
        onClick={onToggleSide}
        aria-label={t("editor.pages.toggleAxis")}
        title={t("editor.pages.toggleAxis")}
        className="editor-panel-side-swap flex h-7 w-7 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
      >
        <IconSwap
          size={13}
        />
      </button> : null}
      {onClosePanels ? <button
        type="button"
        data-testid="editor-hide-panels"
        onClick={onClosePanels}
        aria-label={t("editor.panels.hide")}
        title={t("editor.panels.hide")}
        className="editor-panel-close flex h-7 w-7 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
      >
        <IconClose size={13} />
      </button> : null}
    </div>
    {onMobileToggleExpanded ? <button
      type="button"
      className="editor-mobile-panel-toggle hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10"
      aria-expanded={mobileExpanded}
      aria-label={t(mobileExpanded ? "editor.mobile.panels.collapseLayers" : "editor.mobile.panels.expandLayers")}
      title={t(mobileExpanded ? "editor.mobile.panels.collapseLayers" : "editor.mobile.panels.expandLayers")}
      onClick={onMobileToggleExpanded}
    >
      <IconChevronDown
        size={16}
        className={mobileExpanded ? "" : "rotate-180"}
      />
    </button> : null}
  </div>;
  const searchField = showSearch ? <input
    autoFocus
    ref={searchInputRef}
    type="text"
    value={search}
    onChange={event => setSearch(event.target.value)}
    onKeyDown={event => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (search) {
          setSearch("");
        } else {
          setShowSearch(false);
          listRef.current?.focus?.();
        }
      } else if (event.key === "ArrowDown" || event.key === "Enter") {
        event.preventDefault();
        const target = panelTab === "assets"
          ? event.currentTarget.closest("aside")?.querySelector("button[data-resource-id]:not(:disabled)")
          : listRef.current;
        target?.focus();
      }
    }}
    placeholder={t(panelTab === "assets" ? "editor.assets.search" : "editor.layers.search")}
    aria-label={t(panelTab === "assets" ? "editor.assets.search" : "editor.layers.search")}
    className="mb-2 w-full rounded-xl bg-neutral-900 px-2.5 py-1.5 text-[11px] font-mono text-neutral-200 placeholder:text-neutral-400 outline-none transition-colors hover:bg-neutral-800"
  /> : null;
  return <>{panelHeader}{searchField}</>;
}
if (import.meta.env.DEV) {
EditorLayersHeader.propTypes = {
  model: layerPanelModelType.isRequired
};
}
