// The post-kind switch in the community composer is a tablist, so the ARIA
// tabs pattern applies: one tab stop on the selected kind, arrows move the
// selection (wrapping), Home and End jump to the ends, and focus follows the
// selected tab. Before this test every kind was a Tab stop and no arrow key
// was handled.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import CommunityPostComposer, {
  KIND_TABS,
  communityKindTabIndex,
  handleCommunityKindKeyDown,
} from "../../src/canvas/components/community_post_composer.jsx";
import { COMMUNITY_POST_KIND } from "../../src/canvas/components/community_posts.js";

const t = (key) => key;

const tabTags = (html) => html.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];

const tabTag = (html, id) =>
  tabTags(html).find((tag) => tag.includes(`data-testid="community-composer-kind-${id}"`)) ?? "";

const keyEvent = (key, focuses = []) => ({
  key,
  preventDefault: vi.fn(),
  currentTarget: { querySelectorAll: () => focuses.map((focus) => ({ focus })) },
});

describe("community composer kind tabs", () => {
  it("moves between kinds with arrows and wraps", () => {
    expect(communityKindTabIndex(COMMUNITY_POST_KIND.DESIGN, "ArrowRight")).toBe(
      COMMUNITY_POST_KIND.SKILL,
    );
    expect(communityKindTabIndex(COMMUNITY_POST_KIND.DISCUSSION, "ArrowRight")).toBe(
      COMMUNITY_POST_KIND.DESIGN,
    );
    expect(communityKindTabIndex(COMMUNITY_POST_KIND.DESIGN, "ArrowLeft")).toBe(
      COMMUNITY_POST_KIND.DISCUSSION,
    );
  });

  it("jumps to the ends with Home and End and ignores other keys", () => {
    expect(communityKindTabIndex(COMMUNITY_POST_KIND.PROMPT, "Home")).toBe(
      COMMUNITY_POST_KIND.DESIGN,
    );
    expect(communityKindTabIndex(COMMUNITY_POST_KIND.SKILL, "End")).toBe(
      COMMUNITY_POST_KIND.DISCUSSION,
    );
    expect(communityKindTabIndex(COMMUNITY_POST_KIND.DESIGN, "Enter")).toBe(null);
  });

  it("keeps one tab stop on the selected kind", () => {
    const html = renderToStaticMarkup(
      <CommunityPostComposer
        initialKind={COMMUNITY_POST_KIND.PROMPT}
        t={t}
        onClose={() => {}}
        onPublished={() => {}}
      />,
    );
    expect(tabTags(html)).toHaveLength(KIND_TABS.length);
    for (const tab of KIND_TABS) {
      expect(tabTag(html, tab.id)).toContain(
        tab.id === COMMUNITY_POST_KIND.PROMPT ? 'tabindex="0"' : 'tabindex="-1"',
      );
    }
  });

  it("selects the next kind and focuses it", () => {
    const onSelect = vi.fn();
    const focuses = KIND_TABS.map(() => vi.fn());
    const event = keyEvent("ArrowRight", focuses);

    expect(handleCommunityKindKeyDown(event, COMMUNITY_POST_KIND.DESIGN, onSelect)).toBe(true);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(COMMUNITY_POST_KIND.SKILL);
    expect(focuses[1]).toHaveBeenCalled();
  });

  it("leaves unrelated keys to the browser", () => {
    const onSelect = vi.fn();
    const event = keyEvent("Enter");

    expect(handleCommunityKindKeyDown(event, COMMUNITY_POST_KIND.DESIGN, onSelect)).toBe(false);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
