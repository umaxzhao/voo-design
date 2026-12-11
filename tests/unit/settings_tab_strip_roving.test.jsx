// A filtered-out selection must not empty the tab order: SettingsTabStrip keeps
// exactly one tab (the first) tabbable when selectedId is not among the tabs.
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import SettingsTabStrip from "../../src/canvas/components/settings_tab_strip.jsx";

const tabs = [
  { id: "alpha", label: "Alpha", testId: "probe-tab-alpha" },
  { id: "beta", label: "Beta", testId: "probe-tab-beta" },
];

const render = (selectedId) => renderToStaticMarkup(
  <SettingsTabStrip tabs={tabs} selectedId={selectedId} onSelect={() => {}} label="Items" idPrefix="probe" />,
);

describe("SettingsTabStrip roving tabindex", () => {
  it("keeps one tab in the tab order when the selection is filtered out", () => {
    const html = render("missing");
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).not.toContain('aria-selected="true"');
    // The fallback is the first tab, so Tab then ArrowRight stays predictable.
    expect(html).toMatch(/tabindex="0"[^>]*data-testid="probe-tab-alpha"|data-testid="probe-tab-alpha"[^>]*tabindex="0"/);
  });

  it("keeps the selected tab as the only tab stop", () => {
    const html = render("beta");
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-selected="true"[^>]*data-testid="probe-tab-beta"/);
  });
});
