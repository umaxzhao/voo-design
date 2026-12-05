import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { BUILT_IN_DESIGN_SYSTEMS } from "../editor/design_system_presets.js";
import { STRINGERS_APP_TYPES } from "../stringers_styles_index.js";
import { filterDesignSystems } from "./settings_design_systems.jsx";

const PAGE_SIZE = 24;
const CHIP_BASE =
  "rounded-lg px-3 py-1.5 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40";
const CHIP_ACTIVE = `${CHIP_BASE} bg-white/10 text-white`;
const CHIP_IDLE = `${CHIP_BASE} text-neutral-400 hover:bg-white/5 hover:text-white`;

function StyleCover({ style }) {
  const [failed, setFailed] = useState(false);
  const colors = Object.values(style.designTokens?.colors ?? {}).slice(0, 5);
  useEffect(() => setFailed(false), [style.id, style.coverImage]);

  return (
    <div className="relative flex aspect-[9/16] w-full items-center justify-center gap-1.5 overflow-hidden bg-neutral-950">
      {colors.map((color, idx) => (
        <span
          key={`${color}-${idx}`}
          className="size-5 rounded-full"
          style={{ backgroundColor: color }}
        />
      ))}
      {style.coverImage && !failed && (
        <img
          src={style.coverImage}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover object-top"
        />
      )}
    </div>
  );
}

function StyleDialog({ style, locale, t, onClose, onUse }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const colors = Object.values(style.designTokens?.colors ?? {}).slice(0, 6);
  const subtitle = locale === "zh" ? style.taglineZh || style.tagline : style.tagline || style.taglineZh;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="style-dialog-title"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-neutral-900 p-0 text-white shadow-panel backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between px-5 py-4">
        <h2 id="style-dialog-title" className="text-xs font-medium">{style.name}</h2>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label={t("welcome.community.close")}
          className="rounded-lg p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>
      <div className="mx-auto w-56 sm:w-64 overflow-hidden rounded-xl">
        <StyleCover style={style} />
      </div>
      <div className="flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {colors.map((hex, i) => (
            <span
              key={`${hex}-${i}`}
              title={hex}
              className="size-4 rounded-full border border-white/15"
              style={{ backgroundColor: hex }}
            />
          ))}
          <span className="ml-1 rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] text-neutral-300">
            {style.mode === "dark" ? t("designSystems.modeDark") : t("designSystems.modeLight")}
          </span>
        </div>
        {subtitle && <p className="text-xs text-neutral-200">{subtitle}</p>}
        {style.fits && <p className="text-[11px] text-neutral-400">{style.fits}</p>}
        <div className="flex items-center justify-between pt-2">
          {style.sourceUrl ? (
            <a
              href={style.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-neutral-400 underline decoration-white/20 underline-offset-2 hover:text-neutral-200"
            >
              {t("designSystems.reference", { source: style.sourceName || "Stringers" })}
            </a>
          ) : <span />}
          <button
            type="button"
            data-testid="use-design-style"
            onClick={() => onUse(style)}
            className="rounded-lg bg-white px-4 py-2 text-xs font-medium text-black transition-colors hover:bg-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            {t("welcome.community.useStyle")}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default function CommunityStylesGallery({ searchQuery = "", onSelectDesignStyle }) {
  const { t, locale } = useI18n();
  const [category, setCategory] = useState("all");
  const [mode, setMode] = useState("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeStyle, setActiveStyle] = useState(null);

  const filtered = useMemo(
    () => filterDesignSystems(BUILT_IN_DESIGN_SYSTEMS, { category, mode, query: searchQuery, t }),
    [category, mode, searchQuery, t],
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [category, mode, searchQuery]);

  const visible = filtered.slice(0, visibleCount);
  const modeOptions = [
    { id: "all", label: t("designSystems.modeAll") },
    { id: "light", label: t("designSystems.modeLight") },
    { id: "dark", label: t("designSystems.modeDark") },
  ];

  const handleUse = (style) => {
    setActiveStyle(null);
    onSelectDesignStyle?.(style);
  };

  return (
    <div className="space-y-4" data-testid="community-styles-gallery">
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
          {STRINGERS_APP_TYPES.map((item) => (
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
        <div className="flex items-center gap-2">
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
          <span className="text-[11px] font-mono text-neutral-400" data-testid="community-styles-count">
            {filtered.length} / {BUILT_IN_DESIGN_SYSTEMS.length}
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-neutral-900 px-6 py-12 text-center text-xs text-neutral-400">
          {t("designSystems.noMatch")}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visible.map((style) => {
              const subtitle = locale === "zh" ? style.taglineZh || style.tagline : style.tagline || style.taglineZh;
              return (
                <button
                  key={style.id}
                  type="button"
                  data-testid={`community-style-card-${style.id}`}
                  onClick={() => setActiveStyle(style)}
                  className="group flex flex-col overflow-hidden rounded-xl bg-neutral-900 text-left outline-none transition-colors hover:bg-neutral-800 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                >
                  <StyleCover style={style} />
                  <div className="flex flex-col gap-0.5 px-3 py-2.5">
                    <span className="truncate text-xs font-medium text-neutral-100">{style.name}</span>
                    {subtitle && <span className="truncate text-[11px] text-neutral-400">{subtitle}</span>}
                  </div>
                </button>
              );
            })}
          </div>
          {visibleCount < filtered.length && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                data-testid="community-styles-load-more"
                onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs text-neutral-100 transition-colors hover:bg-white/[0.14] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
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
          onClose={() => setActiveStyle(null)}
          onUse={handleUse}
        />
      )}
    </div>
  );
}
