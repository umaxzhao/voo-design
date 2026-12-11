import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "../use_modal_focus.js";

/** Shared confirmation dialog with a focus trap and Escape-to-cancel. */
export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  testId = "confirm-dialog",
}) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const overlayRef = useRef(null);
  const returnFocusRef = useRef(null);
  // Capture during render, before any effect moves focus into the dialog.
  if (open && !returnFocusRef.current) returnFocusRef.current = document.activeElement;
  useModalFocus({ open, dialogRef, onClose: onCancel });
  useEffect(() => {
    if (!open) return undefined;
    const overlay = overlayRef.current;
    const saved = [...document.body.children]
      .filter((child) => child !== overlay)
      .map((el) => ({ el, inert: el.inert, ariaHidden: el.getAttribute("aria-hidden") }));
    for (const { el } of saved) {
      el.inert = true;
      el.setAttribute("aria-hidden", "true");
    }
    return () => {
      for (const { el, inert, ariaHidden } of saved) {
        el.inert = inert;
        if (ariaHidden === null) el.removeAttribute("aria-hidden");
        else el.setAttribute("aria-hidden", ariaHidden);
      }
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target?.isConnected) requestAnimationFrame(() => target.focus?.({ preventScroll: true }));
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        className="w-full max-w-sm space-y-4 rounded-3xl bg-neutral-900 p-5 shadow-panel"
      >
        <h3 id={titleId} className="text-xs font-semibold text-white">{title}</h3>
        <p className="text-xs text-neutral-400">{body}</p>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            data-testid={`${testId}-cancel`}
            onClick={onCancel}
            className="cursor-pointer rounded-xl px-3 py-1.5 text-xs text-neutral-400 hover:bg-neutral-800 hover:text-white"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-testid={`${testId}-confirm`}
            onClick={onConfirm}
            className="cursor-pointer rounded-xl bg-neutral-800 px-3.5 py-1.5 text-xs font-semibold text-neutral-200 hover:bg-neutral-700"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
