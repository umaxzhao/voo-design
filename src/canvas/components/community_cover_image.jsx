import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { RefreshCw } from "lucide-react";
import { BRAND_REFERENCE_SETS } from "../brand_reference_sets.js";
import { useI18n } from "../use_i18n.js";
import EditorTooltip from "./editor_tooltip.jsx";

const MAX_AUTO_RETRIES = 2;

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

/** A failed network fetch must not leave a permanently broken card. */
export function retrySource(source, attempt) {
  if (!attempt) return source;
  const bust = (url) =>
    `${url}${url.includes("?") ? "&" : "?"}retry=${attempt}`;
  return {
    ...source,
    src: source.src ? bust(source.src) : source.src,
    srcSet: source.srcSet
      ? source.srcSet
          .split(",")
          .map((part) => {
            const [url, descriptor] = part.trim().split(/\s+/);
            return `${bust(url)}${descriptor ? ` ${descriptor}` : ""}`;
          })
          .join(", ")
      : source.srcSet,
  };
}

/**
 * Image with a bounded, visible retry. The element keeps its box while failed
 * (opacity only), so a broken cover never shifts the grid. Retries stop after
 * two automatic attempts; the button is always available, and coming back
 * online retries once more.
 */
export function RetryableImage({
  src,
  srcSet,
  sizes,
  className = "",
  alt = "",
  onError,
  onLoad,
  ...props
}) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const key = src ?? "";
  useEffect(() => {
    setAttempt(0);
    setFailed(false);
    setLoaded(false);
  }, [key]);
  useEffect(() => {
    if (!failed || attempt >= MAX_AUTO_RETRIES) return undefined;
    const timer = setTimeout(() => setAttempt((value) => value + 1), 1200 * (attempt + 1));
    return () => clearTimeout(timer);
  }, [failed, attempt]);
  useEffect(() => {
    if (!failed) return undefined;
    const onOnline = () => setAttempt((value) => value + 1);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [failed]);
  if (!src) return null;
  const source = retrySource({ src, srcSet, sizes }, attempt);
  return (
    <>
      {!loaded && !failed ? (
        <span
          aria-hidden="true"
          data-testid="community-cover-placeholder"
          className="pointer-events-none absolute inset-0 bg-white/[0.04]"
        />
      ) : null}
      <img
        {...props}
        {...source}
        alt={alt}
        className={`${className} ${failed ? "opacity-0" : ""}`}
        onError={(event) => {
          setFailed(true);
          setLoaded(false);
          onError?.(event);
        }}
        onLoad={(event) => {
          setFailed(false);
          setLoaded(true);
          onLoad?.(event);
        }}
      />
      {failed ? (
        <span
          data-testid="community-cover-fallback"
          className="absolute inset-0 z-10 flex items-center justify-center bg-neutral-900/85"
        >
          <EditorTooltip title={t("error.retry")}>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              aria-label={t("error.retry")}
              title={t("error.retry")}
              className="rounded-lg bg-white/10 p-2 text-neutral-200 outline-none transition-colors hover:bg-white/20 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            >
              <RefreshCw size={14} aria-hidden="true" />
            </button>
          </EditorTooltip>
        </span>
      ) : null}
    </>
  );
}

RetryableImage.propTypes = {
  src: PropTypes.string,
  srcSet: PropTypes.string,
  sizes: PropTypes.string,
  className: PropTypes.string,
  alt: PropTypes.string,
};

export default function CommunityCoverImage({ style, ...props }) {
  const source = coverImageProps(style);
  if (!source.src) return null;
  return <RetryableImage {...props} {...source} />;
}

CommunityCoverImage.propTypes = {
  style: PropTypes.object.isRequired,
};
