import "./inspector-control-surfaces.css";
import { resolvePanelForContext } from "./resolve_panel_context.js";
import InspectPanel from "./inspect_panel.jsx";
import PrototypeSection from "./prototype_section.jsx";
import { selectionColours } from "./selection_colors_section.jsx";
import { frameOfNode, isFrameNode } from "../../editor/prototype_model.js";
/**
 * Editor properties panel: root component docked on canvas side showing
 * background, tool properties, mask editing, pen editing, or node properties.
 */

import { useState, useRef, memo } from "react";
import BackgroundSection from "./background_section.jsx";
import PenEditSection from "./pen_edit_section.jsx";
import EditorPenSubbar from "../editor_pen_subbar.jsx";
import ToolPropertiesSection from "./tool_properties_section.jsx";
import { usePropertyCommit } from "./use_property_commit.js";
import { TOOL } from "../../editor/editor_constants.js";
import { useI18n } from "../../use_i18n.js";
import { useRailA11y } from "../editor_hooks/use_rail_a11y.js";
import PropertiesPanelTabs from "./properties_panel_tabs.jsx";
import PropertiesPanelHeader from "./properties_panel_header.jsx";
import PropertiesPanelMaskToolbar from "./properties_panel_mask_toolbar.jsx";
import PropertiesPanelSections from "./properties_panel_sections.jsx";
import { editorPropertiesPropTypes } from "./properties_panel_types.js";
import { PROPERTIES_PANEL_MAX_HEIGHT_CLASS } from "../editor_panel_clearance.js";

export const PROPERTIES_PANEL_CONTENT_CLASS = "flex-1 min-h-0 overflow-x-hidden overflow-y-auto";

export {
  PropertiesPanelHeader,
  PropertiesPanelMaskToolbar,
  PropertiesPanelSections,
  editorPropertiesPropTypes,
};

function EditorProperties({
   object = null,
   isMainComponent = false,
   parentLayout = null,
   parentIsFrame = false,
   parentNode = null,

  colorVariableActions = null,
  styleActions = null,
  index: _index = -1,
  docSize = null,
  isBackground = false,
  backgroundColor = "#262626",
  onSetBackgroundColor = null,
  onSetDocumentSize = null,
  framePosition = null,
  onSetFramePosition = null,
  maskActions = null,
  transformActions = null,
  getBitmap = null,
  onMutate = () => {},
  onCommit = () => {},
  selectionCount = 1,
  /** The selected node objects when several are picked (plan 1.9). */
  selectedNodes = [],
  onLayout = null,
  swapSide = false,
  onToggleSide = null,
  mobileExpanded = false,
  onMobileToggleExpanded = null,
  bottomInset = 0,
  resolveCanvas,
  engine = null,
  mediaError = null,
  tool = null,
  toolProps = null,
  /** True while a pen node is open for anchor editing (the panel goes all-pen). */
  penEditing = false,
  /** The selected (green) Puppet Warp pin's id, or null. */
  puppetPinId = null,
  /** The selected node's Puppet Warp pins (engine truth). */
  puppetPins = [],
  /** The selected pin's current rotation in degrees. */
  puppetRotation = 0,
  /** Set the selected pin's absolute rotation, in degrees. */
  onRotatePuppetPin = null,
  /** Move the selected pin to the front or back of its stacking order. */
  onMovePuppetPinDepth = null,
  /** Toggle the selected pin's fixed state. */
  onTogglePuppetPinFixed = null,
  /** Pen-edit anchor actions, forwarded from the engine. */
  onConvertAnchor = null,
  onDeleteAnchor = null,
  imageAiActions = null,
  onRemoveBackground = null,
  removeBackgroundBusy = false,
  onDeleteCanvas = null,
}) {
  const { t } = useI18n();
  const rail = useRailA11y("editor-properties-content");
  const sideClass = swapSide ? "left-4" : "right-4";
  const panelRef = useRef(null);
  const dynamicPanelClass = `flex flex-col [&>div:first-child]:shrink-0 absolute ${sideClass} top-1/2 z-30 ${PROPERTIES_PANEL_MAX_HEIGHT_CLASS} max-sm:inset-x-3 max-sm:w-auto sm:w-72 -translate-y-1/2 rounded-3xl bg-black/95 p-3 shadow-panel backdrop-blur-md font-mono text-neutral-200`;
  // The canvas-local timeline owns the reserved bottom area. Keep the
  // original horizontal placement and center within the remaining height.
  const panelStyle =
    bottomInset > 0
      ? {
          top: `calc(50% - ${bottomInset / 2}px)`,
          maxHeight: `calc(100% - ${bottomInset + 80}px)`,
        }
      : undefined;
  const contentClass = `${PROPERTIES_PANEL_CONTENT_CLASS} ${bottomInset > 0 ? "ui-scroll" : "no-scrollbar"}`;
  const backgroundContentClass =
    bottomInset > 0
      ? contentClass
      : `${PROPERTIES_PANEL_CONTENT_CLASS} no-scrollbar`;
  const { edit, editAndCommit, commitNow } = usePropertyCommit({
    onMutate,
    onCommit,
    motionTarget:
      engine && object?.id ? { engine, nodeId: object.id } : null,
  });

  const [feather, setFeather] = useState(8);
  const [panelView, setPanelView] = useState("properties");
  const inspectOpen = panelView === "code";
  const prototypeOpen = panelView === "prototype";

  // A warp tool owns the selection: while it is armed AND the selected object
  // actually carries warp data, the panel shows only what that tool adjusts.
  const isWarpTool =
    object &&
    (tool === TOOL.PERSPECTIVE ||
      tool === TOOL.DISTORT ||
      tool === TOOL.PUPPET_WARP);

  const hasMask = maskActions?.hasMask ?? false;
  const maskEditing = maskActions?.editing ?? null;
  const maskBusy = maskActions?.busy ?? false;
  const showMaskBtn =
    object &&
    object.kind !== "region" &&
    object.kind !== "adjustment" &&
    object.kind !== "group" &&
    object.kind !== "video" &&
    object.kind !== "model3d" &&
    Boolean(maskActions) &&
    !isWarpTool;

  /**
   * Bare form controls (checkboxes, colour wells, text fields) carry an
   * accessible name but no hover tooltip; first hover promotes that name to
   * the native title so a wandering cursor still says what the control does.
   */
  const promoteTitleOnHover = (event) => {
    const control = event.target.closest?.("input, select, button, textarea");
    if (!control || control.title || !control.getAttribute("aria-label")) {
      return;
    }
    control.title = control.getAttribute("aria-label");
  };

  const context = resolvePanelForContext({
    tool,
    selection: !isBackground && object ? (selectedNodes.length ? selectedNodes : [object]) : [],
  });
  const isDedicatedToolActive =
    !penEditing && !maskEditing && context.panel === "tool";
  // Inspect is a read-only Dev Mode-style view for one selected layer.
  const canInspect =
    Boolean(object?.id) && selectionCount === 1 && !isDedicatedToolActive;
  const prototypeDoc = engine?.getDocument?.();
  const canPrototype = canInspect && !isWarpTool && prototypeDoc &&
    !["adjustment", "region", "audio"].includes(object.kind) &&
    (isFrameNode(object) || Boolean(frameOfNode(prototypeDoc, object)));

  const header = (
    <PropertiesPanelHeader
      tool={tool}
      marqueeMode={toolProps?.marqueeMode}
      brushMode={toolProps?.brushMode}
      healingMode={toolProps?.healingMode}
      object={object}
      selectionCount={selectionCount}
      title={isBackground ? t("editor.layer.background") : null}
      onRename={(name) => {
        if (engine && object?.id) engine.updateNode?.(object.id, { name });
      }}
      isToolActive={isDedicatedToolActive}
      showMaskBtn={!isDedicatedToolActive && showMaskBtn}
      hasMask={hasMask}
      maskActions={maskActions}
      maskBusy={maskBusy}
      maskEditing={maskEditing}
      onToggleSide={isDedicatedToolActive ? null : onToggleSide}
      mobileExpanded={mobileExpanded}
      onMobileToggleExpanded={onMobileToggleExpanded}
      showInspect={canInspect}
      inspectOpen={inspectOpen}
      onToggleInspect={() => setPanelView(view => view === "code" ? "properties" : "code")}
      showPrototype={Boolean(canPrototype)}
      prototypeOpen={prototypeOpen}
      onTogglePrototype={() => setPanelView(view => view === "prototype" ? "properties" : "prototype")}
      tabsAtTop={!isDedicatedToolActive}
      t={t}
    />
  );

  const maskToolbar = (
    <PropertiesPanelMaskToolbar
      maskEditing={maskEditing}
      maskActions={maskActions}
      hasMask={hasMask}
      maskBusy={maskBusy}
      feather={feather}
      setFeather={setFeather}
      t={t}
    />
  );

  if (isDedicatedToolActive) {
    return (
      <aside
        data-testid="editor-properties-panel"
        {...rail.railProps}
        data-rail-label={t("editor.properties")}
        aria-label={t("editor.properties")}
        tabIndex={0}
        className={dynamicPanelClass}
        style={panelStyle}
        ref={panelRef}
        onMouseOver={promoteTitleOnHover}
      >
        {header}
        <div id="editor-properties-content" className={contentClass}>
          {toolProps ? <ToolPropertiesSection tool={tool} {...toolProps} /> : null}
        </div>
      </aside>
    );
  }

  if (context.panel === "background") {
    return (
      <aside
        data-testid="editor-properties-panel"
        {...rail.railProps}
        data-rail-label={t("editor.properties")}
        aria-label={t("editor.properties")}
        tabIndex={0}
        className={dynamicPanelClass}
        style={panelStyle}
        onMouseOver={promoteTitleOnHover}
      >
        {header}
        <div id="editor-properties-content" className={backgroundContentClass}>
          <BackgroundSection
            backgroundColor={backgroundColor}
            onSetBackgroundColor={onSetBackgroundColor}
            docSize={docSize}
            pageColours={selectionColours(docSize?.nodes ?? [])}
            onSelectPageColour={(ids) => engine?.selectExactly?.(ids)}
          />
          {onDeleteCanvas ? (
            <div className="px-1 pb-1">
              <button
                type="button"
                data-testid="editor-delete-canvas-btn"
                onClick={onDeleteCanvas}
                className="min-h-8 rounded-lg bg-white/[0.04] px-2 text-left text-[11px] text-neutral-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]"
              >
                {t("editor.pages.deleteCanvas")}
              </button>
            </div>
          ) : null}
        </div>
      </aside>
    );
  }

  if (!object) return null;

  if (maskEditing && maskActions) {
    return (
      <aside
        data-testid="editor-properties-panel"
        {...rail.railProps}
        data-rail-label={t("editor.properties")}
        aria-label={t("editor.properties")}
        tabIndex={0}
        className={dynamicPanelClass}
        style={panelStyle}
        ref={panelRef}
        onMouseOver={promoteTitleOnHover}
      >
        {header}
        <div id="editor-properties-content" className={contentClass}>{maskToolbar}</div>
      </aside>
    );
  }

  // While a pen node is open for anchor editing the whole panel becomes
  // pen-related controls.
  if (penEditing && object.kind === "path" && object.pen === true) {
    return (
      <aside
        data-testid="editor-properties-panel"
        {...rail.railProps}
        data-rail-label={t("editor.properties")}
        aria-label={t("editor.properties")}
        tabIndex={0}
        className={dynamicPanelClass}
        style={panelStyle}
        ref={panelRef}
        onMouseOver={promoteTitleOnHover}
      >
        {header}
        <div id="editor-properties-content" className={contentClass}>
          <EditorPenSubbar
            subTool={engine?.getPenSubTool?.() ?? "move"}
            onSubTool={(mode) => engine?.setPenSubTool?.(mode)}
            onCloseEdit={() => engine?.endEdit?.()}
          />
          <PenEditSection
            object={object}
            edit={edit}
            editAndCommit={editAndCommit}
            commitNow={commitNow}
            selectedNodes={selectedNodes}
            getBitmap={getBitmap}
            onConvertAnchor={onConvertAnchor}
            onDeleteAnchor={onDeleteAnchor}
          />
        </div>
      </aside>
    );
  }


  return (
    <aside
      data-testid="editor-properties-panel"
      {...rail.railProps}
      data-rail-label={t("editor.properties")}
      aria-label={t("editor.properties")}
      tabIndex={0}
      className={dynamicPanelClass}
      style={panelStyle}
      ref={panelRef}
      onMouseOver={promoteTitleOnHover}
    >
      <PropertiesPanelTabs
        canPrototype={canPrototype}
        canInspect={canInspect}
        value={panelView}
        onChange={setPanelView}
        onToggleSide={onToggleSide}
        mobileExpanded={mobileExpanded}
        onMobileToggleExpanded={onMobileToggleExpanded}
        t={t}
      />
      {header}
      <div id="editor-properties-content" className={contentClass}>
        {canInspect && inspectOpen ? (
          <InspectPanel
            object={object}
            parentNode={parentNode}
            engine={engine}
            onClose={() => setPanelView("properties")}
          />
        ) : canPrototype && prototypeOpen ? (
          <div id="editor-prototype-panel" data-testid="editor-prototype-panel">
            <PrototypeSection object={object} engine={engine} resolveCanvas={resolveCanvas} />
          </div>
        ) : (
          <>
        {maskToolbar}
          <PropertiesPanelSections
            sections={context.sections}
            resolveCanvas={resolveCanvas}
            object={object}
            engine={engine}
            parentLayout={parentLayout}
            parentIsFrame={parentIsFrame}
            parentNode={parentNode}
            isMainComponent={isMainComponent}
            colorVariableActions={colorVariableActions}
            styleActions={styleActions}
            docSize={docSize}
            tool={tool}
            isWarpTool={isWarpTool}
            puppetPins={puppetPins}
            puppetPinId={puppetPinId}
            puppetRotation={puppetRotation}
            onRotatePuppetPin={onRotatePuppetPin}
            onMovePuppetPinDepth={onMovePuppetPinDepth}
            onTogglePuppetPinFixed={onTogglePuppetPinFixed}
            isBackground={isBackground}
            selectionCount={selectionCount}
            selectedNodes={selectedNodes}
            onLayout={onLayout}
            edit={edit}
            editAndCommit={editAndCommit}
            commitNow={commitNow}
            transformActions={transformActions}
            onRotate90={() => engine?.rotateClockwise?.()}
            onMutate={onMutate}
            onCommit={onCommit}
            swapSide={swapSide}
            panelRef={panelRef}
            getBitmap={getBitmap}
            mediaError={mediaError}
            t={t}
          />
          </>
        )}
      </div>
    </aside>
  );
}

const EditorPropertiesMemo = memo(EditorProperties);
EditorPropertiesMemo.propTypes = editorPropertiesPropTypes;
export default EditorPropertiesMemo;
