/**
 * Community style taxonomy.
 *
 * A "design style" documents a single phone-screen direction; a "design
 * system" also ships a large screen (desktop/landscape) or a component kit.
 * The classifier only reads the entry's asset metadata (`previews`), never the
 * style name or id, so a renamed style keeps its classification.
 */

export const COMMUNITY_STYLE_KINDS = Object.freeze({
  DESIGN_STYLE: "design-style",
  DESIGN_SYSTEM: "design-system",
});

/** Query parameter that keeps the selected kind across reloads. */
export const COMMUNITY_STYLE_KIND_QUERY = "styleKind";

const ALL_KINDS = "all";

/** Labels or file names that describe a large (non-phone) artifact. */
const LARGE_ASSET = /\b(desktop|landscape|wide|tablet|kit)\b/i;

function previewText(preview) {
  return [preview?.label, preview?.src].filter(Boolean).join(" ");
}

/**
 * Classify one community style entry from its assets.
 *
 * - only phone screens (or a single card cover) -> "design-style"
 * - a desktop/landscape screen or kit (with the phone set) -> "design-system"
 *
 * @param {{ previews?: Array<{ label?: string, src?: string }> }} entry
 * @returns {"design-style" | "design-system"}
 */
export function classifyCommunityStyle(entry) {
  const previews = Array.isArray(entry?.previews) ? entry.previews : [];
  const hasLargeAsset = previews.some((preview) => LARGE_ASSET.test(previewText(preview)));
  return hasLargeAsset
    ? COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM
    : COMMUNITY_STYLE_KINDS.DESIGN_STYLE;
}

/**
 * Keep the entries of one kind ("all" keeps everything), preserving order.
 *
 * @param {Array<object>} entries
 * @param {"all" | "design-style" | "design-system"} kind
 */
export function filterCommunityStylesByKind(entries, kind = ALL_KINDS) {
  const list = Array.isArray(entries) ? entries : [];
  const normalized = normalizeCommunityStyleKind(kind);
  if (normalized === ALL_KINDS) return [...list];
  return list.filter((entry) => classifyCommunityStyle(entry) === normalized);
}

/** Unknown or missing values fall back to "all". */
export function normalizeCommunityStyleKind(value) {
  return value === COMMUNITY_STYLE_KINDS.DESIGN_STYLE ||
    value === COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM
    ? value
    : ALL_KINDS;
}

/** Filter order, shared by the chips, the URL state and keyboard navigation. */
export const COMMUNITY_STYLE_KIND_IDS = Object.freeze([
  ALL_KINDS,
  COMMUNITY_STYLE_KINDS.DESIGN_STYLE,
  COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM,
]);

/**
 * Roving-index helper for the kind chips: Arrow keys wrap, Home/End jump to
 * the ends. Returns null for any other key (or an invalid index/count).
 */
export function nextCommunityStyleKindIndex(key, index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** Kind reached from `currentKind` with a navigation key, or null to ignore the key. */
export function nextCommunityStyleKind(
  currentKind,
  key,
  kinds = COMMUNITY_STYLE_KIND_IDS,
) {
  const list = Array.isArray(kinds) && kinds.length ? kinds : COMMUNITY_STYLE_KIND_IDS;
  const index = list.indexOf(currentKind);
  if (index === -1) return null;
  const nextIndex = nextCommunityStyleKindIndex(key, index, list.length);
  return nextIndex === null ? null : list[nextIndex];
}

/** Counts for the filter chips, including the unfiltered total. */
export function countCommunityStylesByKind(entries) {
  const counts = {
    [ALL_KINDS]: 0,
    [COMMUNITY_STYLE_KINDS.DESIGN_STYLE]: 0,
    [COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM]: 0,
  };
  for (const entry of Array.isArray(entries) ? entries : []) {
    counts[ALL_KINDS] += 1;
    counts[classifyCommunityStyle(entry)] += 1;
  }
  return counts;
}

/** Read the persisted kind from a location search string (leading "?" optional). */
export function readCommunityStyleKind(search = "") {
  return normalizeCommunityStyleKind(
    new URLSearchParams(search ?? "").get(COMMUNITY_STYLE_KIND_QUERY),
  );
}

/** Rewrite only the kind parameter, keeping every other query parameter. */
export function withCommunityStyleKind(search, kind) {
  const params = new URLSearchParams(search ?? "");
  const normalized = normalizeCommunityStyleKind(kind);
  if (normalized === ALL_KINDS) params.delete(COMMUNITY_STYLE_KIND_QUERY);
  else params.set(COMMUNITY_STYLE_KIND_QUERY, normalized);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Persist the selected kind in the address bar without adding history entries.
 * Returns true when the URL changed; safe to call where there is no browser.
 */
export function syncCommunityStyleKindToUrl(
  kind,
  location = globalThis.location,
  history = globalThis.history,
) {
  return syncCommunityStyleFiltersToUrl({ kind }, location, history);
}

/** Gallery sort order. "newest" keeps the catalog's shipped order. */
export const COMMUNITY_STYLE_SORT_IDS = Object.freeze(["newest", "name-asc"]);
export const COMMUNITY_STYLE_SORT_QUERY = "styleSort";

export function normalizeCommunityStyleSort(value) {
  return value === "name-asc" ? "name-asc" : "newest";
}

export function readCommunityStyleSort(search = "") {
  return normalizeCommunityStyleSort(
    new URLSearchParams(search ?? "").get(COMMUNITY_STYLE_SORT_QUERY),
  );
}

/** Rewrite only the sort parameter, keeping every other query parameter. */
export function withCommunityStyleSort(search, sort) {
  const params = new URLSearchParams(search ?? "");
  const normalized = normalizeCommunityStyleSort(sort);
  if (normalized === "newest") params.delete(COMMUNITY_STYLE_SORT_QUERY);
  else params.set(COMMUNITY_STYLE_SORT_QUERY, normalized);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Persist the kind and sort together in one replaceState call. */
export function syncCommunityStyleFiltersToUrl(
  { kind, sort } = {},
  location = globalThis.location,
  history = globalThis.history,
) {
  if (!location || typeof history?.replaceState !== "function") return false;
  let search = location.search;
  if (kind !== undefined) search = withCommunityStyleKind(search, kind);
  if (sort !== undefined) search = withCommunityStyleSort(search, sort);
  if (search === location.search) return false;
  const hash = location.hash ?? "";
  history.replaceState(history.state ?? null, "", `${location.pathname}${search}${hash}`);
  return true;
}

/** Locale-aware card title, matching the gallery's display name. */
export function communityStyleDisplayName(style, locale = "en") {
  if (locale === "zh" && style?.nameZh) return style.nameZh;
  return style?.name || style?.nameZh || String(style?.id ?? "");
}

/**
 * Sort a filtered page. "Newest" is the catalog order because the style
 * records ship without timestamps; "name-asc" uses the visible title.
 */
export function sortCommunityStyles(entries, sort = "newest", locale = "en") {
  const list = Array.isArray(entries) ? [...entries] : [];
  if (normalizeCommunityStyleSort(sort) !== "name-asc") return list;
  const collator = new Intl.Collator(locale === "zh" ? "zh" : "en", {
    sensitivity: "base",
    numeric: true,
  });
  return list.sort(
    (a, b) =>
      collator.compare(
        communityStyleDisplayName(a, locale),
        communityStyleDisplayName(b, locale),
      ) || String(a?.id).localeCompare(String(b?.id)),
  );
}
