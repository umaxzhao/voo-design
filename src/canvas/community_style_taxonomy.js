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
export function filterCommunityStylesByKind(entries, kind = "all") {
  const list = Array.isArray(entries) ? entries : [];
  if (!kind || kind === "all") return [...list];
  return list.filter((entry) => classifyCommunityStyle(entry) === kind);
}
