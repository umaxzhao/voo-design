/** URL state and keyboard order for the community discussion feed. */

export const DISCUSSION_SORT_IDS = Object.freeze(["latest", "hot"]);
export const DISCUSSION_SORT_QUERY = "discussionSort";

export function normalizeDiscussionSort(value) {
  return value === "hot" ? "hot" : "latest";
}

export function readDiscussionSort(search = "") {
  return normalizeDiscussionSort(
    new URLSearchParams(search ?? "").get(DISCUSSION_SORT_QUERY),
  );
}

/** Rewrite only the discussion sort parameter, keeping every other one. */
export function withDiscussionSort(search, sort) {
  const params = new URLSearchParams(search ?? "");
  const normalized = normalizeDiscussionSort(sort);
  if (normalized === "latest") params.delete(DISCUSSION_SORT_QUERY);
  else params.set(DISCUSSION_SORT_QUERY, normalized);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Persist the sort without a history entry; no-op where there is no browser. */
export function syncDiscussionSortToUrl(
  sort,
  location = globalThis.location,
  history = globalThis.history,
) {
  if (!location || typeof history?.replaceState !== "function") return false;
  const search = withDiscussionSort(location.search, sort);
  if (search === location.search) return false;
  history.replaceState(history.state ?? null, "", `${location.pathname}${search}${location.hash ?? ""}`);
  return true;
}

/** Roving index for the thread list; returns null for keys it does not own. */
export function nextDiscussionThreadIndex(key, index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count) return null;
  if (key === "ArrowDown" || key === "ArrowRight") return Math.min(index + 1, count - 1);
  if (key === "ArrowUp" || key === "ArrowLeft") return Math.max(index - 1, 0);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
