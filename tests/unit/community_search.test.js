import { afterEach, describe, expect, it, vi } from "vitest";
import { debounce, SEARCH_DEBOUNCE_MS } from "../../src/canvas/community_search.js";

describe("community search debounce", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs once with the last value after the delay", () => {
    vi.useFakeTimers();
    const search = vi.fn();
    const commit = debounce(search, SEARCH_DEBOUNCE_MS);

    commit("f");
    commit("fi");
    commit("fig");
    expect(search).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    expect(search).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("fig");
    expect(commit.pending()).toBe(false);
  });

  it("cancels a pending run and can flush early", () => {
    vi.useFakeTimers();
    const search = vi.fn();
    const commit = debounce(search, SEARCH_DEBOUNCE_MS);

    commit("figma");
    commit.cancel();
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS * 2);
    expect(search).not.toHaveBeenCalled();

    commit("native");
    expect(commit.pending()).toBe(true);
    commit.flush();
    expect(search).toHaveBeenCalledWith("native");
    expect(commit.pending()).toBe(false);
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS * 2);
    expect(search).toHaveBeenCalledTimes(1);
  });
});
