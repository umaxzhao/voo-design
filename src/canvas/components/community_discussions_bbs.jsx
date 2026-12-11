import React, { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import {
  ArrowLeft,
  CheckCircle2,
  Heart,
  MessageSquare,
  Pin,
  Send,
  Trash2,
} from "lucide-react";
import { localizedTemplateValue as localized } from "./community-template-selection.js";
import {
  BUILTIN_COMMUNITY_DISCUSSIONS,
  DISCUSSION_CATEGORIES,
  formatLikeCount,
  parseLikeMetric,
} from "./community_posts.js";
import {
  nextDiscussionThreadIndex,
  readDiscussionSort,
  syncDiscussionSortToUrl,
} from "../community_discussions_state.js";

function formatBbsTime(ts, locale) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString(locale === "zh" ? "zh-CN" : "en-US", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function resolveAuthor(item, fallback) {
  if (item?.author && typeof item.author === "object") {
    return {
      name: item.author.name || fallback,
      verified: Boolean(item.author.verified),
    };
  }
  if (typeof item?.author === "string" && item.author.trim()) {
    return { name: item.author.trim(), verified: false };
  }
  return { name: fallback, verified: false };
}

function Avatar({ name }) {
  const initial = String(name || "V").trim().charAt(0).toUpperCase() || "V";
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[11px] font-medium text-neutral-200"
    >
      {initial}
    </span>
  );
}

/**
 * Classic BBS-style forum for the Community Discussions tab:
 * board filters, thread rows with reply/like counters, and inline thread view with numbered floor replies.
 */
export default function CommunityDiscussionsBbs({
  userDiscussions = [],
  searchQuery = "",
  locale = "zh",
  t,
  commentsByPost = {},
  likesByPost = {},
  onToggleLike,
  onAddComment,
  onDeleteComment,
  onDeletePost,
}) {
  const [board, setBoard] = useState("all");
  const [sortBy, setSortBy] = useState(() => readDiscussionSort(globalThis.location?.search));
  const [activeThreadId, setActiveThreadId] = useState(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [focusedThreadId, setFocusedThreadId] = useState(null);
  const threadButtonRefs = useRef(new Map());
  const threadTriggerIdRef = useRef(null);
  const backButtonRef = useRef(null);
  const replyInputRef = useRef(null);
  const replyDeleteButtonRefs = useRef(new Map());
  const replyDeleteCancelRef = useRef(null);
  const [submittingReply, setSubmittingReply] = useState(false);
  const [replyError, setReplyError] = useState("");
  const [pendingDeleteReplyId, setPendingDeleteReplyId] = useState(null);
  const [deletingReplyId, setDeletingReplyId] = useState(null);
  const [replyDeleteError, setReplyDeleteError] = useState("");

  const categoryLabelMap = useMemo(
    () => Object.fromEntries(DISCUSSION_CATEGORIES.map((c) => [c.id, t(c.labelKey)])),
    [t],
  );

  const allThreads = useMemo(
    () => [...userDiscussions, ...BUILTIN_COMMUNITY_DISCUSSIONS],
    [userDiscussions],
  );

  const filteredThreads = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = allThreads.filter((thread) => {
      const cat = thread.discussionCategory || "general";
      if (board !== "all" && cat !== board) return false;
      if (!query) return true;
      const titleText = localized(thread.title, locale);
      const bodyText = localized(thread.body, locale);
      const author = resolveAuthor(thread, "").name;
      return [titleText, bodyText, author, categoryLabelMap[cat] || ""].some(
        (val) => typeof val === "string" && val.toLowerCase().includes(query),
      );
    });

    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (sortBy === "hot") {
        const scoreA =
          parseLikeMetric(a.stats?.likes) +
          (likesByPost[a.id] ? 1 : 0) +
          (commentsByPost[a.id]?.length || 0) * 2;
        const scoreB =
          parseLikeMetric(b.stats?.likes) +
          (likesByPost[b.id] ? 1 : 0) +
          (commentsByPost[b.id]?.length || 0) * 2;
        return scoreB - scoreA;
      }
      const lastA = commentsByPost[a.id]?.[0]?.createdAt || a.createdAt || 0;
      const lastB = commentsByPost[b.id]?.[0]?.createdAt || b.createdAt || 0;
      return lastB - lastA;
    });
  }, [allThreads, board, searchQuery, locale, categoryLabelMap, sortBy, likesByPost, commentsByPost]);

  const activeThread = useMemo(
    () => allThreads.find((item) => item.id === activeThreadId) ?? null,
    [allThreads, activeThreadId],
  );

  const threadIds = useMemo(
    () => filteredThreads.map((thread) => thread.id),
    [filteredThreads],
  );
  // Roving tab stop for the thread list, reset to the first row when a filter
  // removes the remembered one.
  const activeThreadRowId = threadIds.includes(focusedThreadId)
    ? focusedThreadId
    : (threadIds[0] ?? null);

  useEffect(() => {
    if (focusedThreadId !== activeThreadRowId) setFocusedThreadId(activeThreadRowId);
  }, [focusedThreadId, activeThreadRowId]);

  useEffect(() => {
    syncDiscussionSortToUrl(sortBy);
  }, [sortBy]);

  useEffect(() => {
    if (activeThreadId) backButtonRef.current?.focus();
    setReplyError("");
    setSubmittingReply(false);
    setPendingDeleteReplyId(null);
    setDeletingReplyId(null);
    setReplyDeleteError("");
  }, [activeThreadId]);

  const openThread = (thread) => {
    threadTriggerIdRef.current = thread.id;
    setActiveThreadId(thread.id);
  };

  // Returning from a thread restores focus to the row that opened it. The row
  // list was unmounted, so look the rebuilt button up by thread id.
  const closeThread = () => {
    const triggerId = threadTriggerIdRef.current;
    threadTriggerIdRef.current = null;
    setActiveThreadId(null);
    requestAnimationFrame(() => {
      if (triggerId) threadButtonRefs.current.get(triggerId)?.focus();
    });
  };

  const handleThreadKeyDown = (event, index) => {
    const next = nextDiscussionThreadIndex(event.key, index, filteredThreads.length);
    if (next === null) return;
    event.preventDefault();
    const nextId = filteredThreads[next].id;
    setFocusedThreadId(nextId);
    threadButtonRefs.current.get(nextId)?.focus();
  };

  if (activeThread) {
    const author = resolveAuthor(activeThread, t("welcome.community.commentAuthorFallback"));
    const liked = Boolean(likesByPost[activeThread.id]);
    const likeLabel = formatLikeCount(activeThread.stats?.likes, liked);
    const replies = [...(commentsByPost[activeThread.id] || [])].reverse();
    const catLabel = categoryLabelMap[activeThread.discussionCategory || "general"] || "";

    const submitReply = async (event) => {
      event?.preventDefault();
      const trimmed = replyDraft.trim();
      if (!trimmed || submittingReply) return;
      setSubmittingReply(true);
      setReplyError("");
      try {
        await onAddComment?.(activeThread.id, trimmed);
        setReplyDraft("");
        requestAnimationFrame(() => replyInputRef.current?.focus());
      } catch (error) {
        setReplyError(
          error?.message?.trim() || t("welcome.community.discussionReplyFailed"),
        );
      } finally {
        setSubmittingReply(false);
      }
    };

    const requestDeleteReply = (replyId) => {
      setPendingDeleteReplyId(replyId);
      setReplyDeleteError("");
      requestAnimationFrame(() => replyDeleteCancelRef.current?.focus());
    };

    const cancelDeleteReply = (replyId) => {
      setPendingDeleteReplyId(null);
      setReplyDeleteError("");
      requestAnimationFrame(() => replyDeleteButtonRefs.current.get(replyId)?.focus());
    };

    const confirmDeleteReply = async (replyId) => {
      if (deletingReplyId) return;
      setDeletingReplyId(replyId);
      setReplyDeleteError("");
      try {
        await onDeleteComment?.(activeThread.id, replyId);
        setPendingDeleteReplyId(null);
        requestAnimationFrame(() => replyInputRef.current?.focus());
      } catch (error) {
        setReplyDeleteError(
          error?.message?.trim() || t("welcome.community.commentDeleteFailed"),
        );
      } finally {
        setDeletingReplyId(null);
      }
    };

    return (
      <div data-testid="bbs-thread-detail" className="space-y-4">
        <button
          type="button"
          ref={backButtonRef}
          data-testid="bbs-back-btn"
          onClick={closeThread}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-3 py-1.5 text-xs text-neutral-300 transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          <ArrowLeft size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>{t("welcome.community.discussionBack")}</span>
        </button>

        {/* Original Post (OP) */}
        <article className="space-y-4 rounded-2xl bg-white/[0.04] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {activeThread.pinned ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-[#a7ffd4]">
                    <Pin size={10} aria-hidden="true" />
                    {t("welcome.community.discussionPinned")}
                  </span>
                ) : null}
                {catLabel ? (
                  <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] text-neutral-300">
                    {catLabel}
                  </span>
                ) : null}
              </div>
              <h2 className="text-[15px] font-medium leading-snug text-white">
                {localized(activeThread.title, locale)}
              </h2>
            </div>
            {activeThread.isUserPost ? (
              <button
                type="button"
                aria-label={t("welcome.community.deletePost")}
                onClick={() => {
                  onDeletePost?.(activeThread.id);
                  setActiveThreadId(null);
                }}
                className="shrink-0 rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
              >
                <Trash2 size={14} strokeWidth={1.7} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2 text-xs text-neutral-400">
            <Avatar name={author.name} />
            <span className="font-medium text-neutral-200">{author.name}</span>
            {author.verified ? (
              <CheckCircle2 size={12} className="text-[#a7ffd4]" aria-hidden="true" />
            ) : null}
            {activeThread.createdAt ? (
              <span className="tabular-nums text-[11px] text-neutral-400">
                · {formatBbsTime(activeThread.createdAt, locale)}
              </span>
            ) : null}
          </div>

          <div className="whitespace-pre-wrap text-xs leading-relaxed text-neutral-200">
            {localized(activeThread.body, locale)}
          </div>

          <div className="flex items-center gap-4 border-t border-white/[0.06] pt-3">
            <button
              type="button"
              aria-pressed={liked}
              aria-label={t("welcome.community.like")}
              onClick={() => onToggleLike?.(activeThread.id)}
              className={`inline-flex items-center gap-1.5 text-xs transition-colors ${
                liked ? "text-rose-400" : "text-neutral-400 hover:text-white"
              }`}
            >
              <Heart size={14} strokeWidth={1.7} fill={liked ? "currentColor" : "none"} aria-hidden="true" />
              <span className="font-mono tabular-nums">{likeLabel || "0"}</span>
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs text-neutral-400">
              <MessageSquare size={14} strokeWidth={1.7} aria-hidden="true" />
              <span className="font-mono tabular-nums">{replies.length}</span>
              <span>{t("welcome.community.discussionReplies")}</span>
            </span>
          </div>
        </article>

        {/* Numbered BBS Replies */}
        <div className="overflow-hidden rounded-2xl bg-white/[0.03] divide-y divide-white/[0.05]">
          {replies.length > 0 ? (
            replies.map((reply, idx) => {
              const confirming = pendingDeleteReplyId === reply.id;
              const deleting = deletingReplyId === reply.id;
              return (
                <div
                  key={reply.id}
                  data-testid="bbs-reply-item"
                  className="space-y-2 px-4 py-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <Avatar name={reply.author} />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="font-medium text-neutral-200">{reply.author}</span>
                          <span className="font-mono text-[10px] text-neutral-400">#{idx + 1}</span>
                          {reply.createdAt ? (
                            <span className="tabular-nums text-[10px] text-neutral-400">
                              {formatBbsTime(reply.createdAt, locale)}
                            </span>
                          ) : null}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-neutral-300">
                          {reply.text}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      ref={(node) => {
                        if (node) replyDeleteButtonRefs.current.set(reply.id, node);
                        else replyDeleteButtonRefs.current.delete(reply.id);
                      }}
                      data-testid={`bbs-reply-delete-${reply.id}`}
                      aria-label={`${t("welcome.community.commentDelete")} #${idx + 1}`}
                      onClick={() => requestDeleteReply(reply.id)}
                      className="shrink-0 rounded-md p-1 text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-neutral-200"
                    >
                      <Trash2 size={12} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  </div>
                  {confirming ? (
                    <div
                      data-testid="bbs-reply-delete-confirm-row"
                      onKeyDown={(event) => {
                        if (event.key !== "Escape") return;
                        event.preventDefault();
                        cancelDeleteReply(reply.id);
                      }}
                      className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200"
                    >
                      <span>{t("welcome.community.commentDeleteConfirm")}</span>
                      <button
                        type="button"
                        ref={replyDeleteCancelRef}
                        data-testid="bbs-reply-delete-cancel"
                        onClick={() => cancelDeleteReply(reply.id)}
                        className="rounded-md bg-white/10 px-2 py-0.5 text-white transition-colors hover:bg-white/20"
                      >
                        {t("welcome.community.commentDeleteCancel")}
                      </button>
                      <button
                        type="button"
                        data-testid="bbs-reply-delete-confirm"
                        disabled={deleting}
                        onClick={() => void confirmDeleteReply(reply.id)}
                        className="rounded-md bg-rose-500/10 px-2 py-0.5 font-medium text-rose-400 transition-colors hover:bg-rose-500/20 disabled:opacity-40"
                      >
                        {deleting ? t("common.loading") : t("welcome.community.commentDeleteAction")}
                      </button>
                      {replyDeleteError ? (
                        <span role="alert" data-testid="bbs-reply-delete-error" className="text-rose-300">
                          {replyDeleteError}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })
          ) : (
            <p className="px-4 py-6 text-center text-xs text-neutral-400">
              {t("welcome.community.commentEmpty")}
            </p>
          )}
        </div>

        {/* Reply Composer */}
        <form onSubmit={submitReply} className="space-y-2">
          {replyError ? (
            <div
              role="alert"
              data-testid="bbs-reply-error"
              className="flex items-center justify-between gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200"
            >
              <span>{replyError}</span>
              <button
                type="button"
                data-testid="bbs-reply-retry"
                onClick={() => void submitReply()}
                disabled={submittingReply}
                className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-40"
              >
                {t("error.retry")}
              </button>
            </div>
          ) : null}
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <textarea
                ref={replyInputRef}
                data-testid="bbs-reply-input"
                rows={3}
                value={replyDraft}
                onChange={(event) => setReplyDraft(event.target.value)}
                maxLength={500}
                readOnly={submittingReply}
                placeholder={t("welcome.community.discussionReplyPlaceholder")}
                aria-label={t("welcome.community.discussionReplyPlaceholder")}
                aria-describedby="bbs-reply-hint"
                aria-keyshortcuts="Control+Enter Meta+Enter"
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void submitReply();
                  }
                }}
                className="min-h-20 min-w-0 flex-1 resize-y rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-xs text-white placeholder:text-neutral-400 outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
              />
              <span id="bbs-reply-hint" className="text-[10px] text-neutral-400">
                {t("welcome.community.discussionReplyHint")}
              </span>
            </div>
            <button
              type="submit"
              data-testid="bbs-reply-submit"
              aria-busy={submittingReply}
              disabled={!replyDraft.trim() || submittingReply}
              className="mt-0.5 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-medium text-black transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send size={12} strokeWidth={1.8} aria-hidden="true" />
              <span>
                {submittingReply
                  ? t("welcome.community.discussionReplySending")
                  : t("welcome.community.discussionReplySubmit")}
              </span>
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div data-testid="community-discussions-bbs" className="space-y-4">
      {/* Board filter pills & sort */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("welcome.community.categories")}>
          <button
            type="button"
            aria-pressed={board === "all"}
            onClick={() => setBoard("all")}
            className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${
              board === "all" ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"
            }`}
          >
            {t("welcome.community.all")}
          </button>
          {DISCUSSION_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={board === cat.id}
              onClick={() => setBoard(cat.id)}
              className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${
                board === cat.id ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-white"
              }`}
            >
              {t(cat.labelKey)}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5"
          role="group"
          aria-label={t("welcome.community.sort")}
        >
          {[
            { id: "latest", labelKey: "welcome.community.discussionSortLatest" },
            { id: "hot", labelKey: "welcome.community.discussionSortHot" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={sortBy === opt.id}
              data-testid={`bbs-sort-${opt.id}`}
              onClick={() => setSortBy(opt.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${
                sortBy === opt.id
                  ? "bg-white/10 font-medium text-white"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {t(opt.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* BBS Thread List */}
      {filteredThreads.length > 0 ? (
        <div
          data-testid="bbs-thread-list"
          className="overflow-hidden rounded-2xl bg-white/[0.03] divide-y divide-white/[0.05]"
        >
          {filteredThreads.map((thread, index) => {
            const author = resolveAuthor(thread, t("welcome.community.commentAuthorFallback"));
            const liked = Boolean(likesByPost[thread.id]);
            const likeLabel = formatLikeCount(thread.stats?.likes, liked);
            const replyCount = (commentsByPost[thread.id] || []).length;
            const catLabel = categoryLabelMap[thread.discussionCategory || "general"] || "";
            const excerpt = localized(thread.body, locale).replace(/\s+/g, " ").trim();
            return (
              <article
                key={thread.id}
                data-testid="bbs-thread-row"
                className="flex items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-white/[0.03]"
              >
                <button
                  type="button"
                  ref={(node) => {
                    if (node) threadButtonRefs.current.set(thread.id, node);
                    else threadButtonRefs.current.delete(thread.id);
                  }}
                  tabIndex={thread.id === activeThreadRowId ? 0 : -1}
                  data-testid="bbs-thread-open"
                  data-thread-id={thread.id}
                  onFocus={() => setFocusedThreadId(thread.id)}
                  onClick={() => openThread(thread)}
                  onKeyDown={(event) => handleThreadKeyDown(event, index)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                >
                  <Avatar name={author.name} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {thread.pinned ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-[#a7ffd4]">
                          <Pin size={9} aria-hidden="true" />
                          {t("welcome.community.discussionPinned")}
                        </span>
                      ) : null}
                      {catLabel ? (
                        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-neutral-400">
                          {catLabel}
                        </span>
                      ) : null}
                      <h2 className="truncate text-xs font-medium text-neutral-100">
                        {localized(thread.title, locale)}
                      </h2>
                    </div>
                    {excerpt ? (
                      <p className="line-clamp-1 text-xs text-neutral-400">{excerpt}</p>
                    ) : null}
                    <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                      <span className="text-neutral-300">{author.name}</span>
                      {author.verified ? (
                        <CheckCircle2 size={11} className="text-[#a7ffd4]" aria-hidden="true" />
                      ) : null}
                      {thread.createdAt ? (
                        <span className="tabular-nums">· {formatBbsTime(thread.createdAt, locale)}</span>
                      ) : null}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    aria-pressed={liked}
                    aria-label={t("welcome.community.like")}
                    onClick={() => onToggleLike?.(thread.id)}
                    className={`inline-flex items-center gap-1 text-[11px] transition-colors ${
                      liked ? "text-rose-400" : "text-neutral-400 hover:text-white"
                    }`}
                  >
                    <Heart size={13} strokeWidth={1.7} fill={liked ? "currentColor" : "none"} aria-hidden="true" />
                    <span className="font-mono tabular-nums">{likeLabel || "0"}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${replyCount} ${t("welcome.community.discussionReplies")}`}
                    onClick={() => openThread(thread)}
                    className="inline-flex items-center gap-1 text-[11px] text-neutral-400 transition-colors hover:text-white"
                  >
                    <MessageSquare size={13} strokeWidth={1.7} aria-hidden="true" />
                    <span className="font-mono tabular-nums">{replyCount}</span>
                  </button>
                  {thread.isUserPost ? (
                    <button
                      type="button"
                      aria-label={t("welcome.community.deletePost")}
                      onClick={() => onDeletePost?.(thread.id)}
                      className="rounded-md p-1 text-neutral-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 size={12} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <p role="status" className="py-16 text-center text-xs text-neutral-400">
          {t("welcome.community.discussionEmpty")}
        </p>
      )}
    </div>
  );
}

CommunityDiscussionsBbs.propTypes = {
  userDiscussions: PropTypes.array,
  searchQuery: PropTypes.string,
  locale: PropTypes.string,
  t: PropTypes.func.isRequired,
  commentsByPost: PropTypes.object,
  likesByPost: PropTypes.object,
  onToggleLike: PropTypes.func,
  onAddComment: PropTypes.func,
  onDeleteComment: PropTypes.func,
  onDeletePost: PropTypes.func,
};
