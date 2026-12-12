export function focusMenuItem(item) {
  item?.focus({ preventScroll: true });
  item?.scrollIntoView?.({ block: "nearest", inline: "nearest", container: "nearest" });
}

/** Keep arrow keys inside a menu instead of moving the selected canvas node. */
export function moveEditorMenuFocus(event, menu, selector = '[role^="menuitem"]:not(:disabled)') {
  if (!menu?.contains(event.target) || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return false;
  const items = [...menu.querySelectorAll(selector)]
    .filter((item) => item.getClientRects().length && item.getAttribute("aria-disabled") !== "true");
  if (!items.length) return false;
  event.preventDefault();
  event.stopPropagation();
  const current = items.indexOf(menu.ownerDocument.activeElement);
  // Nothing focused in the menu (focus was lost or sat on a filtered entry):
  // ↓ enters at the top, ↑ at the bottom.
  const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
    : current < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1)
    : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
  focusMenuItem(items[next]);
  return true;
}

/** Escape closes a menu and hands focus back to the control that opened it. */
export function closeMenuOnEscape(event, { onClose, returnFocusTo } = {}) {
  if (event?.key !== "Escape") return false;
  event.preventDefault();
  event.stopPropagation();
  onClose?.();
  returnFocusTo?.focus?.({ preventScroll: true });
  return true;
}

/**
 * Tab closes a menu and hands focus back to the control that opened it, so
 * the browser's own Tab move continues from the invoker (FlatSelect's
 * pattern) instead of walking through the menu items and leaving the menu
 * open behind the user's focus. Unlike Escape the key is not prevented:
 * the move is the point.
 */
export function closeMenuOnTab(event, { onClose, returnFocusTo } = {}) {
  if (event?.key !== "Tab") return false;
  onClose?.();
  returnFocusTo?.focus?.({ preventScroll: true });
  return true;
}
