import React from "react";
import { createRoot } from "react-dom/client";
import InfoHint from "../../src/canvas/components/info_hint.jsx";
import StoryboardReview from "../../src/canvas/components/storyboard_review.jsx";

/**
 * Mounts the two remaining neutral-500 controls so their computed colours can
 * be sampled in a real browser: the 9px "?" hint and the storyboard drag handle.
 */
export function mountIconContrastHarness() {
  const element = document.createElement("div");
  element.id = "icon-contrast-harness";
  element.style.cssText =
    "position:fixed;inset:0;z-index:9999;overflow:auto;background:#0a0a0a;padding:16px;";
  document.body.append(element);
  const root = createRoot(element);
  const shot = { id: "shot-a", duration: 5, action: "A test shot", state: "draft" };
  root.render(
    <div className="space-y-6">
      <div data-testid="hint-host">
        <InfoHint text="Explains the control" label="Hint label" />
      </div>
      <div data-testid="storyboard-host">
        <StoryboardReview
          shots={[shot]}
          onChange={() => {}}
          onRemove={() => {}}
          onAdd={() => {}}
          onApprove={() => {}}
          onCancel={() => {}}
        />
      </div>
    </div>,
  );
  return {
    close() {
      root.unmount();
      element.remove();
    },
  };
}
