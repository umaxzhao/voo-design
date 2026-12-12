// The media-type switcher above a provider's model list is a tablist, so the
// ARIA tabs pattern applies: one tab stop on the selected tab, ArrowLeft and
// ArrowRight move the selection (wrapping), and Home/End jump to the ends.
// Before this test every media tab was a Tab stop and no key was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { ProviderMediaTabs } from "../../src/canvas/components/provider_model_list.jsx";
import { API_MEDIA_TYPE } from "../../src/shared/providers.js";
import { mediaTypesFor } from "../../src/shared/provider_models.js";
import { PROVIDER_ID } from "../../src/shared/providers.js";

const t = (key) => key;
const mediaValues = mediaTypesFor(PROVIDER_ID.ZHIPU).filter(
  (type) => type === API_MEDIA_TYPE.TEXT || type === API_MEDIA_TYPE.IMAGE,
);

const renderTabs = (active = mediaValues[0], onSelect = () => {}) =>
  ProviderMediaTabs({ values: mediaValues, active, onSelect, t });

const tabTags = (html) => html.match(/<button\b[^>]*role="tab"[^>]*>/g) ?? [];

function findTablist(node) {
  if (!node || typeof node !== "object") return null;
  if (node.props?.role === "tablist") return node;
  for (const child of React.Children.toArray(node.props?.children)) {
    const found = findTablist(child);
    if (found) return found;
  }
  return null;
}

describe("provider model media tabs", () => {
  it("keeps a single tab stop on the selected media tab", () => {
    const html = renderToStaticMarkup(
      <ProviderMediaTabs values={mediaValues} active={mediaValues[1]} onSelect={() => {}} t={t} />,
    );
    const tags = tabTags(html);
    expect(tags).toHaveLength(mediaValues.length);

    const selected = tags.filter((tag) => tag.includes('aria-selected="true"'));
    expect(selected).toHaveLength(1);
    expect(selected[0]).toContain('tabindex="0"');

    const idle = tags.filter((tag) => tag.includes('aria-selected="false"'));
    for (const tag of idle) expect(tag).toContain('tabindex="-1"');
  });

  it("moves to the next media type with an arrow and focuses it", () => {
    const onSelect = vi.fn();
    const focuses = mediaValues.map(() => vi.fn());
    const event = {
      key: "ArrowRight",
      preventDefault: vi.fn(),
      currentTarget: {
        querySelectorAll: () => focuses.map((focus) => ({ focus })),
      },
    };

    findTablist(renderTabs(mediaValues[0], onSelect)).props.onKeyDown(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(mediaValues[1]);
    expect(focuses[1]).toHaveBeenCalled();

    // Wrapping from the last media type goes back to the first.
    const wrap = {
      key: "ArrowRight",
      preventDefault: vi.fn(),
      currentTarget: {
        querySelectorAll: () => focuses.map((focus) => ({ focus })),
      },
    };
    findTablist(renderTabs(mediaValues[mediaValues.length - 1], onSelect)).props.onKeyDown(
      wrap,
    );
    expect(onSelect).toHaveBeenLastCalledWith(mediaValues[0]);
    expect(focuses[0]).toHaveBeenCalled();
  });

  it("jumps to the ends with Home and End and leaves other keys alone", () => {
    const onSelect = vi.fn();
    const keyEvent = (key) => ({
      key,
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => [] },
    });

    const home = keyEvent("Home");
    findTablist(renderTabs(mediaValues[1], onSelect)).props.onKeyDown(home);
    expect(home.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenLastCalledWith(mediaValues[0]);

    const end = keyEvent("End");
    findTablist(renderTabs(mediaValues[0], onSelect)).props.onKeyDown(end);
    expect(end.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenLastCalledWith(mediaValues[mediaValues.length - 1]);

    const enter = keyEvent("Enter");
    findTablist(renderTabs(mediaValues[0], onSelect)).props.onKeyDown(enter);
    expect(enter.preventDefault).not.toHaveBeenCalled();
  });
});
