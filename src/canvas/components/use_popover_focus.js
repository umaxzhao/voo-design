import { useEffect, useRef } from "react";

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Follow aria-controls so a portalled select/menu still belongs to the popover. */
function popoverSurfaces(root) {
  const surfaces = [root];
  for (let index = 0; index < surfaces.length; index += 1) {
    for (const trigger of surfaces[index].querySelectorAll(
      '[aria-controls][aria-expanded="true"]',
    )) {
      for (const id of trigger.getAttribute("aria-controls").split(/\s+/)) {
        const panel = document.getElementById(id);
        if (panel && !surfaces.includes(panel)) surfaces.push(panel);
      }
    }
  }
  return surfaces;
}

/**
 * Focus boundary for non-modal popovers and panels.
 *
 * Unlike useModalFocus this does not inert or police the rest of the page: it
 * only wraps Tab inside the open surface (and its portalled selects), closes
 * on Escape and returns focus to the opener when the surface unmounts. Menus
 * keep owning their arrow keys.
 */
export function usePopoverFocus({
  open,
  surfaceRef,
  onClose,
  initialFocus,
  returnFocusRef,
  shouldCloseOnEscape,
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const escapeRef = useRef(shouldCloseOnEscape);
  escapeRef.current = shouldCloseOnEscape;

  useEffect(() => {
    const root = surfaceRef.current;
    if (!open || !root) return undefined;
    const opener = returnFocusRef?.current ?? document.activeElement;
    const focusables = () =>
      [
        ...new Set(
          popoverSurfaces(root).flatMap((surface) => [...surface.querySelectorAll(FOCUSABLE)]),
        ),
      ].filter(
        (element) =>
          element.getClientRects().length && !element.closest('[inert], [aria-hidden="true"]'),
      );
    const owns = (target) => popoverSurfaces(root).some((surface) => surface.contains(target));
    const focusFirst = () => {
      const preferred = initialFocus ? root.querySelector(initialFocus) : null;
      (preferred || focusables()[0] || root).focus({ preventScroll: true });
    };
    const handleKey = (event) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        if (escapeRef.current && !escapeRef.current(event)) return;
        event.preventDefault();
        event.stopPropagation();
        closeRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = focusables();
      if (!elements.length) {
        event.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !owns(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !owns(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    focusFirst();
    document.addEventListener("keydown", handleKey, true);
    return () => {
      document.removeEventListener("keydown", handleKey, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, surfaceRef, initialFocus, returnFocusRef]);
}
