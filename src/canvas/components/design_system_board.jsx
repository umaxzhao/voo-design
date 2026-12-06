import PropTypes from "prop-types";
import {
  ArrowRight,
  Bell,
  Check,
  Layers,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useI18n } from "../use_i18n.js";

const COLOR_ROLES = [
  ["canvas", "designSystems.board.roleCanvas", "#141414"],
  ["surface", "designSystems.board.roleSurface", "#1e1e1e"],
  ["surfaceMuted", "designSystems.board.roleMuted", "#262626"],
  ["action", "designSystems.board.rolePrimary", "#ffffff"],
  ["text", "designSystems.board.roleText", "#f5f5f5"],
  ["textMuted", "designSystems.board.roleTextMuted", "#8c8c8c"],
  ["divider", "designSystems.board.roleDivider", "#333333"],
];

const ICON_SIZES = [
  { size: 14, label: "14px", Icon: Search },
  { size: 16, label: "16px", Icon: Bell },
  { size: 20, label: "20px", Icon: Layers },
  { size: 24, label: "24px", Icon: LayoutGrid },
];

const SAMPLE_ICONS = [Sparkles, Layers, LayoutGrid, SlidersHorizontal, Search, Check];

function clampPx(val, fallback, min, max) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Google Stitch–style visual Design Board for the selected design system.
 * Renders live palette swatches, typography scale, icon styles & sizes,
 * spacing/radius rhythm, and interactive-looking component specimens directly
 * from the active tokens.
 */
export default function DesignSystemBoard({ name, tagline = "", mode = "", tokens }) {
  const { t } = useI18n();
  const c = tokens?.colors ?? {};
  const canvas = c.canvas || c.background || "#141414";
  const surface = c.surface || c.card || "#1d1d1f";
  const surfaceMuted = c.surfaceMuted || c.muted || "#262629";
  const text = c.text || c.foreground || "#f5f5f5";
  const textMuted = c.textMuted || c.secondary || "#8e8e93";
  const primary = c.action || c.primary || c.accent || "#ffffff";
  const primaryText = c.actionText || c.primaryText || "#000000";
  const divider = c.divider || c.border || "rgba(255,255,255,0.12)";

  const typeScale = Array.isArray(tokens?.typeScale) && tokens.typeScale.length
    ? tokens.typeScale
    : [12, 14, 16, 20, 28, 40];
  const displayPx = typeScale[typeScale.length - 1] ?? 40;
  const headingPx = typeScale[Math.max(0, typeScale.length - 3)] ?? 20;
  const bodyPx = typeScale[Math.min(1, typeScale.length - 1)] ?? 14;
  const captionPx = typeScale[0] ?? 12;

  const radius = tokens?.radius ?? {};
  const controlR = clampPx(radius.control ?? tokens?.components?.button?.radius, 8, 0, 24);
  const cardR = clampPx(radius.card ?? tokens?.components?.card?.radius, 12, 0, 28);
  const panelR = clampPx(radius.panel, 16, 0, 32);
  const buttonH = clampPx(tokens?.components?.button?.height, 34, 24, 48);
  const inputH = clampPx(tokens?.components?.input?.height, 34, 24, 48);

  const spacing = (Array.isArray(tokens?.spacing) ? tokens.spacing : [4, 8, 12, 16, 24, 32])
    .filter((v) => Number(v) > 0)
    .slice(0, 6);

  const swatches = COLOR_ROLES.map(([key, labelKey, fallback]) => ({
    key,
    label: t(labelKey),
    color: c[key] || (key === "action" ? primary : fallback),
  }));

  return (
    <div
      data-testid="design-system-board"
      className="flex flex-col gap-4 overflow-hidden rounded-2xl p-4"
      style={{
        backgroundColor: canvas,
        color: text,
        border: `1px solid ${divider}`,
      }}
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-baseline justify-between gap-2 pb-3"
        style={{ borderBottom: `1px solid ${divider}` }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[15px] font-semibold tracking-tight" style={{ color: text }}>
              {name}
            </span>
            {mode ? (
              <span
                className="rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase"
                style={{
                  backgroundColor: surfaceMuted,
                  color: textMuted,
                  border: `1px solid ${divider}`,
                }}
              >
                {mode}
              </span>
            ) : null}
          </div>
          {tagline ? (
            <p className="mt-0.5 truncate text-xs" style={{ color: textMuted }}>
              {tagline}
            </p>
          ) : null}
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: textMuted }}>
          {t("designSystems.board.badge")}
        </span>
      </div>

      {/* 1. Color Palette */}
      <div className="flex flex-col gap-2" data-testid="design-board-palette">
        <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: textMuted }}>
          {t("designSystems.board.palette")}
        </span>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {swatches.map((swatch) => (
            <div
              key={swatch.key}
              className="flex flex-col gap-1 overflow-hidden p-1.5"
              style={{
                backgroundColor: surface,
                borderRadius: `${Math.min(cardR, 12)}px`,
                border: `1px solid ${divider}`,
              }}
            >
              <div
                className="h-8 w-full"
                style={{
                  backgroundColor: swatch.color,
                  borderRadius: `${Math.min(controlR, 8)}px`,
                  border: `1px solid ${divider}`,
                }}
              />
              <span className="truncate text-[10px] font-medium" style={{ color: text }}>
                {swatch.label}
              </span>
              <span className="truncate font-mono text-[9px] uppercase" style={{ color: textMuted }}>
                {swatch.color}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Typography + Icons side-by-side */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Typography Specimen */}
        <div
          data-testid="design-board-typography"
          className="flex flex-col justify-between gap-2.5 p-3.5"
          style={{
            backgroundColor: surface,
            borderRadius: `${cardR}px`,
            border: `1px solid ${divider}`,
          }}
        >
          <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: textMuted }}>
            {t("designSystems.board.typography")}
          </span>
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="truncate font-semibold leading-none tracking-tight"
                style={{ fontSize: `${clampPx(displayPx, 28, 20, 30)}px`, color: text }}
              >
                Aa {t("designSystems.board.sampleDisplay")}
              </span>
              <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: textMuted }}>
                {displayPx}px
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="truncate font-medium leading-snug"
                style={{ fontSize: `${clampPx(headingPx, 17, 14, 20)}px`, color: text }}
              >
                {t("designSystems.board.sampleHeading")}
              </span>
              <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: textMuted }}>
                {headingPx}px
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="line-clamp-2 leading-relaxed"
                style={{ fontSize: `${clampPx(bodyPx, 12, 11, 14)}px`, color: textMuted }}
              >
                {t("designSystems.board.sampleBody")}
              </span>
              <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: textMuted }}>
                {bodyPx}px
              </span>
            </div>
          </div>
          <div
            className="flex flex-wrap items-center gap-1.5 pt-2 font-mono text-[10px] tabular-nums"
            style={{ borderTop: `1px solid ${divider}`, color: textMuted }}
          >
            {typeScale.slice(0, 6).map((px, i) => (
              <span
                key={`${px}-${i}`}
                className="rounded-md px-1.5 py-0.5"
                style={{ backgroundColor: surfaceMuted }}
              >
                {px}px
              </span>
            ))}
          </div>
        </div>

        {/* Icons Style & Size Scale */}
        <div
          data-testid="design-board-icons"
          className="flex flex-col justify-between gap-2.5 p-3.5"
          style={{
            backgroundColor: surface,
            borderRadius: `${cardR}px`,
            border: `1px solid ${divider}`,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: textMuted }}>
              {t("designSystems.board.icons")}
            </span>
            <span className="font-mono text-[10px]" style={{ color: textMuted }}>
              stroke 1.5px
            </span>
          </div>

          {/* Icon sizes 14 / 16 / 20 / 24 */}
          <div className="grid grid-cols-4 gap-2">
            {ICON_SIZES.map(({ size, label, Icon }) => (
              <div
                key={size}
                className="flex flex-col items-center justify-center gap-1.5 py-2"
                style={{
                  backgroundColor: surfaceMuted,
                  borderRadius: `${controlR}px`,
                  border: `1px solid ${divider}`,
                }}
              >
                <Icon size={size} strokeWidth={1.5} style={{ color: text }} aria-hidden="true" />
                <span className="font-mono text-[9px] tabular-nums" style={{ color: textMuted }}>
                  {label}
                </span>
              </div>
            ))}
          </div>

          {/* Icon style glyphs in ink & primary accent */}
          <div
            className="flex items-center justify-between gap-2 pt-2"
            style={{ borderTop: `1px solid ${divider}` }}
          >
            <div className="flex items-center gap-2">
              {SAMPLE_ICONS.map((Glyph, idx) => (
                <span
                  key={idx}
                  className="flex size-7 items-center justify-center"
                  style={{
                    backgroundColor: idx === 0 ? primary : surfaceMuted,
                    color: idx === 0 ? primaryText : text,
                    borderRadius: `${controlR}px`,
                  }}
                >
                  <Glyph size={14} strokeWidth={1.5} aria-hidden="true" />
                </span>
              ))}
            </div>
            <span className="font-mono text-[10px]" style={{ color: textMuted }}>
              R {controlR}/{cardR}/{panelR}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Components & Spacing Preview */}
      <div
        data-testid="design-board-components"
        className="flex flex-wrap items-center justify-between gap-3 p-3.5"
        style={{
          backgroundColor: surface,
          borderRadius: `${cardR}px`,
          border: `1px solid ${divider}`,
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 px-3.5 text-xs font-medium"
            style={{
              height: `${buttonH}px`,
              backgroundColor: primary,
              color: primaryText,
              borderRadius: `${controlR}px`,
            }}
          >
            <span>{t("designSystems.board.primaryAction")}</span>
            <ArrowRight size={13} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <span
            className="inline-flex items-center px-3 text-xs font-medium"
            style={{
              height: `${buttonH}px`,
              backgroundColor: surfaceMuted,
              color: text,
              borderRadius: `${controlR}px`,
              border: `1px solid ${divider}`,
            }}
          >
            {t("designSystems.board.secondaryAction")}
          </span>
          <span
            className="inline-flex min-w-36 items-center px-3 text-xs"
            style={{
              height: `${inputH}px`,
              backgroundColor: canvas,
              color: textMuted,
              borderRadius: `${controlR}px`,
              border: `1px solid ${divider}`,
            }}
          >
            {t("designSystems.board.sampleInput")}
          </span>
        </div>

        {/* Spacing scale bars */}
        <div className="flex items-end gap-1.5">
          {spacing.map((px) => (
            <div key={px} className="flex flex-col items-center gap-0.5">
              <span
                className="w-2 rounded-md"
                style={{
                  height: `${clampPx(px, 8, 4, 24)}px`,
                  backgroundColor: primary,
                  opacity: 0.75,
                }}
              />
              <span className="font-mono text-[9px] tabular-nums" style={{ color: textMuted }}>
                {px}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

DesignSystemBoard.propTypes = {
  name: PropTypes.string.isRequired,
  tagline: PropTypes.string,
  mode: PropTypes.string,
  tokens: PropTypes.object,
};
