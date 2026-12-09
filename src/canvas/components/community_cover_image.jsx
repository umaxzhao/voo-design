import PropTypes from "prop-types";
import { BRAND_REFERENCE_SETS } from "../brand_reference_sets.js";

/**
 * The card's cover source. Cards ask for a small responsive WebP set; the
 * style dialog renders `previews` instead, so the full-size screenshot is only
 * fetched when the user actually opens the style.
 */
export function coverImageProps(style) {
  // Community cards carry the catalog id (`brand-figma`); the reference set is
  // keyed by the brand slug (`figma`).
  const key =
    style?.slug ||
    style?.upstreamSlug ||
    (typeof style?.id === "string" ? style.id.replace(/^brand-/, "") : null);
  const set = key ? BRAND_REFERENCE_SETS[key] : null;
  const src = style?.coverImage || set?.coverImage || style?.previews?.[0]?.src;
  if (!src) return {};
  const srcSet = set?.coverImageSrcSet;
  return {
    src,
    ...(srcSet ? { srcSet, sizes: set.coverImageSizes } : {}),
  };
}

export default function CommunityCoverImage({ style, ...props }) {
  const source = coverImageProps(style);
  if (!source.src) return null;
  return <img {...props} {...source} />;
}

CommunityCoverImage.propTypes = {
  style: PropTypes.object.isRequired,
};
