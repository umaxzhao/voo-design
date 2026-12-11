import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CommunityDiscussionsBbs from "../../src/canvas/components/community_discussions_bbs.jsx";

describe("CommunityDiscussionsBbs", () => {
  it("renders one roving thread tab stop, a labelled sort group and row controls", () => {
    const html = renderToStaticMarkup(<CommunityDiscussionsBbs t={(key) => key} locale="en" />);
    expect(html).toContain('data-testid="community-discussions-bbs"');
    expect(html).toContain('data-testid="bbs-thread-list"');
    expect(html).toContain('role="group" aria-label="welcome.community.sort"');
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="bbs-sort-latest"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*data-testid="bbs-sort-hot"/);

    const openButtons = [
      ...html.matchAll(/<button[^>]*data-testid="bbs-thread-open"[^>]*>/g),
    ].map((match) => match[0]);
    expect(openButtons.length).toBeGreaterThan(1);
    expect(openButtons.filter((button) => button.includes('tabindex="0"')).length).toBe(1);
    expect(openButtons[0]).toContain('tabindex="0"');
    expect(openButtons[1]).toContain('tabindex="-1"');
    expect(html).toMatch(/aria-label="[0-9]+ welcome.community.discussionReplies"/);
  });
});
