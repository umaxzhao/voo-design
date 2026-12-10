/** Section list rendering for node properties: transform, warp, text, shape, colour, and effects. */
import { useEffect, useRef, useState } from "react";
import { resolvePanelForContext } from "./resolve_panel_context.js";
import PropTypes from "prop-types";
import TypeSpecificSections from "./type_specific_sections.jsx";
import AlignSection from "./align_section.jsx";
import ColourSection from "./colour_section.jsx";
import ShapeSection from "./shape_section.jsx";
import CombineSection from "./combine_section.jsx";
import TextSection from "./text_section.jsx";
import TransformSection from "./transform_section.jsx";
import LayerEffectsSection from "./layer_effects_section.jsx";
import PuppetPinSection from "./puppet_pin_section.jsx";
import WarpSection from "./warp_section.jsx";
import AutoLayoutPositionToggle from "./auto_layout_position_toggle.jsx";
import ConstraintsSection from "./constraints_section.jsx";
import ColorVariablesSection from "./color_variables_section.jsx";
import { DocumentColoursContext } from "../../color_picker/document_colours_context.js";
import StyleSection from "./style_section.jsx";
import MediaSection from "./media_section.jsx";
import ModifiersSection from "./modifiers_section.jsx";
import VariantsSection from "./variants_section.jsx";
import PanelAddMenu from "./panel_add_menu.jsx";
import AppearanceSection from "./appearance_section.jsx";
import ExportSection from "./export_section.jsx";
import SelectionColorsSection from "./selection_colors_section.jsx";
import InstanceSection from "./instance_section.jsx";
import FrameSlotSection from "./frame_slot_section.jsx";
import { normalizeStyles } from "../../editor/scene_styles.js";
import { resolveExtras } from "./panel_extras.js";
import { buildPanelAddItems } from "./panel-add-items.js";
import { filterPropertySections } from "./properties_search.js";
import {
  isRegionNode,
  supportsColour,
} from "../../editor/scene_model.js";
import { TOOL } from "../../editor/editor_constants.js";
/** Stable empty list so the context value does not change identity per render. */
const NO_DOCUMENT_COLOURS = [];
export default function PropertiesPanelSections({
  object,
  sections = null,
  engine,
  resolveCanvas,
  parentLayout,
  parentIsFrame = false,
  parentNode = null,
  isMainComponent = false,
  colorVariableActions,
  styleActions,
  docSize,
  tool,
  isWarpTool,
  puppetPins,
  puppetPinId,
  puppetRotation,
  onRotatePuppetPin,
  onMovePuppetPinDepth,
  onTogglePuppetPinFixed,
  isBackground = false,
  selectionCount,
  selectedNodes,
  onLayout,
  edit,
  editAndCommit,
  commitNow,
  transformActions,
  onRotate90,
  onMutate,
  onCommit,
  swapSide,
  panelRef,
  getBitmap,
  mediaError,
  t,
}) {
  const allowed = sections ?? resolvePanelForContext({ selection: [object] }).sections;
  const has = (section) => allowed.includes(section);
  // Frames with a Layout group own W/H (Figma keeps them in Layout); other
  // shapes keep the dimension bar in Transform.
  const hasLayoutGroup = has("layoutGrid") || has("autoLayout");
  const positionAction = has("layoutChild") && parentLayout ? (
    <AutoLayoutPositionToggle object={object} editAndCommit={editAndCommit} />
  ) : null;
  const motionKey =
    engine && object?.id && (selectionCount ?? 1) === 1
      ? { engine, node: object }
      : null;
  const frameFallbackFill =
    object.isFrame &&
    !(Array.isArray(object.fills) && object.fills.length) &&
    (!object.fill || object.fill === "transparent") &&
    typeof docSize?.backgroundColor === "string" &&
    docSize.backgroundColor !== "transparent"
      ? docSize.backgroundColor
      : null;
  const isMedia =
    object.kind === "video" ||
    object.kind === "model3d" ||
    object.kind === "audio";
  // Optional capabilities stay hidden until the add menu reveals them; the
  // reveal belongs to one selection and resets when another node is picked.
  const [revealState, setRevealState] = useState({ id: object?.id, keys: [], effectsPicker: false });
  const current = revealState.id === object?.id ? revealState : { id: object?.id, keys: [], effectsPicker: false };
  const revealed = (key) => current.keys.includes(key);
  const reveal = (key) => setRevealState({ ...current, keys: [...current.keys, key] });
  const setEffectsPicker = (open) => setRevealState({ ...current, effectsPicker: open });
  const [propertyQuery, setPropertyQuery] = useState("");
  const [searchEmpty, setSearchEmpty] = useState(false);
  const sectionsRef = useRef(null);
  // Filter after paint so every section keeps its own render conditions: the
  // search only hides sections whose rendered labels do not match.
  useEffect(() => {
    const root = sectionsRef.current;
    if (!root) return;
    const elements = [...root.querySelectorAll("[data-inspector-section]")];
    const descriptors = elements.map((element, index) => ({
      key: index,
      title: element.querySelector("button")?.innerText ?? "",
      text: [
        element.innerText,
        ...[...element.querySelectorAll("input, select, textarea, button")].map(
          (control) => `${control.getAttribute("aria-label") ?? ""} ${control.getAttribute("title") ?? ""} ${control.value ?? ""}`,
        ),
      ].join(" "),
    }));
    const { hiddenKeys, empty } = filterPropertySections(descriptors, propertyQuery);
    elements.forEach((element, index) => {
      element.hidden = hiddenKeys.has(index);
    });
    setSearchEmpty(Boolean(propertyQuery.trim()) && empty);
  });
  const { eligible, hasContent } = resolveExtras({
    object, allowed, isWarpTool, isMedia, selectionCount: selectionCount ?? 1,
    parentLayout, parentIsFrame, parentNode, colorVariableActions, styleActions, engine,
  });
  // Array modifiers target one node at a time, so they are a single-selection
  // affordance; frames and adjustments have no array target.
  const showRepeatArray = !isBackground && eligible.modifiers;
  const show = (key) => eligible[key] && (hasContent[key] || revealed(key));
  // Type-specific sections belong to a homogeneous selection; a mixed one
  // shows only what every selected layer shares.
  const allText =
    object.kind === "text" &&
    (selectedNodes.length <= 1 || selectedNodes.every((node) => node.kind === "text"));
  // Inline binding chips (Pen-style): resolve the bound variable/style names
  // once for the Fill/Stroke rows.
  const bindingDoc = engine?.getDocument?.();
  const boundVariable = object.fillVariableId
    ? (bindingDoc?.variablesV2?.collections ?? [])
        .flatMap((collection) => collection.variables ?? [])
        .find((variable) => variable.id === object.fillVariableId)
    : null;
  const boundPaintStyle = object.styleIds?.paintId
    ? normalizeStyles(bindingDoc?.styles).paint.find(
        (style) => style.id === object.styleIds.paintId,
      )
    : null;
  const bindings = {
    variableName: boundVariable?.name ?? null,
    styleName: boundPaintStyle?.name ?? null,
    onDetachVariable: () => colorVariableActions?.variableActions?.bind?.(null),
    onDetachStyle: () => styleActions?.detach?.("paint"),
  };
  const slotEligible = !isWarpTool && (object.isFrame || object.kind === "frame" || object.kind === "group");
  const hasSlots = Array.isArray(object.slot) ? object.slot.length > 0 : Boolean(object.slot);
  const showSlot = slotEligible && (hasSlots || revealed("slot"));
  const addItems = buildPanelAddItems({
    slotEligible, showSlot, eligible, show, showRepeatArray, reveal, t, object, engine,
  });
  return (
    <>
      <div className="relative mb-2 flex items-center" data-testid="properties-search-row">
        <input
          type="search"
          value={propertyQuery}
          onChange={(event) => setPropertyQuery(event.target.value)}
          placeholder={t("editor.props.searchProperties")}
          aria-label={t("editor.props.searchProperties")}
          data-testid="properties-search"
          className="h-7 w-full rounded-xl bg-neutral-800 px-2.5 text-[11px] font-mono text-neutral-200 outline-none transition-colors placeholder:text-neutral-500 hover:bg-neutral-800/80 focus:bg-neutral-700"
        />
        {propertyQuery ? (
          <button
            type="button"
            onClick={() => setPropertyQuery("")}
            aria-label={t("common.clear")}
            title={t("common.clear")}
            className="absolute right-1 flex h-5 w-5 items-center justify-center rounded-md text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        ) : null}
      </div>
      <div ref={sectionsRef} className="contents">
      {isWarpTool && tool === TOOL.PUPPET_WARP ? (
        <PuppetPinSection
          pins={puppetPins}
          pinId={puppetPinId}
          rotation={puppetRotation}
          onRotate={onRotatePuppetPin}
          onMoveDepth={onMovePuppetPinDepth}
          onToggleFixed={onTogglePuppetPinFixed}
        />
      ) : null}
      {/* 1. Alignment (multi-selection) */}
      {!isWarpTool && (selectionCount ?? 1) >= 2 && (onLayout || engine?.layoutSelection) && object.kind !== "adjustment" ? (
        <AlignSection
          count={selectionCount}
          onLayout={onLayout ?? ((layout, argument) => engine.layoutSelection(layout, argument))}
          selectedNodes={selectedNodes}
          showQuickActions={false}
        />
      ) : null}

      {/* 2. Position (XYWH, Rotation, Radius) - Transform before Layout */}
      {isWarpTool ? (
        <WarpSection
          tool={tool}
          object={object}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          onReset={() =>
            editAndCommit({
              warpMesh: null,
              perspectiveCorners: null,
              puppetPins: null,
            })
          }
          puppetPins={puppetPins}
          puppetPinId={puppetPinId}
          onSelectPuppetPin={(id) => engine?.setSelectedPuppetPin?.(id)}
          onDeletePuppetPin={(id) => {
            engine?.setSelectedPuppetPin?.(id);
            engine?.deletePuppetPin?.();
          }}
        />
      ) : has("transform") && object.kind !== "adjustment" && object.kind !== "audio" ? (
        <TransformSection
          object={object}
          engine={engine}
          showRadius={has("radius")}
          showDimensions={true}
          docSize={docSize}
          isRegion={isRegionNode(object)}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          selectedNodes={selectedNodes}
          transformActions={transformActions}
          parentLayout={parentLayout}
          parentNode={parentNode}
          parentIsFrame={parentIsFrame}
          positionAction={positionAction}
          onRotate90={onRotate90}
          motionKey={motionKey}
        />
      ) : null}

      {/* 3. Frame / Layout / Auto layout (below Transform) */}
      {!isWarpTool && object.isFrame ? (
        <VariantsSection engine={engine} isMainComponent={isMainComponent} />
      ) : null}
      {showSlot ? (
        <FrameSlotSection object={object} editAndCommit={editAndCommit} />
      ) : null}
      {!isWarpTool ? <InstanceSection object={object} engine={engine} /> : null}
      {!isWarpTool && (
        <TypeSpecificSections
          object={object}
          sections={allowed}
          positionAction={null}
          showDimensions={false}
          engine={engine}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
        />
      )}

      {/* Constraints */}
      {!isWarpTool && eligible.constraints && !object.isFrame ? (
        <ConstraintsSection object={object} editAndCommit={editAndCommit} />
      ) : null}

      {/* Specific object shapes / text */}
      {!isWarpTool && object.kind === "boolean" ? (
        <CombineSection
          currentOperation={object.operation}
          onCombine={(operation) => {
            editAndCommit({ operation });
          }}
        />
      ) : null}
      {!isWarpTool && isMedia ? (
        <MediaSection
          object={object}
          engine={engine}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          motionKey={motionKey}
          error={mediaError}
          t={t}
        />
      ) : null}
      {!isWarpTool &&
      object.kind === "path" &&
      (object.poly === true || object.arrow === true || object.line === true) &&
      (selectionCount ?? 1) <= 1 ? (
        <ShapeSection
          object={object}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
        />
      ) : null}
      {!isWarpTool && object.kind === "text" && allText ? (
        <TextSection
          object={object}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          selectedNodes={selectedNodes}
        />
      ) : null}
      {/* 4. Layer (混合, 不透明度) - Figma: Layer comes right before Fill/Stroke */}
      {!isWarpTool && object.kind !== "region" && object.kind !== "audio" ? (
        <AppearanceSection
          object={object}
          selectedNodes={selectedNodes}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          motionKey={motionKey}
        />
      ) : null}

      {/* 5. Fill & 6. Stroke (image tools live inside the Fill image popover) */}
      {!isWarpTool && (has("fill") || has("stroke")) && supportsColour(object) ? (
        // The picker's "Document colours" row reads the document's colour variables.
        <DocumentColoursContext.Provider value={colorVariableActions?.variables ?? NO_DOCUMENT_COLOURS}>
          <ColourSection
            object={object}
            engine={engine}
            frameFallbackFill={frameFallbackFill}
            showFill={has("fill")}
            showStroke={has("stroke")}
            edit={edit}
            editAndCommit={editAndCommit}
            commitNow={commitNow}
            selectedNodes={selectedNodes}
            getBitmap={getBitmap}
            replaceBitmap={engine?.replaceNodeBitmap}
            bindings={bindings}
          />
        </DocumentColoursContext.Provider>
      ) : null}
      {eligible.variables ? (
        <ColorVariablesSection
          object={object}
          documentId={colorVariableActions.documentId}
          variables={colorVariableActions.variables}
          onCreate={colorVariableActions.create}
          onBind={colorVariableActions.bind}
          onUpdate={colorVariableActions.update}
          variablesV2={colorVariableActions.variablesV2 ?? null}
          variableActions={colorVariableActions.variableActions ?? null}
          revealed={revealed("variables")}
          onReveal={() => reveal("variables")}
        />
      ) : null}
      {show("styles") ? (
        <StyleSection
          object={object}
          styles={styleActions.styles ?? null}
          styleActions={styleActions.actions ?? null}
          revealed={revealed("styles")}
        />
      ) : null}
      {eligible.effects ? (
        <LayerEffectsSection
          addPickerOpen={current.effectsPicker}
          onAddPickerChange={setEffectsPicker}
          object={object}
          edit={edit}
          editAndCommit={editAndCommit}
          commitNow={commitNow}
          onMutate={onMutate}
          onCommit={onCommit}
          swapSide={swapSide}
          panelRef={panelRef}
          getBitmap={getBitmap}
          engine={engine}
        />
      ) : null}
      {!isWarpTool ? (
        <SelectionColorsSection selectedNodes={selectedNodes} engine={engine} resolveCanvas={resolveCanvas} />
      ) : null}
      {eligible.export ? (
        <ExportSection object={object} selectedNodes={selectedNodes} engine={engine} />
      ) : null}
      {showRepeatArray ? <ModifiersSection object={object} engine={engine} t={t} revealed={revealed("modifiers")} /> : null}
      </div>
      {searchEmpty ? (
        <p data-testid="properties-search-empty" role="status" className="px-1 py-3 text-[11px] text-neutral-500">
          {t("editor.props.noSearchResults")}
        </p>
      ) : null}
    </>
  );
}
PropertiesPanelSections.propTypes = {
  object: PropTypes.object.isRequired,
  sections: PropTypes.arrayOf(PropTypes.string),
  engine: PropTypes.object,
  resolveCanvas: PropTypes.func,
  parentLayout: PropTypes.object,
  parentIsFrame: PropTypes.bool,
  parentNode: PropTypes.object,
  isMainComponent: PropTypes.bool,
  colorVariableActions: PropTypes.object,
  styleActions: PropTypes.object,
  docSize: PropTypes.object,
  tool: PropTypes.string,
  isWarpTool: PropTypes.bool,
  puppetPins: PropTypes.array,
  puppetPinId: PropTypes.string,
  puppetRotation: PropTypes.number,
  onRotatePuppetPin: PropTypes.func,
  onMovePuppetPinDepth: PropTypes.func,
  onTogglePuppetPinFixed: PropTypes.func,
  /** True when the selection is the canvas background (no array target). */
  isBackground: PropTypes.bool,
  selectionCount: PropTypes.number,
  selectedNodes: PropTypes.array,
  onLayout: PropTypes.func,
  edit: PropTypes.func.isRequired,
  editAndCommit: PropTypes.func.isRequired,
  commitNow: PropTypes.func,
  transformActions: PropTypes.object,
  onRotate90: PropTypes.func,
  onMutate: PropTypes.func,
  onCommit: PropTypes.func,
  swapSide: PropTypes.bool,
  panelRef: PropTypes.object,
  getBitmap: PropTypes.func,
  mediaError: PropTypes.string,
  t: PropTypes.func.isRequired,
};
