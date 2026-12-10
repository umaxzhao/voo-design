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
  if (!location || typeof history?.replaceState !== "function") return false;
  const search = withCommunityStyleKind(location.search, kind);
  if (search === location.search) return false;
  const hash = location.hash ?? "";
  history.replaceState(history.state ?? null, "", `${location.pathname}${search}${hash}`);
  return true;
}
