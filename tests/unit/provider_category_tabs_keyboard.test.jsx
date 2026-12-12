// The AI providers category filter is a tablist: one tab stop, arrows move
// the selection (wrapping), Home and End jump to the ends (the ARIA tabs
// pattern), and focus follows the selected tab.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ProviderCategoryTabs, {
  providerCategoryTabIndex,
} from "../../src/canvas/components/provider_category_tabs.jsx";
import {
  PROVIDER_CATEGORY,
  PROVIDER_CATEGORY_TABS,
} from "../../src/canvas/components/provider_definitions.js";

const t = (key) => key;

const tabTags = (html) => html.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];

const tabTag = (html, id) =>
  tabTags(html).find((tag) => tag.includes(`data-testid="provider-category-${id}"`)) ?? "";

const tabMarkup = (html, id) =>
  new RegExp(
    `<button[^>]*data-testid="provider-category-${id}"[^>]*>[\\s\\S]*?</button>`,
  ).exec(html)?.[0] ?? "";

function findTablist(node) {
  if (!node || typeof node !== "object") return null;
  if (node.props?.role === "tablist") return node;
  for (const child of React.Children.toArray(node.props?.children)) {
    const found = findTablist(child);
    if (found) return found;
  }
  return null;
}

describe("provider category tabs", () => {
  it("moves between categories with arrows and wraps", () => {
    expect(providerCategoryTabIndex(PROVIDER_CATEGORY.RECOMMENDED, "ArrowRight")).toBe(
      PROVIDER_CATEGORY.DOMESTIC,
    );
    expect(providerCategoryTabIndex(PROVIDER_CATEGORY.CUSTOM, "ArrowRight")).toBe(
      PROVIDER_CATEGORY.RECOMMENDED,
    );
    expect(providerCategoryTabIndex(PROVIDER_CATEGORY.RECOMMENDED, "ArrowLeft")).toBe(
      PROVIDER_CATEGORY.CUSTOM,
    );
  });

  it("jumps to the ends with Home and End and ignores other keys", () => {
    expect(providerCategoryTabIndex(PROVIDER_CATEGORY.DOMESTIC, "Home")).toBe(
      PROVIDER_CATEGORY.RECOMMENDED,
    );
    expect(providerCategoryTabIndex(PROVIDER_CATEGORY.RECOMMENDED, "End")).toBe(
      PROVIDER_CATEGORY.CUSTOM,
    );
    expect(providerCategoryTabIndex(PROVIDER_CATEGORY.RECOMMENDED, "Enter")).toBe(null);
  });

  it("keeps one tab stop on the selected category", () => {
    const html = renderToStaticMarkup(
      <ProviderCategoryTabs
        activeId={PROVIDER_CATEGORY.DOMESTIC}
        onSelect={() => {}}
        label="Categories"
        t={t}
      />,
    );
    expect(tabTags(html)).toHaveLength(PROVIDER_CATEGORY_TABS.length);
    for (const tab of PROVIDER_CATEGORY_TABS) {
      expect(tabTag(html, tab.id)).toContain(
        tab.id === PROVIDER_CATEGORY.DOMESTIC ? 'tabindex="0"' : 'tabindex="-1"',
      );
    }
  });

  it("selects the next category and focuses it", () => {
    const onSelect = vi.fn();
    const tree = ProviderCategoryTabs({
      activeId: PROVIDER_CATEGORY.RECOMMENDED,
      onSelect,
      label: "Categories",
      t,
    });
    const focuses = PROVIDER_CATEGORY_TABS.map(() => vi.fn());
    const event = {
      key: "ArrowRight",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => focuses.map((focus) => ({ focus })) },
    };

    findTablist(tree).props.onKeyDown(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(PROVIDER_CATEGORY.DOMESTIC);
    expect(focuses[1]).toHaveBeenCalled();
  });

  it("leaves unrelated keys to the browser", () => {
    const onSelect = vi.fn();
    const tree = ProviderCategoryTabs({
      activeId: PROVIDER_CATEGORY.RECOMMENDED,
      onSelect,
      label: "Categories",
      t,
    });
    const event = {
      key: "Enter",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => [] },
    };

    findTablist(tree).props.onKeyDown(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("shows the custom provider count on its tab", () => {
    const html = renderToStaticMarkup(
      <ProviderCategoryTabs
        activeId={PROVIDER_CATEGORY.CUSTOM}
        onSelect={() => {}}
        label="Categories"
        counts={{ [PROVIDER_CATEGORY.CUSTOM]: 2 }}
        t={t}
      />,
    );
    expect(tabMarkup(html, PROVIDER_CATEGORY.CUSTOM)).toContain("(2)");
  });
});
