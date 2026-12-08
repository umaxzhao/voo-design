/**
 * Inspect panel (Figma Dev Mode-style): compact grouped geometry/spacing,
 * appearance, typography, bound tokens, and syntax-highlighted copyable
 * CSS/Tailwind for the selected layer.
 */

import PropTypes from "prop-types";
import { useMemo, useState } from "react";
import { useI18n } from "../../use_i18n.js";
import { normalizeStyles } from "../../editor/scene_styles.js";
import {
  inspectCss,
  inspectNumber,
  inspectTailwind,
} from "../../editor/inspect_code.js";
import { resolveCodeSnippet } from "../../codegen/code_connect.js";
import { HEX_COLOUR, NONE_PATTERN } from "./colour_swatch.jsx";

function stripMetadata(value) {
  return String(value).replace(/\s*\/\*[^*]*\*\//g, "").trim();
}

function Cell({ label, value, mono = true }) {
  return (
    <div className="flex h-7 min-w-0 items-center justify-between gap-1.5 rounded-lg bg-white/[0.04] px-2">
      <span className="shrink-0 whitespace-nowrap text-[10px] font-mono text-neutral-500">
        {label}
      </span>
      <span
        className={`min-w-0 truncate text-right text-[11px] ${mono ? "font-mono tabular-nums" : ""} text-neutral-100`}
      >
        {value}
      </span>
    </div>
  );
}

Cell.propTypes = { label: PropTypes.string, value: PropTypes.node, mono: PropTypes.bool };

function Group({ title, children }) {
  return (
    <div className="flex flex-col gap-1.5 border-t border-white/[0.06] pt-2.5 first:border-t-0 first:pt-0">
      <span className="px-0.5 text-[10px] font-medium text-neutral-400">
        {title}
      </span>
      {children}
    </div>
  );
}

Group.propTypes = { title: PropTypes.string, children: PropTypes.node };

const CSS_TOKEN_RE =
  /(#[0-9a-fA-F]{3,8}\b|-?\d+(?:\.\d+)?(?:px|%|deg|rem|em|vh|vw)?\b|[a-z-]+(?=\()|"[^"]*"|\b(?:absolute|relative|fixed|solid|dashed|dotted|none|normal|multiply|screen|overlay|darken|lighten|center|left|right)\b)/g;

function highlightCssValue(rawValue) {
  const parts = [];
  let lastIndex = 0;
  let match;
  CSS_TOKEN_RE.lastIndex = 0;
  while ((match = CSS_TOKEN_RE.exec(rawValue)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <span key={`t-${lastIndex}`} className="text-neutral-300">
          {rawValue.slice(lastIndex, match.index)}
        </span>,
      );
    }
    const token = match[0];
    let cls = "text-[#c4b5fd]";
    if (token.startsWith("#")) {
      cls = "text-[#a7ffd4]";
    } else if (/^-?\d/.test(token)) {
      cls = "text-[#fcd34d]";
    } else if (token.startsWith('"')) {
      cls = "text-[#fda4af]";
    } else if (rawValue[match.index + token.length] === "(") {
      cls = "text-[#a7ffd4]";
    }
    parts.push(
      <span key={`m-${match.index}`} className={cls}>
        {token}
      </span>,
    );
    lastIndex = match.index + token.length;
  }
  if (lastIndex < rawValue.length) {
    parts.push(
      <span key={`e-${lastIndex}`} className="text-neutral-300">
        {rawValue.slice(lastIndex)}
      </span>,
    );
  }
  return parts;
}

function HighlightedCssCode({ css }) {
  const lines = css ? css.split("\n") : [];
  return (
    <pre
      data-testid="inspect-css-code"
      className="max-h-48 overflow-auto rounded-xl bg-neutral-900/90 p-2.5 font-mono text-[11px] leading-5"
    >
      <code>
        {lines.map((line, index) => {
          const colon = line.indexOf(":");
          if (colon < 0) {
            return (
              <div key={index} className="text-neutral-300">
                {line}
              </div>
            );
          }
          const prop = line.slice(0, colon);
          const rest = line.slice(colon + 1);
          const hasSemi = rest.endsWith(";");
          const val = hasSemi ? rest.slice(0, -1) : rest;
          return (
            <div key={index} className="whitespace-pre-wrap break-all">
              <span className="text-[#7dd3fc]">{prop}</span>
              <span className="text-neutral-500">:</span>
              {highlightCssValue(val)}
              {hasSemi ? <span className="text-neutral-500">;</span> : null}
            </div>
          );
        })}
      </code>
    </pre>
  );
}

HighlightedCssCode.propTypes = { css: PropTypes.string };

function spacingRows(node, parent) {
  if (!node || !parent) return null;
  const width = Number(parent.width) || 0;
  const height = Number(parent.height) || 0;
  const left = Number(node.x) - Number(parent.x);
  const top = Number(node.y) - Number(parent.y);
  const right = width - (left + (Number(node.width) || 0));
  const bottom = height - (top + (Number(node.height) || 0));
  return { left, top, right, bottom };
}

export default function InspectPanel({
  object,
  parentNode = null,
  engine = null,
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(null);

  const css = useMemo(() => inspectCss(object), [object]);
  const tailwind = useMemo(() => inspectTailwind(object), [object]);
  const spacing = spacingRows(object, parentNode);

  const doc = engine?.getDocument?.();
  const componentDoc = object?.sourceCanvasId
    ? doc?.components?.[object.sourceCanvasId] ?? null
    : null;
  const codeConnect = useMemo(
    () => resolveCodeSnippet(object, componentDoc),
    [object, componentDoc],
  );
  const boundVariable = object?.fillVariableId
    ? (doc?.variablesV2?.collections ?? [])
        .flatMap((collection) => collection.variables ?? [])
        .find((variable) => variable.id === object.fillVariableId)
    : null;
  const boundStyle = object?.styleIds?.paintId
    ? normalizeStyles(doc?.styles).paint.find(
        (style) => style.id === object.styleIds.paintId,
      )
    : null;

  const copy = async (kind, text) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1200);
  };

  if (!object) return null;
  const isText = object.kind === "text";
  const fill =
    Array.isArray(object.fills) && object.fills.length
      ? object.fills[0]?.fill
      : object.fill;
  const cleanFillLabel =
    typeof fill === "string" && fill !== "transparent"
      ? stripMetadata(fill)
      : "—";
  const mcpConfig = [
    "# Keep this editor open while the other app reads it.",
    "# Web editor: run `npm run bridge` first.",
    "[mcp_servers.voo]",
    'command = "node"',
    'args = ["/ABS/PATH/voo-design/scripts/mcp-server.mjs"]',
    "",
    "# Read-only canvas resources:",
    "# voo://canvas/tree",
    "# voo://canvas/selection",
    "# voo://canvas/preview.png",
    "# voo://canvas/status",
  ].join("\n");

  return (
    <div className="flex flex-col gap-2.5 pt-1">
      <Group title={t("editor.inspect.geometry")}>
        <div className="grid grid-cols-2 gap-1.5">
          <Cell label="X" value={inspectNumber(object.x, "px")} />
          <Cell label="Y" value={inspectNumber(object.y, "px")} />
          <Cell label="W" value={inspectNumber(object.width, "px")} />
          <Cell label="H" value={inspectNumber(object.height, "px")} />
          <Cell
            label={t("editor.props.opacity")}
            value={inspectNumber((object.opacity ?? 1) * 100, "%")}
          />
          {object.rotation ? (
            <Cell
              label={t("editor.props.rotation")}
              value={inspectNumber(object.rotation, "°")}
            />
          ) : object.cornerRadius ? (
            <Cell
              label={t("editor.props.cornerRadius")}
              value={inspectNumber(object.cornerRadius, "px")}
            />
          ) : null}
        </div>
      </Group>

      {spacing ? (
        <Group title={t("editor.inspect.spacing")}>
          <div className="grid grid-cols-2 gap-1.5">
            <Cell label="←" value={inspectNumber(spacing.left, "px")} />
            <Cell label="→" value={inspectNumber(spacing.right, "px")} />
            <Cell label="↑" value={inspectNumber(spacing.top, "px")} />
            <Cell label="↓" value={inspectNumber(spacing.bottom, "px")} />
          </div>
        </Group>
      ) : null}

      <Group title={t("editor.inspect.appearance")}>
        <div className="flex h-7 items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2">
          <span className="shrink-0 whitespace-nowrap text-[10px] font-mono text-neutral-500">
            {t("editor.props.fill")}
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              role="img"
              aria-label={t("editor.props.fill")}
              className="block h-4 w-4 shrink-0 overflow-hidden rounded-md border border-white/10"
              style={{
                background:
                  typeof fill === "string" &&
                  (HEX_COLOUR.test(fill) || fill.includes("-gradient"))
                    ? fill
                    : NONE_PATTERN,
              }}
            />
            <span
              title={cleanFillLabel}
              className="truncate text-[11px] font-mono text-neutral-100"
            >
              {cleanFillLabel}
            </span>
          </span>
        </div>
        {object.stroke && object.stroke !== "transparent" ? (
          <Cell
            label={t("editor.props.stroke")}
            value={`${object.stroke.toUpperCase()} · ${inspectNumber(object.strokeWidth ?? 1, "px")}`}
          />
        ) : null}
        {object.rotation && object.cornerRadius ? (
          <Cell
            label={t("editor.props.cornerRadius")}
            value={inspectNumber(object.cornerRadius, "px")}
          />
        ) : null}
      </Group>

      {isText ? (
        <Group title={t("editor.inspect.typography")}>
          <div className="flex flex-col gap-1.5">
            {object.fontFamily ? (
              <Cell label={t("editor.props.fontFamily")} value={object.fontFamily} />
            ) : null}
            <div className="grid grid-cols-2 gap-1.5">
              <Cell label={t("editor.props.fontSize")} value={inspectNumber(object.fontSize, "px")} />
              <Cell label={t("editor.props.fontWeight")} value={String(object.fontWeight ?? "—")} />
              {object.lineHeight ? (
                <Cell label={t("editor.props.lineHeight")} value={inspectNumber(object.lineHeight)} />
              ) : null}
              {object.letterSpacing ? (
                <Cell
                  label={t("editor.props.letterSpacing")}
                  value={inspectNumber(object.letterSpacing, "px")}
                />
              ) : null}
            </div>
          </div>
        </Group>
      ) : null}

      <Group title={t("editor.inspect.tokens")}>
        <div className="grid grid-cols-2 gap-1.5">
          <Cell
            label={t("editor.inspect.variable")}
            value={boundVariable?.name ?? "—"}
            mono={Boolean(boundVariable)}
          />
          <Cell
            label={t("editor.inspect.style")}
            value={boundStyle?.name ?? "—"}
            mono={Boolean(boundStyle)}
          />
        </div>
      </Group>

      {codeConnect ? (
        <Group title={t("editor.inspect.codeConnect")}>
          <pre className="max-h-40 overflow-auto rounded-xl bg-neutral-900/90 p-2.5 text-[11px] leading-5 text-[#a7ffd4]">
            <code>{codeConnect.code}</code>
          </pre>
          <button
            type="button"
            onClick={() => copy("codeConnect", codeConnect.code)}
            className="flex min-h-7 w-full items-center justify-center rounded-lg bg-white/[0.06] text-[10px] font-mono text-neutral-200 transition-colors hover:bg-white/[0.12]"
          >
            {copied === "codeConnect"
              ? t("editor.inspect.copied")
              : t("editor.inspect.copyCode")}
          </button>
        </Group>
      ) : null}

      <Group title={t("editor.inspect.code")}>
        <HighlightedCssCode css={css} />
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => copy("css", css)}
            className="flex min-h-7 items-center justify-center rounded-lg bg-white/[0.06] text-[10px] font-mono text-neutral-200 transition-colors hover:bg-white/[0.12]"
          >
            {copied === "css" ? t("editor.inspect.copied") : t("editor.inspect.copyCss")}
          </button>
          <button
            type="button"
            onClick={() => copy("tailwind", tailwind)}
            className="flex min-h-7 items-center justify-center rounded-lg bg-white/[0.06] text-[10px] font-mono text-neutral-200 transition-colors hover:bg-white/[0.12]"
          >
            {copied === "tailwind" ? t("editor.inspect.copied") : t("editor.inspect.copyTailwind")}
          </button>
        </div>
      </Group>

      <Group title={t("editor.inspect.mcp")}>
        <p className="px-0.5 text-[10px] leading-4 text-neutral-400">
          {t("editor.inspect.mcpHint")}
        </p>
        <pre
          data-testid="inspect-mcp-code"
          className="max-h-48 overflow-auto rounded-xl bg-neutral-900/90 p-2.5 font-mono text-[11px] leading-5 text-neutral-300"
        >
          <code>{mcpConfig}</code>
        </pre>
        <button
          type="button"
          onClick={() => copy("mcp", mcpConfig)}
          className="flex min-h-7 w-full items-center justify-center rounded-lg bg-white/[0.06] text-[10px] font-mono text-neutral-200 transition-colors hover:bg-white/[0.12]"
        >
          {copied === "mcp" ? t("editor.inspect.copied") : t("editor.inspect.copyMcp")}
        </button>
      </Group>
    </div>
  );
}

InspectPanel.propTypes = {
  object: PropTypes.object,
  parentNode: PropTypes.object,
  engine: PropTypes.object,
  onClose: PropTypes.func,
};
