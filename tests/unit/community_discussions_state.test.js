import { describe, expect, it, vi } from "vitest";
import {
  nextDiscussionThreadIndex,
  normalizeDiscussionSort,
  readDiscussionSort,
  syncDiscussionSortToUrl,
  withDiscussionSort,
} from "../../src/canvas/community_discussions_state.js";

describe("community discussion state", () => {
  it("round-trips the sort through the URL", () => {
    expect(normalizeDiscussionSort("hot")).toBe("hot");
    expect(normalizeDiscussionSort("bogus")).toBe("latest");
    expect(readDiscussionSort("")).toBe("latest");
    expect(readDiscussionSort("?discussionSort=hot")).toBe("hot");
    expect(readDiscussionSort("?discussionSort=bogus")).toBe("latest");
    expect(withDiscussionSort("?foo=1", "hot")).toBe("?foo=1&discussionSort=hot");
    expect(withDiscussionSort("?discussionSort=hot&foo=1", "latest")).toBe("?foo=1");
  });

  it("writes the sort without adding a history entry", () => {
    const location = { search: "?foo=1", pathname: "/canvas", hash: "#thread" };
    const history = { state: { from: "test" }, replaceState: vi.fn() };
    expect(syncDiscussionSortToUrl("hot", location, history)).toBe(true);
    expect(history.replaceState).toHaveBeenCalledWith(
      { from: "test" },
      "",
      "/canvas?foo=1&discussionSort=hot#thread",
    );
    history.replaceState.mockClear();
    expect(
      syncDiscussionSortToUrl(
        "hot",
        { ...location, search: "?foo=1&discussionSort=hot" },
        history,
      ),
    ).toBe(false);
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(syncDiscussionSortToUrl("hot", null, null)).toBe(false);
  });

  it("moves the roving thread index with arrows, Home and End", () => {
    expect(nextDiscussionThreadIndex("ArrowDown", 0, 4)).toBe(1);
    expect(nextDiscussionThreadIndex("ArrowDown", 3, 4)).toBe(3);
    expect(nextDiscussionThreadIndex("ArrowUp", 0, 4)).toBe(0);
    expect(nextDiscussionThreadIndex("ArrowUp", 2, 4)).toBe(1);
    expect(nextDiscussionThreadIndex("Home", 2, 4)).toBe(0);
    expect(nextDiscussionThreadIndex("End", 1, 4)).toBe(3);
    expect(nextDiscussionThreadIndex("Enter", 1, 4)).toBeNull();
    expect(nextDiscussionThreadIndex("ArrowDown", -1, 4)).toBeNull();
    expect(nextDiscussionThreadIndex("ArrowDown", 0, 0)).toBeNull();
  });
});
