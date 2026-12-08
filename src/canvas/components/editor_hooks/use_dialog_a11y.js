import { useEffect, useRef } from "react";

/** Elements a dialog may hold focus on, in DOM order. */
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function focusableWithin(root) {
  if (!root) return [];
  return [...root.querySelectorAll(FOCUSABLE)].filter(
    (element) =>
      element.getClientRects().length > 0 &&
      element.getAttribute("aria-hidden") !== "true",
  );
}

/**
 * Keyboard and screen-reader behaviour for a panel or drawer that opens over
 * the editor:
 *
 * - focus moves into it on open (the given element, else its first control);
 * - Tab and Shift+Tab cycle inside it;
 * - Escape closes it;
 * - focus returns to whatever was focused before it opened.
 *
 * The caller owns the dialog markup and its aria attributes; this only moves
 * focus. A pointer can still reach the canvas outside a non-modal panel, so
 * the trap is a keyboard aid, not `aria-modal` inertness.
 */
export function useDialogA11y({
  dialogRef,
  onClose,
  initialFocusRef = null,
  closeOnEscape = true,
  active = true,
  /** The control to focus on close when the original trigger was replaced. */
  returnFocusSelector = null,
}) {
  const previousFocus = useRef(null);
  // Callbacks change identity every render; keeping the latest in a ref stops
  // the effect from tearing down (and restoring focus) mid-open.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return undefined;
    const dialog = dialogRef?.current;
    if (!dialog) return undefined;
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const target =
      initialFocusRef?.current ?? focusableWithin(dialog)[0] ?? dialog;
    target?.focus?.({ preventScroll: true });

    const onKeyDown = (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape" && closeOnEscape) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableWithin(dialog);
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus?.({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      const inside = dialog.contains(current);
      if (event.shiftKey && (current === first || current === dialog || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      let back = previousFocus.current;
      previousFocus.current = null;
      // The trigger may be re-rendered into a new element while the dialog is
      // open (the comments entry is a portal), and the replacement can mount
      // after this cleanup. Restore on the next frame, falling back to the
      // current control with the same test id, instead of dropping focus.
      requestAnimationFrame(() => {
        let target = returnFocusSelector
          ? document.querySelector(returnFocusSelector)
          : back;
        if (target && !document.contains(target)) {
          const testId = target.dataset?.testid;
          target = testId
            ? document.querySelector(`[data-testid="${testId.replace(/"/g, '\\"')}"]`)
            : null;
        }
        if (target && document.contains(target)) target.focus?.({ preventScroll: true });
      });
    };
  }, [active, dialogRef, initialFocusRef, closeOnEscape, returnFocusSelector]);
}
