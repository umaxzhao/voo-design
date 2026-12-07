import PropTypes from "prop-types";
import { memo, useCallback, useMemo, useState } from "react";
import { Box, Film, Loader2, Type } from "lucide-react";
import { IconArrowUp, IconFrame, IconImage, IconLayers } from "../icons.jsx";
import { useI18n } from "../use_i18n.js";

/**
 * Extracts normalized node context for Agent dispatch.
 * Conforms to: { nodeId, layerType, name, dimensions: { width, height, x, y }, imageAsset, textContent, badge }
 */
export function extractNodeContext(node) {
  if (!node) return null;

  const nodeId = node.id || "selection";
  const isFrame = Boolean(
    node.isFrame ||
      node.kind === "frame" ||
      node.kind === "artboard" ||
      (node.kind === "rect" && node.isFrame) ||
      node.type === "imageEditor"
  );

  let layerType = "layer";
  if (isFrame) {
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
    (isFrame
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
  initialPrompt = "",
  caretLeft = null,
  placeholder: customPlaceholder = null,
  onDispatch = null,
  onClose = null,
  autoFocus = true,
  busy = false,
  keepOpenOnSubmit = false,
  allowEmptySubmit = false,
  status = null,
  className = "",
  inputTestId = "editor-contextual-ai-input",
  submitTestId = "editor-contextual-ai-submit",
}) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const multiline = initialPrompt.includes("\n");
  const TextEntry = multiline ? "textarea" : "input";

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
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSubmit(e);
      }
    },
    [handleSubmit, onClose]
  );

  const canSubmit = !busy && (allowEmptySubmit || prompt.trim().length > 0);
  const caretStyle = typeof caretLeft === "number"
    ? { left: `${caretLeft}px` }
    : { left: "50%" };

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

      <form
        onSubmit={handleSubmit}
        data-testid="editor-contextual-ai-form"
        className={`relative flex w-[min(460px,calc(100vw-24px))] items-center gap-2 bg-neutral-200 px-1.5 text-black ${multiline ? "rounded-2xl py-1.5" : "h-10 rounded-full"}`}
      >
        {targetLabel ? (
          <span
            data-testid="editor-contextual-ai-target"
            title={targetLabel}
            className="inline-flex h-7 max-w-[140px] shrink-0 items-center gap-1.5 rounded-full bg-[#E5B2FF] px-2.5 text-[12px] font-medium text-black"
          >
            <TargetChipIcon layerType={context?.layerType} selectedCount={selectedCount} />
            <span className="truncate">{targetLabel}</span>
          </span>
        ) : null}

        <div className="relative flex min-w-0 flex-1 items-center" data-testid="editor-contextual-ai-wrapper">
          <TextEntry
            {...(multiline ? { rows: 3 } : { type: "text" })}
            autoFocus={autoFocus}
            disabled={busy}
            data-testid={inputTestId}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className={`w-full bg-transparent px-1 text-[12px] text-black placeholder:text-black/45 focus:outline-none disabled:opacity-50 font-sans ${multiline ? "resize-none" : "h-7"}`}
          />
        </div>

        <button
          type="submit"
          data-testid={submitTestId}
          aria-label={t("contextualAi.send") || "Send to AI Agent"}
          disabled={!canSubmit}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-800 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]"
        >
          {busy ? (
            <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />
          ) : (
            <IconArrowUp size={14} strokeWidth={1.75} />
          )}
        </button>

        <span
          aria-hidden="true"
          data-testid="editor-contextual-ai-caret"
          style={caretStyle}
          className="pointer-events-none absolute -bottom-1 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-neutral-200"
        />
      </form>
    </div>
  );
}

EditorContextualAiInput.propTypes = {
  selectedNode: PropTypes.object,
  selectedCount: PropTypes.number,
  initialPrompt: PropTypes.string,
  caretLeft: PropTypes.number,
  placeholder: PropTypes.string,
  onDispatch: PropTypes.func,
  onClose: PropTypes.func,
  autoFocus: PropTypes.bool,
  busy: PropTypes.bool,
  keepOpenOnSubmit: PropTypes.bool,
  allowEmptySubmit: PropTypes.bool,
  status: PropTypes.shape({ text: PropTypes.string, error: PropTypes.bool }),
  className: PropTypes.string,
  inputTestId: PropTypes.string,
  submitTestId: PropTypes.string,
};

export default memo(EditorContextualAiInput);
