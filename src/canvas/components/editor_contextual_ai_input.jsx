import PropTypes from "prop-types";
import { memo, useCallback, useMemo, useState } from "react";
import { ArrowUp, Box, Film, Loader2, Type } from "lucide-react";
import { IconChevronUp, IconFrame, IconImage, IconLayers, IconSection } from "../icons.jsx";
import { isSectionNode } from "../editor/frame-selection-unit.js";
import { useI18n } from "../use_i18n.js";

/**
 * Extracts normalized node context for Agent dispatch.
 * Conforms to: { nodeId, layerType, name, dimensions: { width, height, x, y }, imageAsset, textContent, badge }
 */
export function extractNodeContext(node) {
  if (!node) return null;

  const nodeId = node.id || "selection";
  const isSection = isSectionNode(node);
  const isFrame = Boolean(
    !isSection && (
      node.isFrame ||
      node.kind === "frame" ||
      node.kind === "artboard" ||
      (node.kind === "rect" && node.isFrame) ||
      node.type === "imageEditor"
    )
  );

  let layerType = "layer";
  if (isSection) {
    layerType = "section";
  } else if (isFrame) {
    layerType = "frame";
  } else if (node.kind === "image") {
    layerType = "image";
  } else if (node.kind === "text") {
    layerType = "text";
  } else if (
    node.kind === "rect" ||
    node.kind === "ellipse" ||
    node.kind === "path" ||
    node.kind === "boolean"
  ) {
    layerType = "shape";
  } else if (node.kind) {
    layerType = node.kind;
  }

  const rawName =
    node.name ||
    node.label ||
    (isSection
      ? "Section"
      : isFrame
        ? "Frame"
        : layerType.charAt(0).toUpperCase() + layerType.slice(1));

  const dimensions = {
    x: Math.round(node.x ?? 0),
    y: Math.round(node.y ?? 0),
    width: Math.round(node.width ?? node.w ?? 0),
    height: Math.round(node.height ?? node.h ?? 0),
  };

  const imageAsset = node.url || node.src || node.imageId || node.assetId || null;
  const textContent = node.text || node.content || null;
  const badge = `@${rawName}`;

  return {
    nodeId,
    id: nodeId,
    layerType,
    kind: layerType,
    name: rawName,
    dimensions,
    width: dimensions.width,
    height: dimensions.height,
    x: dimensions.x,
    y: dimensions.y,
    imageAsset,
    imageUrl: imageAsset,
    textContent,
    text: textContent,
    badge,
  };
}

export { dispatchToAgent } from "./dispatch_to_agent.js";
import { dispatchToAgent } from "./dispatch_to_agent.js";

function TargetChipIcon({ layerType, selectedCount }) {
  if (selectedCount > 1) return <IconLayers size={13} strokeWidth={1.75} className="shrink-0" />;
  if (layerType === "section") return <IconSection size={13} strokeWidth={1.75} className="shrink-0" />;
  if (layerType === "image") return <IconImage size={13} strokeWidth={1.75} className="shrink-0" />;
  if (layerType === "frame") return <IconFrame size={13} strokeWidth={1.75} className="shrink-0" />;
  if (layerType === "text") return <Type size={13} strokeWidth={1.75} className="shrink-0" />;
  if (layerType === "video") return <Film size={13} strokeWidth={1.75} className="shrink-0" />;
  if (layerType === "model3d") return <Box size={13} strokeWidth={1.75} className="shrink-0" />;
  return <IconLayers size={13} strokeWidth={1.75} className="shrink-0" />;
}

TargetChipIcon.propTypes = {
  layerType: PropTypes.string,
  selectedCount: PropTypes.number,
};

/**
 * Floating pill prompt bar anchored above the contextual AI taskbar.
 * Shows the selected canvas object chip on the left, the prompt input in the
 * center, a circular dark submit button on the right, and a small downward
 * caret pointing at the active tool button.
 */
function EditorContextualAiInput({
  selectedNode = null,
  selectedCount = 1,
  caretLeft = null,
  placeholder: customPlaceholder = null,
  onDispatch = null,
  onClose = null,
  autoFocus = true,
  busy = false,
  keepOpenOnSubmit = false,
  allowEmptySubmit = false,
  expandable = false,
  status = null,
  embedded = false,
  className = "",
  inputTestId = "editor-contextual-ai-input",
  submitTestId = "editor-contextual-ai-submit",
  bot = null,
  bots = [],
  onSelectBot = null,
  suggestions = [],
}) {
  const [prompt, setPrompt] = useState("");
  const [expanded, setExpanded] = useState(false);

  const { t } = useI18n();
  const context = useMemo(
    () => extractNodeContext(selectedNode),
    [selectedNode]
  );

  const placeholder = useMemo(() => {
    if (customPlaceholder) return customPlaceholder;
    if (!context) return "Ask AI to edit selection...";

    const { layerType, name } = context;
    if (layerType === "image") {
      return `Ask AI to edit @${name}...`;
    }
    if (layerType === "text") {
      return `Ask AI to rewrite @${name}...`;
    }
    if (layerType === "frame") {
      return `Ask AI to layout @${name}...`;
    }
    if (layerType === "shape") {
      return `Ask AI to modify @${name}...`;
    }
    return `Ask AI to edit @${name}...`;
  }, [customPlaceholder, context]);

  const targetLabel = useMemo(() => {
    if (selectedCount > 1) {
      return context?.name ? `${context.name} +${selectedCount - 1}` : `${selectedCount}`;
    }
    return context?.name || null;
  }, [context, selectedCount]);

  const handleSubmit = useCallback(
    (e) => {
      if (e?.preventDefault) {
        e.preventDefault();
      }
      if (busy) return;
      const trimmed = prompt.trim();
      if (!trimmed && !allowEmptySubmit) return;

      if (onDispatch) {
        onDispatch(trimmed, context);
      } else if (trimmed) {
        dispatchToAgent({
          prompt: trimmed,
          intent: trimmed,
          context,
          autoSend: true,
        });
      }
      if (!keepOpenOnSubmit) {
        setPrompt("");
        onClose?.();
      }
    },
    [busy, prompt, allowEmptySubmit, context, onDispatch, onClose, keepOpenOnSubmit]
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose?.();
        return;
      }
      if (e.key === "Enter" && (expanded ? e.metaKey || e.ctrlKey : !e.shiftKey)) {
        e.preventDefault();
        handleSubmit(e);
      }
    },
    [handleSubmit, onClose, expanded]
  );

  const canSubmit = !busy && (allowEmptySubmit || prompt.trim().length > 0);
  const TextEntry = expandable ? "textarea" : "input";
  const caretStyle = typeof caretLeft === "number"
    ? { left: `${caretLeft}px` }
    : { left: "50%" };
  const botName = (entry) => entry?.bot?.codename || entry?.name || entry?.id || "";

  return (
    <div className={`relative flex flex-col items-center gap-1.5 ${className}`}>
      {status ? (
        <div
          role={status.error ? "alert" : "status"}
          data-testid="editor-contextual-ai-status"
          className={`max-w-[min(440px,calc(100vw-32px))] truncate rounded-full bg-neutral-900/95 px-3 py-1 text-[11px] backdrop-blur-md ${
            status.error ? "text-rose-400" : "text-neutral-200"
          }`}
        >
          {status.text}
        </div>
      ) : null}

      {embedded && (bot || suggestions.length) ? (
        <div className="flex w-[min(460px,calc(100vw-32px))] flex-col gap-1.5">
          {bot ? (
            <div className="flex items-center gap-2 px-1">
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-neutral-500">
                VOO
              </span>
              <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                {bots.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onSelectBot?.(entry.id)}
                    aria-pressed={entry.id === bot.id}
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] transition-colors ${
                      entry.id === bot.id
                        ? "bg-[#E5B2FF]/15 text-[#E5B2FF]"
                        : "bg-white/[0.05] text-neutral-400 hover:bg-white/10 hover:text-neutral-100"
                    }`}
                  >
                    {botName(entry)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {suggestions.length ? (
            <div className="no-scrollbar flex gap-1 overflow-x-auto px-1">
              {suggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => item.onClick?.()}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-100"
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        data-testid="editor-contextual-ai-form"
        className={`relative ${
          embedded
            ? "w-[min(460px,calc(100vw-32px))] bg-white/[0.05] text-neutral-100 rounded-lg"
            : "w-[min(460px,calc(100vw-24px))] bg-neutral-200 text-black"
        } gap-2 ${expanded ? (embedded ? "grid grid-cols-[1fr_auto] p-2.5" : "grid grid-cols-[1fr_auto] rounded-2xl p-3") : (embedded ? "flex h-9 items-center px-1.5" : "flex h-10 items-center rounded-full px-1.5")}`}
      >
        {targetLabel ? (
          <span
            data-testid="editor-contextual-ai-target"
            title={targetLabel}
            className={`col-span-2 justify-self-start inline-flex h-6 max-w-[140px] shrink-0 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium ${
              embedded
                ? "bg-[#E5B2FF]/15 text-[#E5B2FF]"
                : "rounded-full bg-[#E5B2FF] text-black"
            }`}
          >
            <TargetChipIcon layerType={context?.layerType} selectedCount={selectedCount} />
            <span className="truncate">{targetLabel}</span>
          </span>
        ) : null}

        <div className="relative col-span-2 flex min-w-0 flex-1 items-center" data-testid="editor-contextual-ai-wrapper">
          <TextEntry
            {...(expandable ? { rows: expanded ? 3 : 1 } : { type: "text" })}
            autoFocus={autoFocus}
            disabled={busy}
            data-testid={inputTestId}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-label={placeholder}
            className={`no-scrollbar w-full bg-transparent px-1 text-[12px] focus:outline-none disabled:opacity-50 font-sans resize-none ${
              embedded
                ? "text-neutral-100 placeholder:text-neutral-400"
                : "text-black placeholder:text-black/45"
            } ${expanded ? "" : "h-7 py-1.5"}`}
          />
        </div>

        {expandable && (
          <button type="button" aria-expanded={expanded} disabled={busy}
            aria-label={t(expanded ? "editor.taskbar.webImage.collapsePrompt" : "editor.taskbar.webImage.expandPrompt")}
            title={t(expanded ? "editor.taskbar.webImage.collapsePrompt" : "editor.taskbar.webImage.expandPrompt")}
            data-testid="editor-taskbar-prompt-size"
            className={`flex h-7 w-7 shrink-0 items-center justify-center justify-self-start rounded-lg disabled:opacity-50 ${
              embedded
                ? "text-neutral-400 hover:bg-white/10 hover:text-neutral-100"
                : "rounded-full text-black hover:bg-black/10"
            }`}
            onClick={() => setExpanded((current) => !current)}>
            <span aria-hidden="true" className="relative block h-4 w-4">
              <IconChevronUp size={11} strokeWidth={2} className={`absolute -right-px -top-px ${expanded ? "-rotate-[135deg]" : "rotate-45"}`} />
              <IconChevronUp size={11} strokeWidth={2} className={`absolute -bottom-px -left-px ${expanded ? "rotate-45" : "-rotate-[135deg]"}`} />
            </span>
          </button>
        )}
        <button
          type="submit"
          data-testid={submitTestId}
          aria-label={t("contextualAi.send") || "Send to AI Agent"}
          disabled={!canSubmit}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-35 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4] ${
            embedded
              ? "bg-[#E5B2FF] text-black hover:bg-white"
              : "bg-neutral-900 text-white hover:bg-neutral-800"
          }`}
        >
          {busy ? (
            <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />
          ) : (
            <ArrowUp size={14} strokeWidth={2} />
          )}
        </button>

        {!embedded ? (
          <span
            aria-hidden="true"
            data-testid="editor-contextual-ai-caret"
            style={caretStyle}
            className="pointer-events-none absolute -bottom-1 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-neutral-200"
          />
        ) : null}
      </form>
    </div>
  );
}

EditorContextualAiInput.propTypes = {
  selectedNode: PropTypes.object,
  selectedCount: PropTypes.number,
  caretLeft: PropTypes.number,
  placeholder: PropTypes.string,
  onDispatch: PropTypes.func,
  onClose: PropTypes.func,
  autoFocus: PropTypes.bool,
  busy: PropTypes.bool,
  keepOpenOnSubmit: PropTypes.bool,
  allowEmptySubmit: PropTypes.bool,
  expandable: PropTypes.bool,
  embedded: PropTypes.bool,
  status: PropTypes.shape({ text: PropTypes.string, error: PropTypes.bool }),
  className: PropTypes.string,
  inputTestId: PropTypes.string,
  submitTestId: PropTypes.string,
  bot: PropTypes.object,
  bots: PropTypes.array,
  onSelectBot: PropTypes.func,
  suggestions: PropTypes.array,
};

export default memo(EditorContextualAiInput);
