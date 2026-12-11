import { useEffect, useRef } from "react";
import EditorLayersResize from "./editor_layers_resize.jsx";
import EditorLayersHeader from "./editor_layers_header.jsx";
import EditorLayersAssets from "./editor_layers_assets.jsx";
import EditorLayersControls from "./editor_layers_controls.jsx";
import EditorLayersTree from "./editor_layers_tree.jsx";
import EditorLayersFooter from "./editor_layers_footer.jsx";
import EditorLayersPopovers from "./editor_layers_popovers.jsx";
import EditorLayerContextMenu from "./editor_layer_context_menu.jsx";
import useEditorLayersController from "./use_editor_layers_controller.js";
import { editorLayersPropTypes } from "./editor_layers_contract.js";
import { useRailA11y } from "./editor_hooks/use_rail_a11y.js";
import { LAYERS_PANEL_MAX_HEIGHT_CLASS } from "./editor_panel_clearance.js";
export { handleLayerRenameKeyDown } from "./editor_layer_rename.js";
/**
 * A re-render that produces identical output writes no DOM, so a MutationObserver
 * cannot see the layer panel re-rendering — the render count is the only
 * observable for the "idle hover must not re-render the tree" contract, and it
 * is what `scripts/verify-layer-hover-mutations.mjs` asserts. Null unless the
 * harness opted in under ?voo-test=1, so normal runs pay one property read.
 */
const LAYER_PANEL_RENDER_COUNTER = typeof window !== "undefined" && window.location?.search?.includes("voo-test=1") ? "__vooTestLayerPanelRenders" : null;
export default function EditorLayers({
  objects,
  assetEngine = null,
  bottomInset = 0,
  activeIndex = -1,
  backgroundColor = "#262626",
  selectedIds = [],
  selectedGroupId = null,
  isBackgroundSelected = false,
  isolationGroupId = null,
  onSelect,
  onToggleSelect,
  onSelectExactly = null,
  onSelectBackground = () => {},
  onSelectGroup = () => {},
  onEnterGroup = () => {},
  onToggle,
  onToggleLock = () => {},
  onToggleLockTransparency = () => {},
  onToggleLockPosition = () => {},
  onToggleLockImagePixels = () => {},
  onReorder = null,
  onReorderGroup = null,
  onRemove,
  onRemoveMask = null,
  onDeleteSelected = null,
  onRename = null,
  onLayerToFront = () => {},
  onLayerToBack = () => {},
  onRasterize = null,
  onConvertToPath = null,
  onDuplicateLayer = () => {},
  onMutate,
  onCommit,
  getBitmap = null,
  getNodeMask = null,
  maskEdit = null,
  onBeginMaskEdit = null,
  onEndMaskEdit = null,
  swapSide = false,
  onToggleSide = null,
  onClosePanels = null,
  mobileExpanded = false,
  onMobileToggleExpanded = null,
  onAddAdjustmentLayer = null,
  onAddLayer = null,
  onAddMask = null,
  onGroupSelected = null,
  canGroupSelected = false,
  onCombineSelected = null,
  canCombineSelected = false,
  onClipInto = null,
  onMoveIntoGroup = null,
  onMoveNodeToRoot = null,
  canvasPages = [],
  selectedCanvasIds = null,
  activeCanvasId = null,
  onFocusCanvas = null,
  onSelectCanvasLayer = null,
  onOpenCanvasInstance = null,
  resolveCanvas = null,
  selectedInstanceChild = null,
  onSelectInstanceChild = null,
  initialCollapsedCanvasIds = null,
  initialSearch = "",
  onPointerEnter = null,
  onPointerLeave = null
}) {
  if (LAYER_PANEL_RENDER_COUNTER) {
    window[LAYER_PANEL_RENDER_COUNTER] = (window[LAYER_PANEL_RENDER_COUNTER] ?? 0) + 1;
  }
  const props = {
    assetEngine,
    objects,
    bottomInset,
    activeIndex,
    backgroundColor,
    selectedIds,
    selectedGroupId,
    isBackgroundSelected,
    isolationGroupId,
    onSelect,
    onToggleSelect,
    onSelectExactly,
    onSelectBackground,
    onSelectGroup,
    onEnterGroup,
    onToggle,
    onToggleLock,
    onToggleLockTransparency,
    onToggleLockPosition,
    onToggleLockImagePixels,
    onReorder,
    onReorderGroup,
    onRemove,
    onRemoveMask,
    onDeleteSelected,
    onRename,
    onLayerToFront,
    onLayerToBack,
    onRasterize,
    onConvertToPath,
    onDuplicateLayer,
    onMutate,
    onCommit,
    getBitmap,
    getNodeMask,
    maskEdit,
    onBeginMaskEdit,
    onEndMaskEdit,
    swapSide,
    onToggleSide,
    onClosePanels,
    mobileExpanded,
    onMobileToggleExpanded,
    onAddAdjustmentLayer,
    onAddLayer,
    onAddMask,
    onGroupSelected,
    canGroupSelected,
    onCombineSelected,
    canCombineSelected,
    onClipInto,
    onMoveIntoGroup,
    onMoveNodeToRoot,
    canvasPages,
    selectedCanvasIds,
    activeCanvasId,
    onFocusCanvas,
    onSelectCanvasLayer,
    onOpenCanvasInstance,
    resolveCanvas,
    selectedInstanceChild,
    onSelectInstanceChild,
    initialCollapsedCanvasIds,
    initialSearch
  };
  const model = useEditorLayersController(props);
  const panelRef = useRef(null);

  // Canvas -> layers: mirror the engine's hovered node onto its row without
  // re-rendering the tree. The engine exposes the id and notifies on render.
  useEffect(() => {
    const engine = assetEngine;
    if (!engine?.subscribeRender) return undefined;
    let highlighted = null;
    const paint = () => {
      const id = engine.getHoveredNodeId?.() ?? null;
      if (id === highlighted) return;
      const rows = panelRef.current?.querySelectorAll("[data-layer-row-id]") ?? [];
      for (const row of rows) {
        row.style.boxShadow =
          row.getAttribute("data-layer-row-id") === id
            ? "inset 0 0 0 1px rgba(167,255,212,0.35)"
            : "";
      }
      highlighted = id;
    };
    const unsubscribe = engine.subscribeRender(paint);
    paint();
    return () => unsubscribe?.();
  }, [assetEngine]);
  const sideClass = swapSide ? "right-4" : "left-4";
  const {
    t,
    panelTab
  } = model;
  return <LayersRail
    panelRef={panelRef}
    label={t(panelTab === "assets" ? "editor.assets" : "editor.layers")}
    onPointerEnter={onPointerEnter ?? undefined}
    onPointerLeave={onPointerLeave ?? undefined}
    onPointerOver={(event) => {
      const row = event.target.closest?.("[data-layer-row-id]");
      if (row) assetEngine?.setHoveredNode?.(row.getAttribute("data-layer-row-id"));
    }}
    onPointerOut={(event) => {
      const row = event.target.closest?.("[data-layer-row-id]");
      if (row && !row.contains(event.relatedTarget)) assetEngine?.setHoveredNode?.(null);
    }}
    className={`editor-layers-resizable absolute ${sideClass} top-1/2 z-30 flex ${LAYERS_PANEL_MAX_HEIGHT_CLASS} max-sm:inset-x-3 max-sm:w-auto sm:w-64 -translate-y-1/2 flex-col rounded-3xl bg-black/95 p-3 shadow-panel backdrop-blur-md font-mono text-neutral-200 transition-[top,max-height,transform] duration-200 ease-out`}
    style={bottomInset > 0 ? {
      top: `calc(50% - ${bottomInset / 2}px)`,
      maxHeight: `calc(100% - ${bottomInset + 80}px)`
    } : undefined}
  >
    <EditorLayersHeader
      model={model}
    />
    <EditorLayersResize panelRef={panelRef} swapped={swapSide} t={t} />
    {panelTab === "assets" ? <EditorLayersAssets
      model={model}
    /> : <>
      <EditorLayersControls
        model={model}
      /><EditorLayersTree
        model={model}
      />
      <EditorLayersFooter
        model={model}
      /><EditorLayersPopovers
        model={model}
      />
      <EditorLayerContextMenu
        model={model}
      />
    </>}
  </LayersRail>;
}

/**
 * The panel's outer rail owns the hover/focus a11y state, so flipping
 * `aria-expanded` re-renders only this wrapper. The rows arrive as `children`
 * elements created by `EditorLayers`; React sees the same element identities
 * and skips their subtree, which keeps a pointer entering the panel from
 * re-rendering the layer tree.
 */
function LayersRail({
  panelRef,
  label,
  onPointerEnter,
  onPointerLeave,
  onPointerOver,
  onPointerOut,
  className,
  style,
  children
}) {
  const rail = useRailA11y("editor-layers-list");
  return <aside
    ref={panelRef}
    tabIndex={0}
    {...rail.railProps}
    data-testid="editor-layers-panel"
    data-rail-label={label}
    aria-label={label}
    onPointerEnter={onPointerEnter}
    onPointerLeave={onPointerLeave}
    onPointerOver={onPointerOver}
    onPointerOut={onPointerOut}
    className={className}
    style={style}
  >
    {children}
  </aside>;
}
EditorLayers.propTypes = editorLayersPropTypes;
