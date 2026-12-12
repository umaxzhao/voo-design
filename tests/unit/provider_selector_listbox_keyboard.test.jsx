// The provider selector grid declares role="listbox" with role="option"
// tiles, so the APG listbox pattern applies: one tab stop (roving tabindex),
// arrows move along both axes (wrapping), Home and End jump to the ends, and
// focus follows the selection. Before this test every tile was a Tab stop and
// the arrow keys did nothing.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ProviderSelectorGrid,
  providerOptionIndex,
} from "../../src/canvas/components/provider_settings.jsx";

const t = (key) => key;
const providers = [
  { id: "alpha", label: "Alpha" },
  { id: "beta", label: "Beta" },
  { id: "gamma", label: "Gamma" },
];
const ids = providers.map((provider) => provider.id);

const optionTags = (html) =>
  html.match(/<button[^>]*role="option"[^>]*>/g) ?? [];
const optionTag = (html, id) =>
  optionTags(html).find((tag) =>
    tag.includes(`data-testid="provider-tile-${id}"`),
  ) ?? "";

function findListbox(node) {
  if (!node || typeof node !== "object") return null;
  if (node.props?.role === "listbox") return node;
  for (const child of React.Children.toArray(node.props?.children)) {
    const found = findListbox(child);
    if (found) return found;
  }
  return null;
}

describe("provider selector listbox", () => {
  it("moves with both axes, wraps, and jumps with Home/End", () => {
    expect(providerOptionIndex(ids, "beta", "ArrowRight")).toBe("gamma");
    expect(providerOptionIndex(ids, "beta", "ArrowDown")).toBe("gamma");
    expect(providerOptionIndex(ids, "gamma", "ArrowRight")).toBe("alpha");
    expect(providerOptionIndex(ids, "alpha", "ArrowLeft")).toBe("gamma");
    expect(providerOptionIndex(ids, "beta", "ArrowUp")).toBe("alpha");
    expect(providerOptionIndex(ids, "beta", "Home")).toBe("alpha");
    expect(providerOptionIndex(ids, "beta", "End")).toBe("gamma");
    expect(providerOptionIndex(ids, "beta", "Enter")).toBe(null);
    expect(providerOptionIndex([], "beta", "ArrowRight")).toBe(null);
  });

  it("starts from the first tile when the selected provider is not listed", () => {
    expect(providerOptionIndex(ids, "missing", "ArrowRight")).toBe("beta");
    expect(providerOptionIndex(ids, "missing", "ArrowLeft")).toBe("gamma");
  });

  it("keeps one tab stop on the selected tile, or the first when none is selected", () => {
    const html = renderToStaticMarkup(
      <ProviderSelectorGrid
        providers={providers}
        selectedId="beta"
        onSelect={() => {}}
        t={t}
      />,
    );
    expect(optionTags(html)).toHaveLength(providers.length);
    expect(optionTag(html, "beta")).toContain('tabindex="0"');
    expect(optionTag(html, "alpha")).toContain('tabindex="-1"');
    expect(optionTag(html, "gamma")).toContain('tabindex="-1"');

    const fallback = renderToStaticMarkup(
      <ProviderSelectorGrid
        providers={providers}
        selectedId="missing"
        onSelect={() => {}}
        t={t}
      />,
    );
    expect(optionTag(fallback, "alpha")).toContain('tabindex="0"');
    expect(optionTag(fallback, "beta")).toContain('tabindex="-1"');
  });

  it("selects the neighbour and focuses it", () => {
    const onSelect = vi.fn();
    const tree = ProviderSelectorGrid({
      providers,
      selectedId: "alpha",
      onSelect,
      t,
    });
    const focuses = providers.map(() => vi.fn());
    const event = {
      key: "ArrowRight",
      preventDefault: vi.fn(),
      currentTarget: {
        querySelectorAll: () => focuses.map((focus) => ({ focus })),
      },
    };

    findListbox(tree).props.onKeyDown(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith("beta");
    expect(focuses[1]).toHaveBeenCalled();
  });

  it("leaves unrelated keys to the browser", () => {
    const onSelect = vi.fn();
    const tree = ProviderSelectorGrid({
      providers,
      selectedId: "alpha",
      onSelect,
      t,
    });
    const event = {
      key: "Enter",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => [] },
    };
    findListbox(tree).props.onKeyDown(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
