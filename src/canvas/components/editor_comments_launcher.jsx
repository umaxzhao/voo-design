import { createPortal } from "react-dom";
import { useCommentLauncherHost } from "./comment_launcher_host.jsx";
import PropTypes from "prop-types";
import { Loader2, MessageSquare } from "lucide-react";
import { label } from "./comment_label.js";

export default function EditorCommentsLauncher({ open, onOpen, onClose, unreadCount, openCount, t, visible = true, busy = false }) {
  const host = useCommentLauncherHost();
  if (!host || !visible) return null;
  return createPortal(
    <>
      <div className="mx-0.5 h-4 w-px shrink-0 bg-white/10" aria-hidden="true" />
      <button
        type="button"
        data-testid="editor-comments-toggle"
        onClick={() => (open ? onClose?.() : onOpen?.())}
        aria-pressed={Boolean(open)}
        aria-busy={busy}
        aria-label={label(t, "editor.comments.toggle", "Show/hide comments")}
        title={label(t, "editor.comments.toggle", "Show/hide comments")}
        className={`pointer-events-auto relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full p-0 outline-none transition-all focus-visible:ring-2 focus-visible:ring-[#a7ffd4] focus-visible:ring-offset-1 focus-visible:ring-offset-neutral-900 ${
          open
            ? "bg-white text-black"
            : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
        }`}
      >
        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <MessageSquare size={16} />}
        {unreadCount > 0 ? (
          <span
            data-testid="editor-comments-unread-count"
            className="absolute -right-0.5 -top-0.5 rounded-full bg-[#a7ffd4] px-1 text-[9px] leading-none tabular-nums text-black"
          >
            {unreadCount}
          </span>
        ) : openCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 tabular-nums text-[9px] leading-none text-[#a7ffd4]">{openCount}</span>
        ) : null}
      </button>
    </>,
    host,
  );
}
EditorCommentsLauncher.propTypes = { open: PropTypes.bool, onOpen: PropTypes.func, onClose: PropTypes.func,
  unreadCount: PropTypes.number, openCount: PropTypes.number, t: PropTypes.func, visible: PropTypes.bool, busy: PropTypes.bool };
