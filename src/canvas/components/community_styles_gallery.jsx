import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import CommunityImagePrompt from "./community_image_prompt.jsx";
import { COMMUNITY_STYLE_PRESETS } from "../editor/design_system_presets.js";
import { loadStringersCardMd } from "../editor/stringers_card_loader.js";
import { STRINGERS_APP_TYPES } from "../stringers_styles_index.js";
import { STRINGERS_BRAND_TYPES } from "../stringers_brands_index.js";
import { filterDesignSystems } from "./settings_design_systems.jsx";
import {
  COMMUNITY_STYLE_KINDS,
  classifyCommunityStyle,
  countCommunityStylesByKind,
  filterCommunityStylesByKind,
  nextCommunityStyleKind,
  readCommunityStyleKind,
  readCommunityStyleSort,
  sortCommunityStyles,
  syncCommunityStyleFiltersToUrl,
} from "../community_style_taxonomy.js";
import CommunityCoverImage, { RetryableImage, coverImageProps } from "./community_cover_image.jsx";

const PAGE_SIZE = 24;
const inspirationTypes = new Set(STRINGERS_APP_TYPES.map(item => item.slug));
const isInspiration = style => style.appTypes?.some(type => inspirationTypes.has(type));
export const UI_INSPIRATION = COMMUNITY_STYLE_PRESETS.filter(isInspiration);
const collections = {
  all: COMMUNITY_STYLE_PRESETS,
  brands: COMMUNITY_STYLE_PRESETS.filter(style => !isInspiration(style)),
  inspiration: UI_INSPIRATION,
};
const CHIP_BASE =
  "rounded-lg px-3 py-1.5 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 max-sm:min-h-11";
const CHIP_ACTIVE = `${CHIP_BASE} bg-white/10 text-white`;
const CHIP_IDLE = `${CHIP_BASE} text-neutral-400 hover:bg-white/5 hover:text-white`;
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-[#a7ffd4]/40";

function displayName(style, locale) {
  return locale === "zh" && style.nameZh ? style.nameZh : style.name;
}

/** The next preview index for a left/right key, wrapping at both ends. */
export function nextShotIndex(index, key, total) {
  if (total < 2) return 0;
  if (key === "ArrowRight") return (index + 1) % total;
  if (key === "ArrowLeft") return (index - 1 + total) % total;
  return index;
}

/** Cache-busted retry URL that keeps an existing query string intact. */
export function retryUrl(src, attempt) {
  if (!attempt || !src) return src;
  return `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}`;
}

/** The card an arrow key moves focus to, or the same index at an edge. */
export function nextCardIndex(index, key, columns, total) {
  const delta = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : key === "ArrowDown" ? columns : key === "ArrowUp" ? -columns : 0;
  if (!delta) return index;
  const next = index + delta;
  return next >= 0 && next < total ? next : index;
}

/** Arrow keys move focus between the gallery cards, Enter opens one. */
function handleCardKeyDown(event) {
  if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(event.key)) return;
  const buttons = [...(event.currentTarget.closest(".grid")?.querySelectorAll('[data-testid^="community-style-card"]') ?? [])];
  const index = buttons.indexOf(event.currentTarget);
  if (index < 0) return;
  const grid = event.currentTarget.closest(".grid");
  const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 1;
  const next = nextCardIndex(index, event.key, columns, buttons.length);
  if (next !== index) {
    event.preventDefault();
    buttons[next].focus();
  }
}

/** Vertical phone mockup stage matching ScreenBench Studio's gallery framing (dark-adapted). */
function ReferenceSet({ style, all = false }) {
  const { t } = useI18n();
  // The card uses the light 640-wide variant when the index provides one.
  // The detail view shows one full-size preview at a time and fetches the
  // others only when the reader switches to them.
  const [activeShot, setActiveShot] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const touchStart = useRef(null);
  const [failedSrc, setFailedSrc] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setActiveShot(0);
    setPaused(false);
    setFailedSrc(null);
    setAttempt(0);
  }, [style.id]);
  const carousel = all && style.id.startsWith("brand-") && style.previews.length > 1;
  useEffect(() => {
    if (!carousel || paused || hovered || failedSrc || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setActiveShot(index => (index + 1) % style.previews.length), 5500);
    return () => clearInterval(timer);
  }, [carousel, paused, hovered, failedSrc, style.previews.length]);
  const chooseShot = index => {
    setPaused(true);
    setFailedSrc(null);
    setActiveShot(index);
  };
  // The editor ships three WebP sizes per brand. Full PNGs live on the website.
  if (!all && coverImageProps(style).srcSet) {
    return (
      <div data-testid="community-style-stage" className="relative aspect-video overflow-hidden rounded-2xl bg-neutral-900">
        <CommunityCoverImage style={style} alt="" loading="lazy" decoding="async"
          className="aspect-video w-full object-cover object-top" />
      </div>
    );
  }
  const shots = all ? style.previews.map(shot =>
    style.id.startsWith("brand-") && shot.src.startsWith("community/brand-references/")
      ? { ...shot, src: new URL(shot.src, "https://voo.run/editor/").href } : shot
  ) : [style.cardPreview ? { label: "Card", src: style.cardPreview } : style.previews[0]];
  const current = Math.min(activeShot, shots.length - 1);
  const shotLabel = (label) => {
    const key = `welcome.community.shot.${String(label).toLowerCase()}`;
    const translated = t(key);
    return translated === key ? label : translated;
  };
  const visible = all ? [shots[current]] : shots;
  if (!visible.length || !visible[0]) return null;
  return (
    <div data-testid="community-style-stage" className="flex min-w-0 flex-col gap-2"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onTouchStart={event => { touchStart.current = event.touches[0]?.clientX; }}
      onTouchEnd={event => {
        const dx = event.changedTouches[0]?.clientX - touchStart.current;
        if (all && touchStart.current != null && Math.abs(dx) > 48)
          chooseShot(nextShotIndex(current, dx < 0 ? "ArrowRight" : "ArrowLeft", shots.length));
        touchStart.current = null;
      }}>
      {visible.map((shot) => (
        <figure key={shot.src} className="overflow-hidden rounded-2xl bg-neutral-900">
          <img
            src={retryUrl(shot.src, failedSrc === shot.src ? attempt : 0)}
            alt={all ? shot.label : ""}
            loading="lazy"
            decoding="async"
            onError={() => setFailedSrc(shot.src)}
            onLoad={() => setFailedSrc((current) => (current === shot.src ? null : current))}
            ref={(element) => {
              // A fast local 404 can fail before React attaches onError, so
              // also read the element's own state when it mounts.
              if (element?.complete && element.naturalWidth === 0) {
                setFailedSrc((current) => (current === shot.src ? current : shot.src));
              }
            }}
            className={carousel ? "block aspect-video max-h-[55vh] w-full bg-neutral-950 object-contain" : "aspect-video w-full object-cover"}
          />
          {all && failedSrc === shot.src && (
            <div role="alert" className="flex items-center gap-2 px-2 py-1.5 text-[11px] text-neutral-400">
              <span>{t("welcome.community.imageFailed")}</span>
              <button
                type="button"
                onClick={(event) => {
                  // The alert can sit inside the card button; keep the retry
                  // from also opening the style dialog.
                  event.preventDefault();
                  event.stopPropagation();
                  setAttempt((value) => value + 1);
                }}
                className={`rounded-md border border-white/15 px-2 py-1 text-[11px] text-neutral-200 ${FOCUS_RING} transition-colors hover:bg-white/10`}
              >
                {t("welcome.community.retry")}
              </button>
            </div>
          )}
          {all && shots.length === 1 && (
            <figcaption className="px-2 py-1 text-[10px] text-neutral-400">{shotLabel(shot.label)}</figcaption>
          )}
        </figure>
      ))}
      {all && !carousel && <CommunityImagePrompt key={shots[current].src} src={shots[current].src} />}
      {all && shots.length > 1 && (
        <div
          role="group"
          aria-label={t("welcome.community.previewImage")}
          onKeyDown={(event) => {
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
            event.preventDefault();
            const next = nextShotIndex(current, event.key, shots.length);
            chooseShot(next);
            event.currentTarget.querySelectorAll("button")[next]?.focus();
          }}
          className="flex flex-wrap justify-center gap-1"
        >
          {shots.map((shot, index) => (
            <button
              key={shot.src}
              type="button"
              aria-pressed={index === current}
              onClick={() => chooseShot(index)}
              onFocus={() => setPaused(true)}
              className={`h-8 rounded-lg px-3 text-[11px] ${FOCUS_RING} transition-colors ${
                index === current ? "bg-white/15 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"
              }`}
            >
              {shotLabel(shot.label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PhoneStage({ style, tall = false, shots = false }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [style.id, style.coverImage]);
  if (style.previews?.length) return <ReferenceSet style={style} all={shots} />;
  const colors = style.designTokens?.colors ?? {};
  const canvasColor = colors.canvas || "#171717";
  const surfaceColor = colors.surface || "#262626";
  const actionColor = colors.action || "#ffffff";
  const textColor = colors.text || "#f5f5f5";
  const mutedColor = colors.textMuted || "#a3a3a3";

  return (
    <div
      data-testid="community-style-stage"
      className={`relative flex w-full items-center justify-center overflow-hidden rounded-2xl bg-neutral-900 px-5 py-4 transition-colors group-hover:bg-neutral-800 ${
        tall ? "h-80 sm:h-96" : "aspect-[4/5]"
      }`}
    >
      <div className="relative aspect-[9/19] h-full max-w-full overflow-hidden rounded-3xl border border-white/15 bg-black p-1 shadow-pop">
        <div
          className="relative size-full overflow-hidden rounded-2xl"
          style={{ backgroundColor: canvasColor }}
        >
          {/* Miniature app screen fallback when a style has no preview image yet. */}
          <div className="flex size-full flex-col gap-2 p-3 pt-6">
            <div className="h-2.5 w-14 rounded-full" style={{ backgroundColor: textColor, opacity: 0.85 }} />
            <div className="h-1.5 w-20 rounded-full" style={{ backgroundColor: mutedColor, opacity: 0.55 }} />
            <div className="mt-1 flex-1 rounded-xl p-2.5" style={{ backgroundColor: surfaceColor }}>
              <div className="h-2 w-12 rounded-full" style={{ backgroundColor: textColor, opacity: 0.7 }} />
              <div className="mt-2 h-6 w-full rounded-lg" style={{ backgroundColor: actionColor }} />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="h-10 rounded-lg" style={{ backgroundColor: surfaceColor }} />
              <div className="h-10 rounded-lg" style={{ backgroundColor: surfaceColor }} />
            </div>
          </div>

          {style.coverImage && !failed && (
            <CommunityCoverImage
              style={style}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="absolute inset-0 size-full object-cover object-top"
            />
          )}

          {/* Subtle Dynamic Island notch */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1.5 h-1.5 w-9 -translate-x-1/2 rounded-full bg-black"
          />
        </div>
      </div>
    </div>
  );
}

export function StyleDialog({ style, locale, t, onClose, onUse }) {
  const dialogRef = useRef(null);
  const returnFocusRef = useRef(typeof document !== "undefined" ? document.activeElement : null);
  const closeDialog = () => {
    const target = returnFocusRef.current;
    onClose();
    requestAnimationFrame(() => target?.focus?.({ preventScroll: true }));
  };
  const [promptText, setPromptText] = useState("");
  const [loadingPrompt, setLoadingPrompt] = useState(Boolean(style?.cardUrl));
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    let active = true;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const fallback = typeof style?.designMd === "string" ? style.designMd : "";
    if (!style?.cardUrl) {
      setPromptText(fallback);
      setLoadingPrompt(false);
      return undefined;
    }
    setLoadingPrompt(true);
    loadStringersCardMd(style, { signal: controller?.signal })
      .then((md) => {
        if (!active) return;
        setPromptText(md || fallback);
        setLoadingPrompt(false);
      })
      .catch(() => {
        if (!active) return;
        setPromptText(fallback);
        setLoadingPrompt(false);
      });
    return () => {
      active = false;
      controller?.abort();
    };
  }, [style]);

  const title = displayName(style, locale);
  const colors = Object.values(style.designTokens?.colors ?? {}).slice(0, 6);
  const subtitle = locale === "zh" ? style.taglineZh || style.tagline : style.tagline || style.taglineZh;

  const handleCopyPrompt = async () => {
    if (!promptText) return;
    try {
      await navigator.clipboard?.writeText(promptText);
      setCopyFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // The clipboard can be blocked (permissions, insecure context).
      setCopied(false);
      setCopyFailed(true);
      setTimeout(() => setCopyFailed(false), 2500);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      onCancel={(event) => { event.preventDefault(); closeDialog(); }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const nodes = [...event.currentTarget.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.getClientRects().length);
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }}
      aria-labelledby="style-dialog-title"
      data-testid="community-style-dialog"
      onClick={(event) => { if (event.target === event.currentTarget) closeDialog(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-4xl max-h-[86vh] overflow-y-auto overscroll-contain rounded-2xl bg-neutral-900 p-0 text-white shadow-panel backdrop:bg-black/75"
    >
      <div className="flex items-center gap-3 px-5 py-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 id="style-dialog-title" className="truncate text-xs font-medium">{title}</h2>
          <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] text-neutral-300">
            {style.mode === "dark" ? t("designSystems.modeDark") : t("designSystems.modeLight")}
          </span>
        </div>
        <button
          type="button"
          data-testid="use-design-style"
          onClick={() => onUse(style, promptText)}
          className="shrink-0 rounded-lg bg-white px-4 py-2 text-xs font-medium text-black transition-colors hover:bg-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 max-sm:min-h-11"
        >
          {t("welcome.community.useStyle")}
        </button>
        <button
          type="button"
          autoFocus
          onClick={closeDialog}
          aria-label={t("welcome.community.close")}
          className="rounded-lg p-1 text-neutral-400 hover:bg-white/10 hover:text-white max-sm:flex max-sm:size-11 max-sm:items-center max-sm:justify-center"
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>
      {style.id.startsWith("brand-") && (
        <div className="px-5 pb-4" data-testid="community-brand-carousel">
          <PhoneStage style={style} tall shots />
        </div>
      )}
      <div className="grid grid-cols-1 gap-5 px-5 pb-5 md:grid-cols-[260px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          {!style.id.startsWith("brand-") && <PhoneStage style={style} tall shots />}
          {!style.previews?.length && style.coverImage && <CommunityImagePrompt key={style.id} src={style.coverImage} />}
          <div className="flex flex-wrap items-center gap-1.5">
            {colors.map((hex, i) => (
              <span
                key={`${hex}-${i}`}
                title={hex}
                className="size-4 rounded-full border border-white/15"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          {subtitle && <p className="text-xs leading-relaxed text-neutral-200">{subtitle}</p>}
          {style.fits && <p className="text-[11px] leading-relaxed text-neutral-400">{style.fits}</p>}
          {(style.designMdUrl || style.cardUrl) && (
            <a
              href={style.designMdUrl || style.cardUrl}
              target="_blank"
              rel="noreferrer"
              className="w-fit rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-white max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
            >
              {t("welcome.community.designSpec")}
            </a>
          )}
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-4">
          <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-neutral-950 p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                {t("welcome.community.promptLabel")}
              </span>
              <button
                type="button"
                data-testid="copy-design-style-prompt"
                disabled={!promptText}
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-white disabled:opacity-40 max-sm:min-h-11"
              >
                {copied ? <Check size={11} /> : <Copy size={11} />}
                <span role={copyFailed ? "alert" : undefined} className={copyFailed ? "text-rose-400" : undefined}>
                  {copied ? t("welcome.community.copied") : copyFailed ? t("welcome.community.copyFailed") : t("welcome.community.copyContent")}
                </span>
              </button>
            </div>
            <pre
              data-testid="design-style-prompt-content"
              tabIndex={0}
              aria-label={t("welcome.community.promptSection")}
              className="max-h-[420px] overflow-y-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-neutral-200 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
            >
              {loadingPrompt && !promptText ? t("common.loading") : promptText}
            </pre>
          </div>
        </div>
      </div>
    </dialog>
  );
}

export default function CommunityStylesGallery({
  collection = "all",
  inspirationCategory = "all",
  hideEmpty = false,
  searchQuery = "",
  onClearSearch,
  onSelectDesignStyle,
}) {
  const { t, locale } = useI18n();
  const inspiration = collection === "inspiration";
  const presets = collections[collection];
  const [localCategory, setCategory] = useState("all");
  const category = inspiration && inspirationCategory !== "all" ? inspirationCategory : localCategory;
  const [mode, setMode] = useState("all");
  const [kind, setKind] = useState(() => collection === "all" ? readCommunityStyleKind(globalThis.location?.search) : "all");
  const [sort, setSort] = useState(() => readCommunityStyleSort(globalThis.location?.search));
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeStyle, setActiveStyle] = useState(null);
  const [query, setQuery] = useState(searchQuery);
  const searchInputRef = useRef(null);

  useEffect(() => {
    setQuery(searchQuery);
  }, [searchQuery]);

  const dialogTriggerRef = useRef(null);
  const kindButtonsRef = useRef([]);
  const gridRef = useRef(null);
  const cardRefs = useRef(new Map());
  const [activeCardId, setActiveCardId] = useState(null);

  const openStyleDialog = (style, event) => {
    dialogTriggerRef.current = event.currentTarget;
    setActiveStyle(style);
  };

  // Escape, the close button and the backdrop all return focus to the card
  // that opened the dialog; "Use" navigates away instead.
  const closeStyleDialog = () => {
    setActiveStyle(null);
    const trigger = dialogTriggerRef.current;
    dialogTriggerRef.current = null;
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  };

  const facetStyles = useMemo(
    () => filterDesignSystems(presets, { category, mode, query, t }),
    [presets, category, mode, query, t],
  );
  const filtered = useMemo(
    () => filterCommunityStylesByKind(facetStyles, kind),
    [facetStyles, kind],
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [category, mode, kind, sort, query]);

  // A reload restores the kind and sort filters from the query string.
  useEffect(() => {
    if (!inspiration) syncCommunityStyleFiltersToUrl({ kind, sort });
  }, [inspiration, kind, sort]);

  const sortedStyles = useMemo(
    () => sortCommunityStyles(filtered, sort, locale),
    [filtered, sort, locale],
  );
  const visible = sortedStyles.slice(0, visibleCount);
  const visibleIds = useMemo(() => visible.map((style) => style.id), [visible]);
  // Roving tab stop: keep the remembered card while it is visible, otherwise
  // fall back to the first card after a filter change.
  const activeVisibleCardId = visibleIds.includes(activeCardId)
    ? activeCardId
    : (visibleIds[0] ?? null);

  useEffect(() => {
    if (activeCardId !== activeVisibleCardId) setActiveCardId(activeVisibleCardId);
  }, [activeCardId, activeVisibleCardId]);

  const focusCard = (index) => {
    const next = visible[index];
    if (!next) return;
    setActiveCardId(next.id);
    cardRefs.current.get(next.id)?.focus();
  };

  const handleCardKeyDown = (event, index) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const columns = gridRef.current
      ? getComputedStyle(gridRef.current).gridTemplateColumns.split(" ").filter(Boolean).length
      : 1;
    let next = null;
    if (event.key === "ArrowRight") next = index + 1;
    else if (event.key === "ArrowLeft") next = index - 1;
    else if (event.key === "ArrowDown") next = index + columns;
    else if (event.key === "ArrowUp") next = index - columns;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visible.length - 1;
    else return;
    event.preventDefault();
    focusCard(next);
  };
  const modeOptions = [
    { id: "all", label: t("designSystems.modeAll") },
    { id: "light", label: t("designSystems.modeLight") },
    { id: "dark", label: t("designSystems.modeDark") },
  ];
  const kindCounts = useMemo(
    () => countCommunityStylesByKind(facetStyles),
    [facetStyles],
  );
  const sortOptions = [
    { id: "newest", label: t("welcome.community.sortNewest") },
    { id: "name-asc", label: t("welcome.community.sortNameAsc") },
  ];
  const kindOptions = [
    { id: "all", label: t("welcome.community.styleKindAll"), count: kindCounts.all },
    {
      id: COMMUNITY_STYLE_KINDS.DESIGN_STYLE,
      label: t("welcome.community.styleKindDesignStyle"),
      count: kindCounts[COMMUNITY_STYLE_KINDS.DESIGN_STYLE],
    },
    {
      id: COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM,
      label: t("welcome.community.styleKindDesignSystem"),
      count: kindCounts[COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM],
    },
  ];
  const emptyStateKey =
    kind === COMMUNITY_STYLE_KINDS.DESIGN_SYSTEM
      ? "welcome.community.noDesignSystems"
      : kind === COMMUNITY_STYLE_KINDS.DESIGN_STYLE
        ? "welcome.community.noDesignStyles"
        : "designSystems.noMatch";

  const handleKindKeyDown = (event) => {
    const ids = kindOptions.map((opt) => opt.id);
    const nextKind = nextCommunityStyleKind(kind, event.key, ids);
    if (nextKind === null) return;
    event.preventDefault();
    event.stopPropagation();
    setKind(nextKind);
    kindButtonsRef.current[ids.indexOf(nextKind)]?.focus();
  };

  const [applyError, setApplyError] = useState(false);

  const clearFilters = () => {
    onClearSearch?.();
    setQuery("");
    setCategory("all");
    setMode("all");
    setKind("all");
    setSort("newest");
    searchInputRef.current?.focus();
  };

  const handleUse = async (style, prompt = style.designMd) => {
    setActiveStyle(null);
    setApplyError(false);
    try {
      await onSelectDesignStyle?.(style, prompt);
    } catch (error) {
      console.error("[VOO] Failed to apply design style to canvas:", error);
      setApplyError(true);
    }
  };

  if (hideEmpty && !filtered.length) return null;
  return (
    <div className="space-y-5" data-testid="community-styles-gallery">
      {collection === "all" && <div className="relative" data-testid="community-style-search">
        <svg className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="7" />
          <path d="m16 16 5 5" />
        </svg>
        <input
          type="search"
          ref={searchInputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setQuery("");
              event.currentTarget.blur();
            }
          }}
          placeholder={t("welcome.community.searchStyles")}
          aria-label={t("welcome.community.searchStyles")}
          enterKeyHint="search"
          autoComplete="off"
          className={`h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-10 pr-12 text-xs text-white placeholder:text-neutral-400 voo-focus-ring transition-colors focus-visible:border-[#a7ffd4]/50`}
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              searchInputRef.current?.focus();
            }}
            aria-label={t("welcome.community.clearSearch")}
            className={`absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-xl text-neutral-400 ${FOCUS_RING} transition-colors hover:text-white`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        ) : null}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("welcome.community.categories")}>
          <button
            type="button"
            aria-pressed={category === "all"}
            data-testid="community-style-cat-all"
            onClick={() => setCategory("all")}
            className={category === "all" ? CHIP_ACTIVE : CHIP_IDLE}
          >
            {t("welcome.community.all")}
          </button>
          {collection !== "brands" && STRINGERS_APP_TYPES.map((item) => (
            <button
              key={item.slug}
              type="button"
              aria-pressed={category === item.slug}
              data-testid={`community-style-cat-${item.slug}`}
              onClick={() => setCategory(item.slug)}
              className={category === item.slug ? CHIP_ACTIVE : CHIP_IDLE}
            >
              {locale === "zh" ? item.zh : item.en}
            </button>
          ))}
          {!inspiration && STRINGERS_BRAND_TYPES.map((item) => (
            <button
              key={item.slug}
              type="button"
              aria-pressed={category === item.slug}
              data-testid={`community-style-cat-${item.slug}`}
              onClick={() => setCategory(item.slug)}
              className={category === item.slug ? CHIP_ACTIVE : CHIP_IDLE}
            >
              {locale === "zh" ? item.zh : item.en}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-0.5"
            role="group"
            aria-label={t("welcome.community.sort")}
          >
            {sortOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={sort === opt.id}
                data-testid={`community-style-sort-${opt.id}`}
                onClick={() => setSort(opt.id)}
                className={sort === opt.id ? CHIP_ACTIVE : CHIP_IDLE}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {collection === "all" && <div
            className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-0.5"
            role="group"
            aria-label={t("welcome.community.styleKinds")}
          >
            {kindOptions.map((opt, index) => (
              <button
                key={opt.id}
                ref={(node) => {
                  kindButtonsRef.current[index] = node;
                }}
                type="button"
                aria-pressed={kind === opt.id}
                tabIndex={kind === opt.id ? 0 : -1}
                data-testid={`community-style-kind-${opt.id}`}
                data-count={opt.count}
                onClick={() => setKind(opt.id)}
                onKeyDown={handleKindKeyDown}
                className={kind === opt.id ? CHIP_ACTIVE : CHIP_IDLE}
              >
                {opt.label} ({opt.count})
              </button>
            ))}
          </div>}
          <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-0.5" role="group">
            {modeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={mode === opt.id}
                data-testid={`community-style-mode-${opt.id}`}
                onClick={() => setMode(opt.id)}
                className={mode === opt.id ? CHIP_ACTIVE : CHIP_IDLE}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span
            className="text-[11px] font-mono text-neutral-400"
            data-testid="community-styles-count"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {filtered.length} / {presets.length}
          </span>
        </div>
      </div>

      {applyError ? (
        <p role="alert" className="text-xs text-[color:var(--voo-error)]">
          {t("welcome.community.applyFailed")}
        </p>
      ) : null}
      {filtered.length === 0 ? (
        <div
          data-testid="community-styles-empty"
          className="flex flex-col items-center gap-3 rounded-xl bg-neutral-900 px-6 py-12 text-center text-xs text-neutral-400"
        >
          <p role="status">{t(emptyStateKey)}</p>
          <button
            type="button"
            data-testid="community-styles-clear-filters"
            onClick={clearFilters}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-neutral-100 transition-colors hover:bg-white/20 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("welcome.community.reset")}
          </button>
          <span hidden data-testid="community-style-clear-filters" />
        </div>
      ) : (
        <>
          <div
            ref={gridRef}
            className="grid grid-cols-2 gap-x-5 gap-y-6 md:grid-cols-3 xl:grid-cols-4"
          >
            {visible.map((style, index) => {
              const title = displayName(style, locale);
              const subtitle = locale === "zh" ? style.taglineZh || style.tagline : style.tagline || style.taglineZh;
              return (
                <article
                  key={style.id}
                  data-style-kind={classifyCommunityStyle(style)}
                  className="group flex flex-col gap-2.5 text-left"
                >
                  <button
                    type="button"
                    ref={(node) => {
                      if (node) cardRefs.current.set(style.id, node);
                      else cardRefs.current.delete(style.id);
                    }}
                    tabIndex={style.id === activeVisibleCardId ? 0 : -1}
                    data-testid={`community-style-card-${style.id}`}
                    aria-label={title}
                    onFocus={() => setActiveCardId(style.id)}
                    onClick={(event) => openStyleDialog(style, event)}
                    onKeyDown={(event) => handleCardKeyDown(event, index)}
                    className="block w-full rounded-2xl text-left outline-none transition-shadow hover:ring-1 hover:ring-white/15 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                  >
                    <PhoneStage style={style} />
                  </button>
                  <div className="flex items-center justify-between gap-2 px-1">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-neutral-100">{title}</span>
                        {style.sourceName && (
                          <span className="shrink-0 text-[10px] text-neutral-400">{style.sourceName}</span>
                        )}
                      </div>
                      {subtitle && <span className="block truncate text-[11px] text-neutral-400">{subtitle}</span>}
                    </div>
                    <button
                      type="button"
                      data-testid={`community-style-use-${style.id}`}
                      onClick={() => void handleUse(style)}
                      className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/20 max-sm:min-h-11 max-sm:min-w-11"
                    >
                      {t("welcome.community.useTemplate")}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {visibleCount < filtered.length && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                data-testid="community-styles-load-more"
                onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs text-neutral-100 transition-colors hover:bg-white/[0.14] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 max-sm:min-h-11"
              >
                {t("welcome.community.loadMoreStyles")} ({filtered.length - visibleCount})
              </button>
            </div>
          )}
        </>
      )}

      {activeStyle && (
        <StyleDialog
          style={activeStyle}
          locale={locale}
          t={t}
          onClose={closeStyleDialog}
          onUse={handleUse}
        />
      )}
    </div>
  );
}
