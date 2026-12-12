// The capability category filter in Local Engine settings is a tablist, so
// the ARIA tabs pattern applies: one tab stop on the selected category,
// ArrowLeft/ArrowRight move the selection (wrapping), Home/End jump to the
// ends, and focus follows the selection. Before this test every category tab
// was a Tab stop and no key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import SettingsLocalEngine, {
  handleCategoryTabsKeyDown,
  localEngineCategoryTabIndex,
  localEngineCategoryTabStop,
} from "../../src/canvas/components/settings_local_engine.jsx";

const IDS = ["all", "llm", "matting"];

const keyEvent = (key, focuses = []) => ({
  key,
  preventDefault: vi.fn(),
  currentTarget: {
    querySelectorAll: () => focuses.map((focus) => ({ focus })),
  },
});

describe("local engine capability category tabs", () => {
  it("moves between categories with arrows and wraps", () => {
    expect(localEngineCategoryTabIndex(IDS, "all", "ArrowRight")).toBe("llm");
    expect(localEngineCategoryTabIndex(IDS, "matting", "ArrowRight")).toBe("all");
    expect(localEngineCategoryTabIndex(IDS, "all", "ArrowLeft")).toBe("matting");
  });

  it("jumps to the ends with Home and End and ignores other keys", () => {
    expect(localEngineCategoryTabIndex(IDS, "llm", "Home")).toBe("all");
    expect(localEngineCategoryTabIndex(IDS, "all", "End")).toBe("matting");
    expect(localEngineCategoryTabIndex(IDS, "all", "Enter")).toBe(null);
  });

  it("starts from the first tab when the selected category is unknown", () => {
    expect(localEngineCategoryTabIndex(IDS, "not-a-category", "ArrowRight")).toBe("llm");
  });

  it("keeps one tab stop on the selected category", () => {
    for (const active of IDS) {
      const stops = IDS.map((id) => localEngineCategoryTabStop(IDS, active, id));
      expect(stops.filter((stop) => stop === 0)).toHaveLength(1);
      expect(stops[IDS.indexOf(active)]).toBe(0);
    }
    // An unknown selection falls back to the first rendered tab.
    expect(localEngineCategoryTabStop(IDS, "gone", "all")).toBe(0);
    expect(localEngineCategoryTabStop(IDS, "gone", "llm")).toBe(-1);
  });

  it("renders the category tablist with a single tab stop", () => {
    const html = renderToStaticMarkup(<SettingsLocalEngine />);
    const tabs = (html.match(/<button\b[^>]*role="tab"[^>]*>/g) ?? []).filter(
      (tag) => !tag.includes("picker-paint-type"),
    );
    expect(tabs.length).toBeGreaterThan(0);
    expect(tabs.filter((tag) => tag.includes('tabindex="0"'))).toHaveLength(1);
    expect(tabs.every((tag) => tag.includes("tabindex="))).toBe(true);
  });

  it("moves the selection and focuses the target tab on an arrow key", () => {
    const onSelect = vi.fn();
    const focuses = IDS.map(() => vi.fn());
    const event = keyEvent("ArrowRight", focuses);
    handleCategoryTabsKeyDown(event, IDS, "all", onSelect);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith("llm");
    expect(focuses[IDS.indexOf("llm")]).toHaveBeenCalled();
  });

  it("leaves other keys to the browser", () => {
    const onSelect = vi.fn();
    const event = keyEvent("Enter");
    handleCategoryTabsKeyDown(event, IDS, "all", onSelect);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
