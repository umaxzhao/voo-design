import React from "react";
import { createRoot } from "react-dom/client";
import EditorTooltip from "../../src/canvas/components/editor_tooltip.jsx";

/** Isolated real-DOM surface for the shared tooltip: enabled, disabled child, suppressed. */
export function mountTooltipHarness() {
  const element = document.createElement("div");
  element.id = "tooltip-harness";
  element.style.cssText =
    "position:fixed;inset:0;z-index:9999;background:#0a0a0a;padding:24px;display:flex;gap:16px;align-items:flex-start;";
  document.body.append(element);
  const root = createRoot(element);
  root.render(
    <div className="flex gap-4">
      <EditorTooltip title="Enabled tip" shortcut="Ctrl+K">
        <button type="button" data-testid="tip-enabled">
          Enabled
        </button>
      </EditorTooltip>
      <EditorTooltip title="Disabled tip">
        <button type="button" data-testid="tip-disabled" disabled>
          Disabled
        </button>
      </EditorTooltip>
      <EditorTooltip title="Layer is locked">
        <button type="button" data-testid="tip-disabled-reason" aria-label="Locked control" disabled>
          Locked
        </button>
      </EditorTooltip>
      <EditorTooltip title="Suppressed tip" disabled>
        <button type="button" data-testid="tip-suppressed">
          Suppressed
        </button>
      </EditorTooltip>
    </div>,
  );
  return {
    close() {
      root.unmount();
      element.remove();
    },
  };
}
