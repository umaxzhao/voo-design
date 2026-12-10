import { useId, useRef } from "react";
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
  useModalFocus({ open, dialogRef, onClose: onCancel });
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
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
    </div>
  );
}
