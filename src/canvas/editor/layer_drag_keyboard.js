/**
 * Keyboard ownership while a layer row is being dragged.
 *
 * The Layers panel starts its drag from a pointerdown, so its own window
 * keydown listener is registered long after the editor's capture shortcut
 * listener and never sees Escape first. Marking the list for the length of
 * the drag lets the shortcut stage stand down for that key instead:
 * cancelling a drag must keep the selection the drag started from.
 */

/** Attribute the Layers list carries while a drag session is live. */
export const LAYER_DRAG_ACTIVE_ATTR = "data-layer-drag-active";
export const LAYER_DRAG_ACTIVE_SELECTOR = `[${LAYER_DRAG_ACTIVE_ATTR}]`;

/**
 * Mark or clear the layers list for a live drag session.
 *
 * @returns {boolean} true when a list was there to mark.
 */
export function setLayerDragActive(list, active) {
  if (!list) return false;
  if (active) list.setAttribute?.(LAYER_DRAG_ACTIVE_ATTR, "");
  else list.removeAttribute?.(LAYER_DRAG_ACTIVE_ATTR);
  return true;
}

/** Escape belongs to a live drag, not to the editor's selection unwind. */
export function layerDragOwnsEscape(event) {
  if (event?.key !== "Escape") return false;
  return Boolean(event.target?.closest?.(LAYER_DRAG_ACTIVE_SELECTOR));
}
