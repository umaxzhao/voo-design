import { BACKGROUND_TREE_KEY } from "./editor_canvas_tree_items.js";
import { resolveCurrentTreeKey, computeActiveDescendantId, getTreeSelectionSignature, handleTreeNavigationKeyDown, controlOwnsListKey, revealSelectionInTree } from "./editor_canvas_tree_nav.js";
import { useEffect, useRef } from "react";
import { usePropertyCommit } from "./editor_properties/use_property_commit.js";
import {
  collectLayerRowNodeIds,
  groupArtworkIds,
  isFolderSelectionRow,
  isRowSelected,
} from "../editor/layer_selection.js";
import useLayerDrag from "./use_layer_drag.js";
import { restoreLayerListFocus } from "./editor_layer_focus.js";
import { isContainerNode, isGroupNode, isBooleanNode } from "../editor/scene_model.js";
import { isComposingEvent } from "../../shared/ime.js";

/** Context-menu size the floating menu is clamped to (see editor_layer_context_menu). */
const LAYER_MENU_WIDTH = 176;
const LAYER_MENU_HEIGHT = 132;

/**
 * The layer-row context menu state for a keyboard menu key, or null.
 * Shift+F10 is the Windows/Linux menu key; ContextMenu is the dedicated key.
 */
export function layerContextMenuForKey(
  event,
  { index, object, rect, viewportWidth, viewportHeight } = {},
) {
  const isMenuKey =
    event?.key === "ContextMenu" || (event?.key === "F10" && event?.shiftKey);
  if (!isMenuKey || !object || index < 0) return null;
  const width = viewportWidth ?? (typeof window === "undefined" ? 1440 : window.innerWidth);
  const height = viewportHeight ?? (typeof window === "undefined" ? 900 : window.innerHeight);
  return {
    x: Math.min(rect?.left ?? 8, width - LAYER_MENU_WIDTH),
    y: Math.min(rect?.bottom ?? 8, height - LAYER_MENU_HEIGHT),
    index,
    object,
  };
}

export default function useEditorLayerInteractions(model) {
  const {
    activeCanvasId,
    getSelectionKey,
    selectedIds,
    selectedGroupId,
    isBackgroundSelected,
    activeIndex,
    objects,
    focusedTreeKey,
    focusedSelectionKey,
    visibleTreeItems,
    listRef,
    activeObject,
    onMutate,
    onCommit,
    isolationGroupId,
    dragUnits,
    onMoveIntoGroup,
    onClipInto,
    onReorder,
    onMoveNodeToRoot,
    docIndexOf,
    onReorderGroup,
    setRenamingId,
    setContextMenu,
    cancelRenameRef,
    onRename,
    effectiveActiveCanvasId,
    setCollapsedGroupIdsByCanvas,
    focusTreeItem,
    childrenMap,
    rows,
    onSelectExactly,
    onToggleSelect,
    anchorIdRef,
    onSelectGroup,
    onSelect,
    onFocusCanvas,
    onSelectCanvasLayer,
    onSelectBackground,
    toggleCanvasCollapse,
    onDeleteSelected,
    onRemove,
    setFocusedTreeKey
  } = model;
  const effectiveCanvasId = activeCanvasId || "default";
  const currentSelectionKey = getSelectionKey(effectiveCanvasId);
  const fallbackTreeKey = selectedIds.length === 1 ? `layer-${effectiveCanvasId}-${selectedIds[0]}` : isBackgroundSelected ? BACKGROUND_TREE_KEY : activeIndex >= 0 ? `layer-${effectiveCanvasId}-${objects[activeIndex]?.id}` : activeCanvasId ? `canvas-${activeCanvasId}` : null;
  const currentTreeKey = resolveCurrentTreeKey({
    focusedTreeKey,
    focusedSelectionKey,
    currentSelectionKey,
    fallbackTreeKey
  });
  const listActiveDescendantDomId = computeActiveDescendantId(visibleTreeItems, currentTreeKey);
  // A canvas selection can land inside a collapsed group. Reveal it once per
  // selection change; collapsing a group afterwards must stay collapsed.
  const revealedSelectionRef = useRef("");
  useEffect(() => {
    const signature = `${effectiveCanvasId}:${selectedGroupId || ""}:${selectedIds.join(",")}`;
    if (signature === revealedSelectionRef.current) return;
    revealedSelectionRef.current = signature;
    if (selectedIds.length === 0) return;
    setCollapsedGroupIdsByCanvas?.(current =>
      revealSelectionInTree(current, {
        objects,
        canvasId: effectiveCanvasId,
        selectedIds,
        selectedGroupId,
      }),
    );
  }, [effectiveCanvasId, objects, selectedGroupId, selectedIds, setCollapsedGroupIdsByCanvas]);
  useEffect(() => {
    if (!listActiveDescendantDomId || typeof document === "undefined") return;
    const row = document.getElementById(listActiveDescendantDomId);
    if (row && listRef.current?.contains(row)) {
      row.scrollIntoView?.({
        block: "nearest"
      });
    }
  }, [listActiveDescendantDomId]);
  const {
    edit,
    editAndCommit,
    commitNow
  } = usePropertyCommit({
    onMutate: patch => activeObject && onMutate?.(activeObject.id, patch),
    onCommit
  });
  const blendModeLabelKey = mode => `editor.blend.${mode.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`;

  /** Whether a row paints as selected; see layer_selection.js for the rule. */
  const rowSelectedOf = node => isRowSelected(objects, node, {
    selectedIds,
    selectedGroupId,
    activeIndex,
    isBackgroundSelected,
    isolationGroupId
  });
  const {
    dragId,
    slot,
    dragScope,
    dragParentId,
    overId,
    beginRowDrag
  } = useLayerDrag({
    listRef,
    nodes: dragUnits,
    objects,
    selectedIds,
    selectedGroupId,
    onDrop: (id, target, clipIntoId, scope, ids = [id]) => {
      const dragged = objects.find(object => object.id === id);
      if (clipIntoId) {
        // Dropped on a row: a folder takes the layer in as a member, any
        // other layer clips it (Photoshop's two drag gestures, told apart by
        // the drop target). Re-dropping a member onto its own folder is a
        // no-op so the tree is never broken.
        const targetNode = objects.find(object => object.id === clipIntoId);
        if (targetNode && isContainerNode(targetNode)) {
          onMoveIntoGroup?.(ids.length > 1 ? ids : id, clipIntoId);
        } else {
          if (dragged?.parentId === clipIntoId) return;
          onClipInto?.(id, clipIntoId);
        }
        return;
      }
      // A group member dropped on a root slot leaves its folder: the hook
      // passes the root-plane index straight through.
      if (dragged?.parentId && scope === "siblings") {
        const siblings = objects.filter(object => object.parentId === dragged.parentId);
        const movingIds = ids.filter(candidateId => objects.find(o => o.id === candidateId)?.parentId === dragged.parentId);
        const activeIds = movingIds.length > 0 && movingIds.includes(id) ? movingIds : [id];
        const movingSet = new Set(activeIds);
        const siblingsWithoutMoving = siblings.filter(object => !movingSet.has(object.id));
        const siblingTarget = siblingsWithoutMoving[target];
        const targetNode = siblingTarget ?? siblingsWithoutMoving.at(-1);
        if (targetNode) {
          const docTarget = docIndexOf.get(targetNode.id);
          if (docTarget !== undefined && docTarget >= 0) {
            onReorder?.(activeIds.length > 1 ? activeIds : id, docTarget, id);
          }
        }
        return;
      }
      if (dragged?.parentId) {
        onMoveNodeToRoot?.(ids.length > 1 ? ids : id, target);
        return;
      }
      const unit = dragUnits[target];
      const docTarget = unit ? docIndexOf.get(unit.id) : 0;
      if (ids.length > 1) {
        onReorder?.(ids, docTarget, id);
      } else if (isGroupNode(dragged) || isBooleanNode(dragged)) {
        onReorderGroup?.(id, docTarget);
      } else {
        onReorder?.(id, docTarget, id);
      }
    }
  });

  /** Enter/blur commits, Escape cancels; empty input clears the rename. */
  const commitRename = (index, raw) => {
    setRenamingId(null);
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false;
      return;
    }
    const trimmed = raw.trim().slice(0, 128);
    onRename?.(index, trimmed || null);
    requestAnimationFrame(() => {
      // The user may have clicked another field while the rename committed.
      // Do not pull focus back from it.
      restoreLayerListFocus(listRef);
    });
  };
  const toggleCollapsed = (id, canvasId = effectiveActiveCanvasId) => {
    setCollapsedGroupIdsByCanvas(current => {
      const next = new Map(current);
      const groupIds = new Set(next.get(canvasId) ?? []);
      if (groupIds.has(id)) groupIds.delete(id);else groupIds.add(id);
      next.set(canvasId, groupIds);
      return next;
    });
  };
  const toggleGroupCollapse = (groupId, canvasId = effectiveActiveCanvasId) => {
    toggleCollapsed(groupId, canvasId);
    focusTreeItem(canvasId === effectiveActiveCanvasId ? `layer-${canvasId}-${groupId}` : `inactive-layer-${canvasId}-${groupId}`);
  };
  const collectNodeIds = rowList => collectLayerRowNodeIds(objects, rowList);
  const selectRangeBetween = (anchorId, targetId) => {
    const anchorRowIdx = anchorId ? rows.findIndex(r => r.node.id === anchorId) : -1;
    const targetRowIdx = rows.findIndex(r => r.node.id === targetId);
    if (anchorRowIdx >= 0 && targetRowIdx >= 0) {
      const start = Math.min(anchorRowIdx, targetRowIdx);
      const end = Math.max(anchorRowIdx, targetRowIdx);
      const rangeRows = rows.slice(start, end + 1);
      const ids = collectNodeIds(rangeRows);
      if (onSelectExactly) {
        onSelectExactly(ids);
      } else {
        for (const r of rangeRows) {
          onToggleSelect?.(r.index);
        }
      }
      return true;
    }
    return false;
  };
  const pickRow = (node, index, event) => {
    const rowKey = `layer-${effectiveActiveCanvasId}-${node.id}`;
    const exclusivePick = !event.shiftKey && !event.metaKey && !event.ctrlKey;
    const isFolder = isFolderSelectionRow(node);
    focusTreeItem(rowKey, exclusivePick ? isFolder ? getTreeSelectionSignature({
      canvasId: effectiveActiveCanvasId,
      selectedIds: groupArtworkIds(objects, node.id)
    }) : getTreeSelectionSignature({
      canvasId: effectiveActiveCanvasId,
      selectedIds: [node.id]
    }) : getSelectionKey());
    if (isFolder && exclusivePick) {
      anchorIdRef.current = node.id;
      onSelectGroup?.(node.id);
      return;
    }
    if (event.shiftKey) {
      const anchorId = anchorIdRef.current || (selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null) || (activeIndex >= 0 ? objects[activeIndex]?.id : null);
      if (selectRangeBetween(anchorId, node.id)) {
        return;
      }
    }
    anchorIdRef.current = node.id;
    if (event.metaKey || event.ctrlKey) {
      onToggleSelect?.(index);
    } else {
      onSelect(index);
    }
  };
  const handleListKeyDown = event => {
    // Keyboard menu key: the row itself may hold focus (its name button), so
    // this runs before the "row controls own the key" guard below.
    const menuKey =
      event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
    if (
      menuKey &&
      !event.target.closest?.("input, textarea, select, [contenteditable]") &&
      (event.target === listRef.current || listRef.current?.contains(event.target))
    ) {
      const rowEl = event.target.closest?.("[data-layer-row-id]");
      const activeDescendant = listRef.current?.getAttribute("aria-activedescendant") ?? "";
      const layerId =
        rowEl?.dataset.layerRowId ??
        (activeDescendant.startsWith("layer-row-")
          ? activeDescendant.slice("layer-row-".length)
          : null);
      const menuObject = layerId
        ? objects.find(node => node.id === layerId)
        : activeObject;
      const menu = layerContextMenuForKey(event, {
        index: menuObject ? objects.indexOf(menuObject) : -1,
        object: menuObject,
        rect: (rowEl ?? (layerId ? document.getElementById(`layer-row-${layerId}`) : null))?.getBoundingClientRect(),
      });
      if (menu) {
        event.preventDefault();
        setContextMenu(menu);
        return;
      }
    }
    // Row controls own Enter/Space and text entry owns every key; navigation
    // keys fall through so the tree keeps moving after a row click.
    if (controlOwnsListKey(event.target, event.key)) {
      return;
    }
    if (event.target !== listRef.current && !listRef.current?.contains(event.target)) {
      return;
    }
    if (visibleTreeItems.length === 0) return;
    const res = handleTreeNavigationKeyDown({
      key: event.key,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      isComposing: isComposingEvent(event),
      items: visibleTreeItems,
      currentFocusedKey: currentTreeKey,
      anchorLayerId: anchorIdRef.current || (selectedIds.length > 0 ? selectedIds[0] : null) || (activeIndex >= 0 ? objects[activeIndex]?.id : null),
      activeCanvasId,
      selectionCount: selectedIds.length,
      selectedLayerIds: selectedIds,
      callbacks: {
        onSelectCanvas: canvasId => {
          focusTreeItem(`canvas-${canvasId}`, `${canvasId}:background`);
          onFocusCanvas?.(canvasId);
        },
        onSelectLayer: index => {
          const row = visibleTreeItems.find(item => item.index === index && item.isActiveCanvas);
          const layer = objects[index];
          if (layer && isFolderSelectionRow(layer) && onSelectGroup) {
            if (row) {
              anchorIdRef.current = row.layerId;
              focusTreeItem(row.key, getTreeSelectionSignature({
                canvasId: effectiveCanvasId,
                selectedIds: groupArtworkIds(objects, layer.id),
              }));
            }
            onSelectGroup(layer.id);
            return;
          }
          if (row) {
            anchorIdRef.current = row.layerId;
            focusTreeItem(row.key, `${effectiveCanvasId}:${row.layerId}`);
          }
          onSelect(index);
        },
        onSelectCanvasLayer: (canvasId, layerId) => {
          focusTreeItem(`inactive-layer-${canvasId}-${layerId}`, `${canvasId}:${layerId}`);
          onSelectCanvasLayer?.(canvasId, layerId);
        },
        onSelectBackground: () => {
          focusTreeItem(BACKGROUND_TREE_KEY, `${effectiveCanvasId}:background`);
          onSelectBackground?.();
        },
        onSelectRange: (anchorId, targetId) => {
          selectRangeBetween(anchorId, targetId);
        },
        onSelectExactly: ids => {
          onSelectExactly?.(ids);
          anchorIdRef.current = ids[0] ?? null;
        },
        onToggleSelect: index => {
          onToggleSelect?.(index);
        },
        onToggleCanvasCollapse: canvasId => {
          toggleCanvasCollapse(canvasId);
        },
        onToggleGroupCollapse: (nodeId, canvasId) => {
          toggleGroupCollapse(nodeId, canvasId);
        },
        onStartRename: layerId => {
          cancelRenameRef.current = false;
          setRenamingId(layerId);
        },
        onDeleteSelected: () => {
          if (onDeleteSelected) onDeleteSelected();else if (activeIndex >= 0) onRemove(activeIndex);
        }
      }
    });
    if (res.handled) {
      event.preventDefault();
      // The key may have started on a row control; hand focus back to the
      // listbox so aria-activedescendant keeps tracking the moved row.
      if (event.target !== listRef.current) listRef.current?.focus?.({ preventScroll: true });
      if (res.nextFocusedKey) {
        setFocusedTreeKey(res.nextFocusedKey);
      }
    }
  };
  return {
    effectiveCanvasId,
    currentSelectionKey,
    fallbackTreeKey,
    currentTreeKey,
    listActiveDescendantDomId,
    edit,
    editAndCommit,
    commitNow,
    blendModeLabelKey,
    rowSelectedOf,
    dragId,
    slot,
    dragScope,
    dragParentId,
    overId,
    beginRowDrag,
    commitRename,
    toggleCollapsed,
    toggleGroupCollapse,
    collectNodeIds,
    selectRangeBetween,
    pickRow,
    handleListKeyDown
  };
}
