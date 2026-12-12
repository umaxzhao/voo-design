import { wouldCreateCanvasCycle } from "../editor/canvas-instance-graph.js";
import { isContainerNode } from "../editor/scene_model.js";

/**
 * Expands only the collapsed groups that hide the current selection.
 *
 * The canvas can select a layer whose ancestors are collapsed in the Layers
 * tree, which leaves no visible row to highlight. Walking each selected
 * node's parent chain drops those ancestors from the collapsed set. The
 * group row that is itself the selection stays collapsed, and an unchanged
 * tree returns the same Map so a React effect can bail out.
 */
export function revealSelectionInTree(
  collapsedByCanvas,
  { objects = [], canvasId, selectedIds = [], selectedGroupId = null } = {},
) {
  if (!collapsedByCanvas || !canvasId || selectedIds.length === 0) {
    return collapsedByCanvas;
  }
  const collapsed = collapsedByCanvas.get(canvasId);
  if (!collapsed || collapsed.size === 0) return collapsedByCanvas;

  const byId = new Map(objects.map((node) => [node.id, node]));
  const hidden = new Set();
  for (const id of selectedIds) {
    let node = byId.get(id);
    const seen = new Set();
    while (node?.parentId && !seen.has(node.parentId)) {
      seen.add(node.parentId);
      if (node.parentId !== selectedGroupId) hidden.add(node.parentId);
      node = byId.get(node.parentId);
    }
  }

  let next = null;
  for (const id of hidden) {
    if (!collapsed.has(id)) continue;
    if (!next) next = new Set(collapsed);
    next.delete(id);
  }
  if (!next) return collapsedByCanvas;

  const map = new Map(collapsedByCanvas);
  map.set(canvasId, next);
  return map;
}

export function getTreeSelectionSignature({
  canvasId,
  selectedIds = [],
  isBackgroundSelected = false,
  activeLayerId = null,
}) {
  const selection = isBackgroundSelected
    ? "background"
    : selectedIds.length > 0
      ? [...selectedIds].sort().join(",")
      : activeLayerId || "none";
  return `${canvasId}:${selection}`;
}

/** Resolves row focus against the selection snapshot taken when the tree focused it. */
export function resolveCurrentTreeKey({
  focusedTreeKey,
  focusedSelectionKey,
  currentSelectionKey,
  fallbackTreeKey,
}) {
  if (focusedTreeKey && focusedSelectionKey === currentSelectionKey) {
    return focusedTreeKey;
  }
  return fallbackTreeKey || null;
}

/**
 * Whether a focused row control keeps the key for itself. Row buttons own
 * their activation keys (Enter/Space) and text entry owns every key;
 * navigation keys still belong to the tree listbox, so arrows, Home/End and
 * Delete keep working after clicking a layer row.
 */
export function controlOwnsListKey(target, key) {
  if (!target?.closest) return false;
  if (target.closest("input, textarea, select, [contenteditable]")) return true;
  return Boolean(target.closest("button")) && (key === "Enter" || key === " ");
}

/**
 * What a double-click on the body of a layer row does. A container row drills
 * into the group, matching a canvas double-click; every other row starts a
 * rename, matching its name button. The name button stops its own
 * double-click, so this only runs for the rest of the row.
 */
export function layerRowDoubleClickAction({
  node,
  onEnterGroup,
  onStartRename,
} = {}) {
  if (!node) return null;
  if (isContainerNode(node) && typeof onEnterGroup === "function") {
    onEnterGroup(node.id);
    return "enter-group";
  }
  if (typeof onStartRename === "function") {
    onStartRename(node.id);
    return "rename";
  }
  return null;
}

/** Returns the localized error key when an insert would create a canvas cycle. */
export function getCanvasInsertErrorKey(targetId, sourceId, resolveCanvas) {
  return wouldCreateCanvasCycle(targetId, sourceId, resolveCanvas)
    ? "editor.instance.cycleInsertBlocked"
    : null;
}

/**
 * Checks whether a group should be expanded in search.
 * When searching, if any descendant matches, the group is temporarily expanded.
 * Clearing search restores the user's persisted collapsedIds.
 */
export function isGroupExpandedInSearch(
  groupNode,
  collapsedIds,
  query,
  childrenMap,
  subtreeMatchesFn,
) {
  const normalizedQuery = (query || "").trim().toLowerCase();
  if (!normalizedQuery) {
    return !collapsedIds.has(groupNode.id);
  }
  const children = childrenMap.get(groupNode.id) ?? [];
  const hasMatchingDescendant = children.some((child) =>
    subtreeMatchesFn ? subtreeMatchesFn(child) : false,
  );
  if (hasMatchingDescendant) {
    return true;
  }
  return !collapsedIds.has(groupNode.id);
}

/**
 * Computes aria-activedescendant DOM id from the visible items list.
 * Only returns a DOM id if the item is currently visible in the DOM.
 */
export function computeActiveDescendantId(items = [], focusedKey = null) {
  if (!focusedKey || items.length === 0) return undefined;
  const match = items.find(
    (item) =>
      item.key === focusedKey ||
      item.domId === focusedKey ||
      item.layerId === focusedKey ||
      item.canvasId === focusedKey ||
      (item.isActiveCanvas && focusedKey.endsWith(`-${item.layerId}`)),
  );
  return match ? match.domId : undefined;
}

/**
 * Handles keyboard events on the unified tree listbox (ArrowUp/Down, Left/Right, Home/End, PageUp/Down, Enter, F2, Space, Delete).
 */
export function handleTreeNavigationKeyDown({
  key,
  shiftKey = false,
  metaKey = false,
  ctrlKey = false,
  altKey = false,
  isComposing = false,
  items = [],
  pageSize = 10,
  currentFocusedKey = null,
  anchorLayerId = null,
  activeCanvasId = null,
  selectionCount = 0,
  selectedLayerIds = [],
  callbacks = {},
}) {
  if (items.length === 0)
    return { handled: false, nextFocusedKey: currentFocusedKey };

  // An IME composition owns its keys: Enter confirms a candidate and Escape
  // cancels the composition, so neither may rename, unwind, or move focus
  // here. The wiring passes isComposingEvent(event), like the rename field.
  if (isComposing)
    return { handled: false, nextFocusedKey: currentFocusedKey };

  const currentIndex = items.findIndex(
    (item) =>
      item.key === currentFocusedKey ||
      item.domId === currentFocusedKey ||
      item.layerId === currentFocusedKey ||
      item.canvasId === currentFocusedKey ||
      (currentFocusedKey &&
        item.layerId &&
        currentFocusedKey.endsWith(`-${item.layerId}`)),
  );

  const currentItem = currentIndex >= 0 ? items[currentIndex] : null;

  /** Select the row a navigation key landed on. */
  const focusItem = (item) => {
    if (item.type === "canvas") callbacks.onSelectCanvas?.(item.canvasId);
    else if (item.type === "layer") callbacks.onSelectLayer?.(item.index);
    else if (item.type === "inactive-layer") callbacks.onSelectCanvasLayer?.(item.canvasId, item.layerId);
    else if (item.type === "background") callbacks.onSelectBackground?.();
    return { handled: true, nextFocusedKey: item.key };
  };

  if (key === "Escape") {
    // Escape unwinds a range/multi-selection back to the focused row, the
    // same one-step undo Figma applies in the layer tree. A single selection
    // stage handles canvas gestures. Only a layer row can be collapsed
    // onto: a canvas parent or the background row has no layer id, and
    // passing that missing id through selected a phantom id instead.
    if (
      selectionCount > 1 &&
      currentItem?.layerId != null &&
      callbacks.onSelectExactly
    ) {
      callbacks.onSelectExactly([currentItem.layerId]);
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    return { handled: false, nextFocusedKey: currentFocusedKey };
  }

  if (key === "Home" || key === "End") {
    if (shiftKey) {
      // Range selection only spans layers of the active canvas, so a shifted
      // jump goes to that edge instead of collapsing onto a canvas row.
      const selectable = items.filter(
        (item) => item.type === "layer" && item.canvasId === activeCanvasId,
      );
      if (callbacks.onSelectRange && anchorLayerId && selectable.length > 0) {
        const target =
          key === "Home" ? selectable[0] : selectable[selectable.length - 1];
        callbacks.onSelectRange(anchorLayerId, target.layerId);
        return { handled: true, nextFocusedKey: target.key };
      }
      return { handled: true, nextFocusedKey: currentFocusedKey };
    }
    return focusItem(key === "Home" ? items[0] : items[items.length - 1]);
  }

  if (key === "PageDown" || key === "PageUp") {
    // Same ownership as the arrow keys: ⌘/Ctrl variants belong to the
    // editor shortcut stage, not to tree navigation.
    if (metaKey || ctrlKey) {
      return { handled: false, nextFocusedKey: currentFocusedKey };
    }
    const step = key === "PageDown" ? pageSize : -pageSize;
    const nextIndex =
      currentIndex < 0
        ? step > 0
          ? 0
          : items.length - 1
        : Math.max(0, Math.min(items.length - 1, currentIndex + step));
    const nextItem = items[nextIndex];

    if (shiftKey) {
      // Shift range selection spans layers of the active canvas only, like
      // Shift+Arrow; a page jump that lands on a canvas or background row
      // keeps the selection where it is.
      const currentCanvas = currentItem?.canvasId || activeCanvasId;
      if (
        nextItem.type !== "layer" ||
        nextItem.canvasId !== currentCanvas ||
        nextItem.canvasId !== activeCanvasId
      ) {
        return { handled: true, nextFocusedKey: currentFocusedKey };
      }
      if (callbacks.onSelectRange && anchorLayerId) {
        callbacks.onSelectRange(anchorLayerId, nextItem.layerId);
      } else if (callbacks.onToggleSelect && nextItem.index != null) {
        callbacks.onToggleSelect(nextItem.index);
      }
      return { handled: true, nextFocusedKey: nextItem.key };
    }

    return focusItem(nextItem);
  }

  if (key === "ArrowDown" || key === "ArrowUp") {
    // ⌘/Ctrl+↑↓ reorders the stack in the editor shortcut stage; the tree
    // must not also move focus and selection for the same keydown.
    if (metaKey || ctrlKey) {
      return { handled: false, nextFocusedKey: currentFocusedKey };
    }
    const step = key === "ArrowDown" ? 1 : -1;
    const start =
      currentIndex < 0 ? (step === 1 ? -1 : items.length) : currentIndex;
    const nextIndex = start + step;

    if (nextIndex < 0 || nextIndex >= items.length) {
      return { handled: true, nextFocusedKey: currentFocusedKey };
    }

    const nextItem = items[nextIndex];

    if (shiftKey) {
      // Shift multi-select must NOT cross document boundaries
      // Can only multi-select layers within the currently active canvas
      const currentCanvas = currentItem?.canvasId || activeCanvasId;
      if (
        nextItem.type !== "layer" ||
        nextItem.canvasId !== currentCanvas ||
        nextItem.canvasId !== activeCanvasId
      ) {
        // Block multi-select from crossing canvas boundaries
        return { handled: true, nextFocusedKey: currentFocusedKey };
      }

      if (callbacks.onSelectRange && anchorLayerId) {
        callbacks.onSelectRange(anchorLayerId, nextItem.layerId);
      } else if (callbacks.onToggleSelect && nextItem.index != null) {
        callbacks.onToggleSelect(nextItem.index);
      }
      return { handled: true, nextFocusedKey: nextItem.key };
    }

    // Normal Arrow navigation
    return focusItem(nextItem);
  }

  if (key === "ArrowRight") {
    // ⌘/Ctrl+←→ belong to the editor shortcut stage, exactly like ⌘/Ctrl+↑↓:
    // the stage nudges the artwork for the modified chord, so the tree must
    // not also expand or descend for the same keydown.
    if (metaKey || ctrlKey)
      return { handled: false, nextFocusedKey: currentFocusedKey };
    if (!currentItem)
      return { handled: false, nextFocusedKey: currentFocusedKey };

    if (currentItem.type === "canvas") {
      if (!currentItem.isExpanded) {
        callbacks.onToggleCanvasCollapse?.(currentItem.canvasId);
        return { handled: true, nextFocusedKey: currentItem.key };
      }
      // If already expanded, move to first child
      if (
        currentIndex + 1 < items.length &&
        items[currentIndex + 1].canvasId === currentItem.canvasId
      ) {
        const nextItem = items[currentIndex + 1];
        if (nextItem.type === "layer")
          callbacks.onSelectLayer?.(nextItem.index);
        else if (nextItem.type === "inactive-layer")
          callbacks.onSelectCanvasLayer?.(nextItem.canvasId, nextItem.layerId);
        return { handled: true, nextFocusedKey: nextItem.key };
      }
    } else if (
      (currentItem.type === "layer" || currentItem.type === "inactive-layer") &&
      currentItem.isGroup
    ) {
      if (!currentItem.isExpanded) {
        callbacks.onToggleGroupCollapse?.(
          currentItem.layerId,
          currentItem.canvasId,
        );
        return { handled: true, nextFocusedKey: currentItem.key };
      }
      const nextItem = items[currentIndex + 1];
      if (
        nextItem?.canvasId === currentItem.canvasId &&
        nextItem.depth > currentItem.depth
      ) {
        if (nextItem.type === "layer")
          callbacks.onSelectLayer?.(nextItem.index);
        else if (nextItem.type === "inactive-layer") {
          callbacks.onSelectCanvasLayer?.(nextItem.canvasId, nextItem.layerId);
        }
        return { handled: true, nextFocusedKey: nextItem.key };
      }
    }
  }

  if (key === "ArrowLeft") {
    if (metaKey || ctrlKey)
      return { handled: false, nextFocusedKey: currentFocusedKey };
    if (!currentItem)
      return { handled: false, nextFocusedKey: currentFocusedKey };

    if (currentItem.type === "canvas") {
      if (currentItem.isExpanded) {
        callbacks.onToggleCanvasCollapse?.(currentItem.canvasId);
        return { handled: true, nextFocusedKey: currentItem.key };
      }
    } else if (
      currentItem.type === "layer" ||
      currentItem.type === "inactive-layer"
    ) {
      if (currentItem.isGroup && currentItem.isExpanded) {
        callbacks.onToggleGroupCollapse?.(
          currentItem.layerId,
          currentItem.canvasId,
        );
        return { handled: true, nextFocusedKey: currentItem.key };
      }
      if (currentItem.parentId) {
        // Move to parent group
        const parentGroup = items.find(
          (item) =>
            item.canvasId === currentItem.canvasId &&
            item.layerId === currentItem.parentId,
        );
        if (parentGroup) {
          if (parentGroup.type === "layer")
            callbacks.onSelectLayer?.(parentGroup.index);
          else
            callbacks.onSelectCanvasLayer?.(
              parentGroup.canvasId,
              parentGroup.layerId,
            );
          return { handled: true, nextFocusedKey: parentGroup.key };
        }
      }
      // Move to parent canvas
      const parentCanvas = items.find(
        (item) =>
          item.type === "canvas" && item.canvasId === currentItem.canvasId,
      );
      if (parentCanvas) {
        callbacks.onSelectCanvas?.(parentCanvas.canvasId);
        return { handled: true, nextFocusedKey: parentCanvas.key };
      }
    } else if (
      currentItem.type === "inactive-layer" ||
      currentItem.type === "background"
    ) {
      const parentCanvas = items.find(
        (item) =>
          item.type === "canvas" && item.canvasId === currentItem.canvasId,
      );
      if (parentCanvas) {
        callbacks.onSelectCanvas?.(parentCanvas.canvasId);
        return { handled: true, nextFocusedKey: parentCanvas.key };
      }
    }
  }

  if (key === "F2") {
    // F2 is the conventional rename key; only rows with an editable name
    // (layers of the active canvas) handle it.
    if (currentItem?.type === "layer" && callbacks.onStartRename) {
      callbacks.onStartRename(currentItem.layerId);
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    return { handled: false, nextFocusedKey: currentFocusedKey };
  }

  if (key === "Enter") {
    // ⌘/Ctrl/Alt+Enter belongs to the editor stage (ending a canvas edit);
    // the tree must not also rename the focused row for the same keydown.
    if (metaKey || ctrlKey || altKey) {
      return { handled: false, nextFocusedKey: currentFocusedKey };
    }
    if (!currentItem)
      return { handled: false, nextFocusedKey: currentFocusedKey };
    if (currentItem.type === "layer") {
      callbacks.onStartRename?.(currentItem.layerId);
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    if (currentItem.type === "canvas") {
      callbacks.onSelectCanvas?.(currentItem.canvasId);
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    if (currentItem.type === "inactive-layer") {
      callbacks.onSelectCanvasLayer?.(
        currentItem.canvasId,
        currentItem.layerId,
      );
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    if (currentItem.type === "background") {
      callbacks.onSelectBackground?.();
      return { handled: true, nextFocusedKey: currentItem.key };
    }
  }

  if (key === " ") {
    if (!currentItem)
      return { handled: false, nextFocusedKey: currentFocusedKey };
    if (currentItem.type === "canvas") {
      callbacks.onSelectCanvas?.(currentItem.canvasId);
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    if (currentItem.type === "layer") {
      callbacks.onSelectLayer?.(currentItem.index);
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    if (currentItem.type === "inactive-layer") {
      callbacks.onSelectCanvasLayer?.(
        currentItem.canvasId,
        currentItem.layerId,
      );
      return { handled: true, nextFocusedKey: currentItem.key };
    }
    if (currentItem.type === "background") {
      callbacks.onSelectBackground?.();
      return { handled: true, nextFocusedKey: currentItem.key };
    }
  }

  if (key === "Delete" || key === "Backspace") {
    // ⌘/Ctrl/Alt+Delete is the editor stage's fill chord; the tree deletes
    // only on the plain key so one keydown never fills *and* deletes.
    if (metaKey || ctrlKey || altKey) {
      return { handled: false, nextFocusedKey: currentFocusedKey };
    }
    if (currentItem?.type === "layer" && callbacks.onDeleteSelected) {
      callbacks.onDeleteSelected();
      return { handled: true, nextFocusedKey: currentFocusedKey };
    }
  }

  return { handled: false, nextFocusedKey: currentFocusedKey };
}
