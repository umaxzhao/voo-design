import { isBooleanNode, isGroupNode } from "../editor/scene_model.js";
import { IconChevronRight, IconChevronDown, IconEye, IconEyeOff, IconClipMask } from "../icons.jsx";
import EditorLayerThumbnail from "./editor_layer_thumbnail.jsx";
import EditorLayerName from "./editor_layer_name.jsx";
import EditorLayerLocks from "./editor_layer_locks.jsx";
import EditorLayerSublists from "./editor_layer_sublists.jsx";
import { layerIndentPx } from "./editor_layer_indent.js";
import { layerRowDoubleClickAction } from "./editor_canvas_tree_nav.js";
import { layerPanelModelType } from "./editor_layers_contract.js";
import { layerRowType } from "./editor_layers_contract.js";
import EditorTooltip from "./editor_tooltip.jsx";
export default function EditorLayerRow({
  model,
  row
}) {
  const {
    rowSelectedOf,
    resolveCanvas,
    collapsedIds,
    draggedChip,
    hoveredRowId,
    setHoveredRowId,
    setContextMenu,
    transferKind,
    setDraggedChip,
    overId,
    dragId,
    slot,
    dragScope = "root",
    dragParentId = null,
    beginRowDrag,
    childrenMap,
    dragUnits,
    toggleGroupCollapse,
    activeCanvasId,
    t,
    onToggle,
    pickRow,
    onSelect,
    onEnterGroup,
    setRenamingId,
    cancelRenameRef
  } = model;
  const {
    node: object,
    index,
    depth,
    position
  } = row;
  const rowSelected = rowSelectedOf(object);
  const isBoolean = isBooleanNode(object);
  const grouped = isGroupNode(object) || isBoolean;
  const instanceSourceDoc = object.kind === "canvasInstance" ? resolveCanvas?.(object.sourceCanvasId) : null;
  const instanceExpandable = Boolean(instanceSourceDoc?.nodes?.length);
  const expandable = grouped || instanceExpandable;
  const collapsed = expandable && collapsedIds.has(object.id);
  // Top-level rows and group members both drag; a clip-only member
  // (indented under its base but not parented) stays put.
  const draggable = !object.locked && (depth === 0 || Boolean(object.parentId));
  const isDropTarget = Boolean(draggedChip && draggedChip.sourceNodeId !== object.id && !isGroupNode(object) && !isBoolean && hoveredRowId === object.id);
  return <>
    <div
      role="treeitem"
      id={`layer-row-${object.id}`}
      aria-selected={rowSelected}
      aria-label={object.name || undefined}
      {...draggable ? {
        "data-layer-row": true,
        "aria-keyshortcuts": "Meta+BracketRight Meta+BracketLeft Control+BracketRight Control+BracketLeft",
        "data-layer-row-id": object.id,
        "data-layer-row-position": position,
        "data-layer-parent-id": object.parentId ?? ""
      } : null}
      // Hover is consumed only by isDropTarget,
      // which also requires an active drag, so
      // tracking it while idle re-rendered every
      // row for no visible effect. Gate on the
      // drag so drop targeting still follows the
      // pointer once a chip is in flight.
      onMouseEnter={() => {
        if (draggedChip) setHoveredRowId(object.id);
      }}
      onMouseLeave={() => {
        if (draggedChip) setHoveredRowId(curr => curr === object.id ? null : curr);
      }}
      onContextMenu={event => {
        event.preventDefault();
        event.stopPropagation();
        // Figma selects the row you right-click when it is not already part
        // of the selection; a multi-selection keeps its members.
        if (!rowSelected) onSelect?.(index);
        setContextMenu({
          x: Math.min(event.clientX, window.innerWidth - 176),
          y: Math.min(event.clientY, window.innerHeight - 132),
          index,
          object
        });
      }}
      onDragOver={e => {
        if (draggedChip && draggedChip.sourceNodeId !== object.id && !isGroupNode(object) && !isBoolean) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={e => {
        if (draggedChip && draggedChip.sourceNodeId !== object.id && !isGroupNode(object) && !isBoolean) {
          e.preventDefault();
          e.stopPropagation();
          transferKind(draggedChip.sourceNodeId, object.id, draggedChip.kind, draggedChip.isEffect);
          setDraggedChip(null);
        }
      }}
      className={`relative rounded-xl transition-colors ${isDropTarget ? "bg-emerald-500/10 ring-1 ring-emerald-400" : ""}`}
    >
      {!overId && dragId && slot === position && position >= 0 && (dragScope === "siblings" ? depth > 0 && object.parentId === dragParentId : depth === 0) ? <div
        data-testid={`layer-drop-line-${object.id}`}
        className="pointer-events-none absolute -top-[2px] left-1 right-1 z-20 h-[2px] rounded-full bg-[#a7ffd4]"
      /> : null}
      <div
        onPointerDown={draggable ? event => beginRowDrag(event, {
          node: object,
          position,
          isChild: depth > 0,
          parentId: object.parentId ?? null,
          siblingNodes: depth > 0 ? childrenMap.get(object.parentId) ?? [] : dragUnits,
          range: depth > 0 ? {
            min: 0,
            max: dragUnits.length
          } : undefined
        }) : undefined}
        onClick={(event) => {
          // The row body is a selection target too, not just its name and
          // thumbnail. Buttons (eye, lock, rename) own their own clicks.
          if (event.target.closest?.("button, input, textarea, select, [data-no-drag]")) return;
          pickRow?.(object, index, event);
        }}
        onDoubleClick={(event) => {
          // The name button renames (or opens an instance) on its own and
          // stops the event; here the row body drills into a container or
          // starts a rename for a plain layer.
          if (event.target.closest?.("button, input, textarea, select, [data-no-drag]")) return;
          const action = layerRowDoubleClickAction({
            node: object,
            onEnterGroup,
            onStartRename: (id) => {
              cancelRenameRef.current = false;
              setRenamingId(id);
            }
          });
          if (!action) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className={`group/layer relative flex h-8 select-none items-center gap-1.5 overflow-visible rounded-lg py-1 transition-colors ${dragId === object.id ? "opacity-40 " : ""}${
        overId === object.id ? "bg-[#a7ffd4]/15 text-neutral-100" : rowSelected ? "bg-neutral-800 text-neutral-100 shadow-[inset_2px_0_0_#a7ffd4]" : "bg-transparent text-neutral-300 hover:bg-white/[0.06]"} ${draggable ? (dragId ? "touch-none " : "touch-pan-y ") + "cursor-default" : ""}`}
        style={{
          paddingLeft: layerIndentPx(depth),
          paddingRight: 8
        }}
      >
        {depth > 0 && <span data-ui-guide="hierarchy"
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 border-l border-white/10"
          style={{
            left: layerIndentPx(depth - 1)
          }}
        />}
        {expandable ? <button
          type="button"
          tabIndex={-1}
          data-no-drag
          onMouseDown={event => event.preventDefault()}
          onClick={() => toggleGroupCollapse(object.id, activeCanvasId)}
          aria-label={collapsed ? t("editor.layer.expandGroup") : t("editor.layer.collapseGroup")}
          aria-expanded={!collapsed}
          className="-mx-1.5 -my-1 flex h-7 w-6 shrink-0 items-center justify-center text-neutral-400 transition-colors hover:text-neutral-100"
        >
          {collapsed ? <IconChevronRight
            size={12}
            className="translate-x-0.5"
          /> : <IconChevronDown
            size={12}
            className="translate-x-0.5"
          />}
        </button> : <span
          className="w-3 shrink-0"
          aria-hidden="true"
        />}
        <EditorLayerThumbnail
          model={model}
          row={row}
        />
        <EditorLayerName
          model={model}
          row={row}
        />
        <EditorTooltip title={t(object.visible ? "editor.hide" : "editor.show")} className="shrink-0">
          <button
            type="button"
            data-no-drag
            onClick={() => onToggle(index)}
            aria-label={t(object.visible ? "editor.hide" : "editor.show")}
            title={t(object.visible ? "editor.hide" : "editor.show")}
            className={`-mx-1 flex h-7 w-6 shrink-0 items-center justify-center text-neutral-400 transition-colors hover:text-neutral-100 disabled:cursor-default disabled:opacity-35 ${object.visible && !rowSelected ? "invisible group-hover/layer:visible" : "visible"}`}
          >
            {object.visible ? (
              <IconEye
                size={13}
                className={`transition-opacity ${rowSelected ? "opacity-100" : "opacity-0 group-hover/layer:opacity-100"}`}
              />
            ) : (
              <IconEyeOff
                size={13}
                className="text-neutral-400 opacity-85 group-hover/layer:opacity-100"
              />
            )}
          </button>
        </EditorTooltip>
        {/* Lock buttons cluster: For group nodes, only show the master lock;
         For ordinary layers, master lock is visible on layer hover, and the 3 granular locks
         (transparency, pixels, position) fly out in an absolute floating toolbar without shifting the row layout. */}
        <EditorLayerLocks
          model={model}
          row={row}
        />
        {object.clipTo ? <span
          className="shrink-0 text-neutral-500"
          title={t("editor.layer.clipped")}
          aria-label={t("editor.layer.clipped")}
        >
          <IconClipMask
            size={11}
          />
        </span> : null}
      </div>
      {!overId && dragId && slot === dragUnits.length && position === dragUnits.length - 1 ? <div
        className="pointer-events-none absolute -bottom-[3px] left-1 right-1 z-20 h-[2px] rounded-full bg-[#a7ffd4]"
      /> : null}
    </div>
    <EditorLayerSublists
      model={model}
      row={row}
    />
  </>;
}
if (import.meta.env.DEV) {
EditorLayerRow.propTypes = {
  model: layerPanelModelType.isRequired,
  row: layerRowType.isRequired
};
}
