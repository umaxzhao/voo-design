import { checkCanvasMatch } from "./editor_canvas_tree_model.js";
import EditorCanvasTreeRow from "./editor_canvas_tree_row.jsx";
import EditorWindowedLayerRows from "./editor_windowed_layer_rows.jsx";
import EditorCanvasInactiveLayers from "./editor_canvas_inactive_layers.jsx";
import { layerPanelModelType } from "./editor_layers_contract.js";
export default function EditorLayersTree({
  model
}) {
  const {
    listRef,
    t,
    listActiveDescendantDomId,
    handleListKeyDown,
    listEmpty,
    pagesToRender,
    activeCanvasId,
    collapsedCanvasIds,
    query,
    rows,
    backgroundMatches,
    labels,
    toggleCanvasCollapse,
    handleCanvasRowFocus,
    handleSelectInactiveCanvasLayer,
    collapsedGroupIdsByCanvas,
    toggleGroupCollapse,
    showBackgroundRow,
    isBackgroundSelected,
    onSelectBackground,
    onSelectExactly,
    backgroundTransparent,
    displayBg
  } = model;
  return <div
    ref={listRef}
    id="editor-layers-list"
    data-layers-list
    tabIndex={0}
    role={listEmpty ? "group" : "tree"}
    aria-label={t("editor.layers")}
    aria-multiselectable={listEmpty ? undefined : "true"}
    aria-activedescendant={listEmpty ? undefined : listActiveDescendantDomId}
    onKeyDown={handleListKeyDown}
    onMouseDown={(event) => {
      // Focusing the list on mousedown enables keyboard navigation after a
      // click on a row. Guard: if the click landed inside a rename input or
      // any other focusable control, do not pull focus away from it.
      if (
        event.target instanceof HTMLElement &&
        (event.target.tagName === "INPUT" ||
          event.target.tagName === "TEXTAREA" ||
          event.target.isContentEditable ||
          event.target.tagName === "BUTTON" ||
          event.target.tagName === "SELECT" ||
          event.target.closest("input, textarea, [contenteditable]"))
      ) {
        return;
      }
      listRef.current?.focus?.();
      // Clicking the empty area below the rows clears the selection, as in
      // Figma. Clicks on a row or the background row keep their own handler.
      if (event.target === event.currentTarget) onSelectExactly?.([]);
    }}
    className="no-scrollbar min-h-0 flex-1 overflow-x-auto overflow-y-auto pt-1.5 outline-none"
  >
    {listEmpty ? <div
      className="flex min-h-[80px] items-center justify-center px-3 py-4 text-center text-[11px] font-mono text-neutral-500"
    >
      {t("editor.layers.noMatch")}
    </div> : <>
      {pagesToRender.map(page => {
        const isActive = page.id === activeCanvasId || page.isFallback;
        const isCollapsed = !page.isCanvasRoot && collapsedCanvasIds.has(page.id);
        const isExpanded = !isCollapsed;
        if (query && !page.isFallback) {
          const match = isActive ? page.title?.toLowerCase().includes(query) || rows.length > 0 || backgroundMatches : checkCanvasMatch(page, query, labels).matchesSelf || checkCanvasMatch(page, query, labels).matchingLayersCount > 0;
          if (!match) return null;
        }
        return <div
        key={page.id}
        className="flex flex-col"
      >
        {!page.isFallback && !page.isCanvasRoot ? <EditorCanvasTreeRow
          page={page}
          isActive={isActive}
          isCollapsed={!isExpanded}
          onToggleCollapse={toggleCanvasCollapse}
          onFocusCanvas={handleCanvasRowFocus}
          t={t}
        /> : null}
        {isExpanded || page.isFallback ? <div
          className={`flex flex-col ${page.isFallback || page.isCanvasRoot ? "" : "pl-2"}`}
        >
          {isActive ? <>
            <EditorWindowedLayerRows model={model} rows={rows} />
          </> : <EditorCanvasInactiveLayers
            canvasId={page.id}
            nodes={page.nodes}
            selectedIds={page.selectedIds}
            selectedGroupId={page.selectedGroupId}
            onSelectCanvasLayer={handleSelectInactiveCanvasLayer}
            collapsedGroupIds={collapsedGroupIdsByCanvas.get(page.id) ?? new Set()}
            onToggleGroupCollapse={toggleGroupCollapse}
            labels={labels}
            query={query}
          />}
        </div> : null}
      </div>;
      })}
    </>}
    {/* Canvas background layer row at the very bottom */}
    {showBackgroundRow ? <div
      role="treeitem"
      id="layer-row-canvas-background"
      aria-selected={isBackgroundSelected}
      tabIndex={-1}
      className={`group/layer flex min-h-7 items-center gap-1.5 rounded-lg px-1.5 py-0 transition-all cursor-pointer ${isBackgroundSelected ? "bg-neutral-800 text-neutral-100" : "bg-transparent text-neutral-300 hover:bg-white/[0.06]"}`}
      onClick={onSelectBackground}
      onKeyDown={e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelectBackground?.();
        }
      }}
    >
      <div
        className="h-3.5 w-3.5 shrink-0 rounded-full"
        style={{
          backgroundColor: backgroundTransparent ? "transparent" : displayBg
        }}
      />
      <span
        className="min-w-0 flex-1 truncate text-left text-[11px] font-mono font-medium text-neutral-200"
      >
        {t("editor.layer.canvasBackground")}
      </span>
      <span
        className={`text-[11px] font-mono text-neutral-400 ${backgroundTransparent ? "" : "uppercase"}`}
      >
        {displayBg}
      </span>
    </div> : null}
  </div>;
}
if (import.meta.env.DEV) {
EditorLayersTree.propTypes = {
  model: layerPanelModelType.isRequired
};
}
