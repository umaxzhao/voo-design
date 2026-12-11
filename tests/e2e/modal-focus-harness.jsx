import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useModalFocus } from "../../src/canvas/components/use_modal_focus.js";

function DemoDialog({ open, onClose }) {
  const dialogRef = useRef(null);
  useModalFocus({ open, dialogRef, onClose });
  if (!open) return null;
  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Demo dialog"
      data-testid="modal-focus-demo"
    >
      <button type="button" data-testid="modal-focus-first">
        First
      </button>
      <button type="button" data-testid="modal-focus-second">
        Second
      </button>
    </div>
  );
}

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <div id="modal-focus-harness">
      <button type="button" data-testid="modal-focus-opener" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      <DemoDialog open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

/** Small real-DOM surface for the shared modal focus hook. */
export function mountModalFocusHarness() {
  const element = document.createElement("div");
  element.id = "modal-focus-mount";
  element.style.cssText = "position:fixed;inset:0;z-index:9999;background:#0a0a0a;padding:16px;";
  document.body.append(element);
  const root = createRoot(element);
  root.render(<Harness />);
  return {
    close() {
      root.unmount();
      element.remove();
    },
  };
}
