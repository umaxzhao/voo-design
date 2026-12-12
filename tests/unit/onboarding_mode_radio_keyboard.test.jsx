// The mode picker on the first-run guide and in Settings > Models is a
// radiogroup, so the APG radio pattern applies: one radio is in the Tab order
// (roving tabindex), and Arrow keys (left/right and up/down), Home and End move
// selection and focus. Before this test the three radios were all Tab stops and
// the arrow keys did nothing.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

import StepModeSelect from "../../src/canvas/components/onboarding/step_mode_select.jsx";
import { ONBOARDING_MODE } from "../../src/canvas/components/onboarding/onboarding_state.js";

const radioTags = (html) => html.match(/<button\b[^>]*role="radio"[^>]*>/g) ?? [];

function findByRole(node, role) {
  if (!node || typeof node !== "object") return null;
  if (node.props?.role === role) return node;
  return (
    React.Children.toArray(node.props?.children)
      .map((child) => findByRole(child, role))
      .find(Boolean) ?? null
  );
}

describe("mode picker radio group keyboard", () => {
  it("keeps a single roving tab stop on the selected radio", () => {
    const tags = radioTags(
      renderToStaticMarkup(
        <StepModeSelect selectedMode={ONBOARDING_MODE.AGENT} onSelectMode={() => {}} />,
      ),
    );
    expect(tags).toHaveLength(3);
    const tabbable = tags.filter((tag) => tag.includes('tabindex="0"'));
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toContain(
      `data-testid="onboarding-mode-option-${ONBOARDING_MODE.AGENT}"`,
    );
    expect(tags.filter((tag) => tag.includes('tabindex="-1"'))).toHaveLength(2);
  });

  it.each([
    ["ArrowRight", ONBOARDING_MODE.LIGHTWEIGHT, ONBOARDING_MODE.AGENT, 1],
    ["ArrowDown", ONBOARDING_MODE.LIGHTWEIGHT, ONBOARDING_MODE.AGENT, 1],
    ["ArrowLeft", ONBOARDING_MODE.LIGHTWEIGHT, ONBOARDING_MODE.LOCAL, 2],
    ["ArrowUp", ONBOARDING_MODE.LIGHTWEIGHT, ONBOARDING_MODE.LOCAL, 2],
    ["Home", ONBOARDING_MODE.LOCAL, ONBOARDING_MODE.LIGHTWEIGHT, 0],
    ["End", ONBOARDING_MODE.LIGHTWEIGHT, ONBOARDING_MODE.LOCAL, 2],
  ])("moves selection and focus on %s", (key, selectedMode, expected, focusIndex) => {
    const onSelectMode = vi.fn();
    const tree = StepModeSelect({ selectedMode, onSelectMode });
    const group = findByRole(tree, "radiogroup");
    expect(typeof group.props.onKeyDown).toBe("function");
    const focuses = [vi.fn(), vi.fn(), vi.fn()];
    group.props.onKeyDown({
      key,
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => focuses.map((focus) => ({ focus })) },
    });
    expect(onSelectMode).toHaveBeenCalledWith(expected);
    expect(focuses[focusIndex]).toHaveBeenCalledOnce();
  });

  it("ignores non-navigation keys", () => {
    const onSelectMode = vi.fn();
    const tree = StepModeSelect({
      selectedMode: ONBOARDING_MODE.LIGHTWEIGHT,
      onSelectMode,
    });
    const group = findByRole(tree, "radiogroup");
    group.props.onKeyDown({
      key: "Enter",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => [] },
    });
    expect(onSelectMode).not.toHaveBeenCalled();
  });

  it("keeps multi-select checkboxes in the native Tab order", () => {
    const html = renderToStaticMarkup(
      <StepModeSelect
        selectedModes={[ONBOARDING_MODE.LIGHTWEIGHT]}
        onToggleMode={() => {}}
      />,
    );
    const tags = html.match(/<button\b[^>]*role="checkbox"[^>]*>/g) ?? [];
    expect(tags).toHaveLength(3);
    for (const tag of tags) expect(tag).not.toContain("tabindex=");
  });
});
