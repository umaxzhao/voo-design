import { Fragment, useState } from "react";
import PropTypes from "prop-types";
import { Check, Pencil, Search, Trash2, X } from "lucide-react";
import EditorTooltip from "../editor_tooltip.jsx";

/** Case-insensitive conversation search by title. */
export function filterSessions(sessions = [], query = "") {
  const needle = String(query ?? "").trim().toLowerCase();
  if (!needle) return sessions;
  return sessions.filter((session) =>
    String(session.title ?? "").toLowerCase().includes(needle),
  );
}

/** Saved-session presentation stays separate from the live composer. */
export default function AgentSessionHistory({
  t, sessions, activeId, openSession, removeSession, onClose,
  renamingSessionId, renameDraft, setRenameDraft, setRenamingSessionId, renameSession,
}) {
  const [query, setQuery] = useState("");
  const [confirmingId, setConfirmingId] = useState(null);
  const visible = filterSessions(sessions, query);
  return (
    <ul
      aria-label={t("agent.history.title")}
      data-testid="agent-session-history"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        if (confirmingId) setConfirmingId(null);
        else if (renamingSessionId) setRenamingSessionId(null);
        else onClose?.();
      }}
      className="absolute inset-x-2 top-12 z-10 flex max-h-[60%] flex-col gap-0.5 overflow-y-auto rounded-2xl bg-[#171717] p-2 shadow-panel"
    >
      <li className="sticky top-0 z-10 bg-[#171717] pb-1">
        <div className="flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-2">
          <Search size={12} aria-hidden="true" className="shrink-0 text-neutral-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !query) return;
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
            }}
            aria-label={t("agent.history.search")}
            placeholder={t("agent.history.search")}
            data-testid="agent-session-search"
            className="h-8 min-w-0 flex-1 bg-transparent text-[12px] text-neutral-100 outline-none placeholder:text-neutral-400 max-sm:h-11"
          />
          {query ? (
            <button
              type="button"
              aria-label={t("agent.history.clearSearch")}
              onClick={() => setQuery("")}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-neutral-500 hover:bg-white/[0.08] hover:text-white max-sm:size-11"
            >
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </li>
      {sessions.length === 0 && (
        <li className="px-2.5 py-3 text-[12px] text-neutral-400">{t("agent.history.empty")}</li>
      )}
      {sessions.length > 0 && visible.length === 0 && (
        <li data-testid="agent-session-no-matches" className="px-2.5 py-3 text-[12px] text-neutral-400">
          {t("agent.history.noMatches")}
        </li>
      )}
      {visible.map((session) => {
        const isActive = session.id === activeId;
        return (
          <Fragment key={session.id}>
            <li className="group flex min-w-0 items-center gap-1">
              {renamingSessionId === session.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    renameSession(session.id, renameDraft);
                  }}
                >
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Escape") return;
                      event.preventDefault();
                      event.stopPropagation();
                      setRenamingSessionId(null);
                    }}
                    aria-label={t("agent.history.rename")}
                    data-testid="agent-session-rename-input"
                    className="h-8 min-w-0 flex-1 rounded-lg bg-white/[0.06] px-2 text-[12px] text-neutral-100 outline-none focus-visible:ring-1 focus-visible:ring-[#E5B2FF]/50 max-sm:h-11"
                  />
                  <button type="submit" aria-label={t("agent.history.saveName")} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 hover:bg-white/[0.08] hover:text-white max-sm:size-11">
                    <Check size={14} aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={t("agent.history.cancelRename")} onClick={() => setRenamingSessionId(null)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 hover:bg-white/[0.08] hover:text-white">
                    <X size={14} aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => openSession(session)}
                  aria-current={isActive}
                  data-testid="agent-session-open"
                  className={`min-w-0 flex-1 truncate rounded-xl px-2.5 py-2 text-left text-[12px] transition-colors hover:bg-white/[0.06] max-sm:min-h-11 ${
                    isActive ? "bg-[#E5B2FF]/10 text-[#eed0ff]" : "text-neutral-300"
                  }`}
                >
                  {session.title || t("agent.history.untitled")}
                </button>
              )}
              {renamingSessionId !== session.id && (
                <EditorTooltip title={t("agent.history.rename")} className="shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setRenamingSessionId(session.id);
                    setRenameDraft(session.title || "");
                  }}
                  aria-label={t("agent.history.rename")}
                  title={t("agent.history.rename")}
                  data-testid="agent-session-rename"
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:text-white group-hover:text-neutral-400 max-sm:size-11"
                >
                  <Pencil size={13} aria-hidden="true" />
                </button>
                </EditorTooltip>
              )}
              <EditorTooltip title={t("agent.history.delete")} className="shrink-0">
              <button
                type="button"
                onClick={() => setConfirmingId(session.id)}
                aria-label={t("agent.history.delete")}
                title={t("agent.history.delete")}
                data-testid="agent-session-delete"
                className="flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-white max-sm:size-11"
              >
                <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
              </button>
              </EditorTooltip>
            </li>
            {confirmingId === session.id && (
              <li
                role="alertdialog"
                aria-label={t("agent.history.confirmDelete")}
                data-testid="agent-session-delete-confirm"
                className="mx-1 mb-1 flex flex-wrap items-center gap-1.5 rounded-xl bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200"
              >
                <span className="min-w-0 flex-1">
                  {t("agent.history.confirmDeleteNamed", {
                    title: session.title || t("agent.history.untitled"),
                  })}
                </span>
                <button
                  type="button"
                  autoFocus
                  data-testid="agent-session-delete-confirm-button"
                  onClick={() => {
                    setConfirmingId(null);
                    removeSession(session.id);
                  }}
                  className="rounded-md bg-rose-500/20 px-2 py-1 text-rose-100 hover:bg-rose-500/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-300 max-sm:min-h-11 max-sm:px-3"
                >
                  {t("agent.history.delete")}
                </button>
                <button
                  type="button"
                  data-testid="agent-session-delete-cancel"
                  onClick={() => setConfirmingId(null)}
                  className="rounded-md px-2 py-1 text-rose-200/80 hover:bg-white/10 hover:text-rose-100 max-sm:min-h-11 max-sm:px-3"
                >
                  {t("common.cancel")}
                </button>
              </li>
            )}
          </Fragment>
        );
      })}
    </ul>
  );
}

AgentSessionHistory.propTypes = {
  t: PropTypes.func.isRequired,
  sessions: PropTypes.array.isRequired,
  activeId: PropTypes.string,
  openSession: PropTypes.func.isRequired,
  removeSession: PropTypes.func.isRequired,
  onClose: PropTypes.func,
  renamingSessionId: PropTypes.string,
  renameDraft: PropTypes.string,
  setRenameDraft: PropTypes.func.isRequired,
  setRenamingSessionId: PropTypes.func.isRequired,
  renameSession: PropTypes.func.isRequired,
};
