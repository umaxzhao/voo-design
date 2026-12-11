import { useState } from "react";
import PropTypes from "prop-types";
import { Check, Copy, RotateCcw } from "lucide-react";
import EditorTooltip from "../editor_tooltip.jsx";

/** Announced text for a copy attempt; the live region stays mounted. */
export function copyStatusText(status, t) {
  if (status === "copied") return t("agent.panel.copied");
  if (status === "failed") return t("agent.panel.copyFailed");
  return "";
}

/** Per-message copy affordance for assistant replies. */
export default function AssistantMessageCopy({ content, t, onRetry }) {
  const [status, setStatus] = useState("idle");

  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard-unavailable");
      await navigator.clipboard.writeText(String(content ?? ""));
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <div className="mt-1.5 flex min-h-6 items-center justify-end gap-1.5">
      <span
        aria-live="polite"
        aria-atomic="true"
        data-testid="assistant-copy-status"
        data-status={status}
        className="text-[10px] text-neutral-500"
      >
        {copyStatusText(status, t)}
      </span>
      {onRetry ? (
        <EditorTooltip title={t("agent.panel.retryReply")} className="shrink-0">
        <button
          type="button"
          onClick={onRetry}
          data-testid="assistant-message-retry"
          aria-label={t("agent.panel.retryReply")}
          title={t("agent.panel.retryReply")}
          className="flex size-6 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E5B2FF]/50"
        >
          <RotateCcw size={12} aria-hidden="true" />
        </button>
        </EditorTooltip>
      ) : null}
      <EditorTooltip title={t("agent.panel.copy")} className="shrink-0">
      <button
        type="button"
        onClick={copy}
        data-testid="assistant-message-copy"
        aria-label={t("agent.panel.copy")}
        title={t("agent.panel.copy")}
        className="flex size-6 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E5B2FF]/50"
      >
        {status === "copied" ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
      </button>
      </EditorTooltip>
    </div>
  );
}

AssistantMessageCopy.propTypes = {
  content: PropTypes.string,
  t: PropTypes.func.isRequired,
  onRetry: PropTypes.func,
};
