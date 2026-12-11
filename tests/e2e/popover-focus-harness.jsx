import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { usePopoverFocus } from "../../src/canvas/components/use_popover_focus.js";

function DemoPopover({ open, onClose }) {
  const surfaceRef = useRef(null);
  usePopoverFocus({ open, surfaceRef, onClose });
  if (!open) return null;
  return (
    <div
      ref={surfaceRef}
      role="dialog"
      aria-label="Demo popover"
      data-testid="popover-focus-demo"
    >
      <button type="button" data-testid="popover-focus-first">
        First
      </button>
      <button type="button" data-testid="popover-focus-second">
        Second
      </button>
    </div>
  );
}

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <div id="popover-focus-harness">
      <button type="button" data-testid="popover-focus-opener" onClick={() => setOpen(true)}>
        Open popover
      </button>
      <button type="button" data-testid="popover-focus-after">
        After
      </button>
      <DemoPopover open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

/** Real-DOM surface for the shared non-modal popover focus boundary. */
export function mountPopoverFocusHarness() {
  const element = document.createElement("div");
  element.id = "popover-focus-mount";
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
