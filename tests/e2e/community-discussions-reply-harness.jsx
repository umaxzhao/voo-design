import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import CommunityDiscussionsBbs from "../../src/canvas/components/community_discussions_bbs.jsx";

const COPY = {
  "welcome.community.discussionReplyPlaceholder": "Write a reply…",
  "welcome.community.discussionReplyHint": "Ctrl/Cmd + Enter to send",
  "welcome.community.discussionReplySubmit": "Post reply",
  "welcome.community.discussionReplySending": "Sending…",
  "welcome.community.discussionReplyFailed": "Could not post your reply. Try again.",
  "welcome.community.discussionReplies": "replies",
  "welcome.community.discussionBack": "Back to discussions",
  "welcome.community.discussionSortLatest": "Latest",
  "welcome.community.discussionSortHot": "Popular",
  "welcome.community.discussionPinned": "Pinned",
  "welcome.community.commentEmpty": "No comments yet. Be the first to comment.",
  "welcome.community.commentDelete": "Delete comment",
  "welcome.community.deletePost": "Delete post",
  "welcome.community.commentDeleteConfirm": "Delete this reply?",
  "welcome.community.commentDeleteCancel": "Cancel",
  "welcome.community.commentDeleteAction": "Delete",
  "welcome.community.commentDeleteFailed": "Could not delete this reply. Try again.",
  "welcome.community.commentAuthorFallback": "Designer",
  "welcome.community.like": "Like",
  "welcome.community.all": "All",
  "common.loading": "Loading…",
  "error.retry": "Retry",
};

const THREAD_ID = "bbs-welcome-voo";
const INITIAL_REPLIES = [
  { id: "reply-existing", author: "Designer", text: "An existing reply", createdAt: Date.now() },
  { id: "reply-keep", author: "Designer", text: "A second reply", createdAt: Date.now() - 1000 },
];
const USER_THREAD = {
  id: "user-thread-a",
  kind: "discussion",
  discussionCategory: "general",
  title: { en: "My own thread", zh: "我的帖子" },
  body: { en: "A thread I posted.", zh: "我发布的帖子。" },
  author: { name: "Designer" },
  stats: { likes: 1 },
  createdAt: Date.now(),
  isUserPost: true,
};

function Harness({ state }) {
  const [comments, setComments] = useState({ [THREAD_ID]: INITIAL_REPLIES });
  return (
    <CommunityDiscussionsBbs
      t={(key) => COPY[key] ?? key}
      locale="en"
      userDiscussions={[USER_THREAD]}
      commentsByPost={comments}
      onAddComment={async () => {
        state.addAttempts += 1;
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (state.addAttempts === 1) throw new Error("Network unavailable");
      }}
      onDeleteComment={async (threadId, replyId) => {
        state.deleteAttempts += 1;
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (state.deleteAttempts === 1) throw new Error("Delete failed");
        setComments((previous) => ({
          ...previous,
          [threadId]: (previous[threadId] ?? []).filter((reply) => reply.id !== replyId),
        }));
      }}
    />
  );
}

/**
 * Isolated discussion feed for the reply state machine: the first add and the
 * first delete fail after a short delay, the retries succeed, so busy, error,
 * retry and focus states are real.
 */
export function mountDiscussionReplyHarness() {
  const element = document.createElement("div");
  element.id = "bbs-reply-harness";
  element.style.cssText =
    "position:fixed;inset:0;z-index:9999;overflow:auto;background:#0a0a0a;padding:16px;";
  document.body.append(element);
  const root = createRoot(element);
  const state = { addAttempts: 0, deleteAttempts: 0 };
  root.render(<Harness state={state} />);
  return {
    state,
    close() {
      root.unmount();
      element.remove();
    },
  };
}
