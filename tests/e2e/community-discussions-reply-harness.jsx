import React from "react";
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
  "welcome.community.commentAuthorFallback": "Designer",
  "welcome.community.like": "Like",
  "welcome.community.all": "All",
  "error.retry": "Retry",
};

/**
 * Isolated discussion feed for the reply state machine: the first submit fails
 * after a short delay, the retry succeeds, so busy/error/retry/focus are real.
 */
export function mountDiscussionReplyHarness() {
  const element = document.createElement("div");
  element.id = "bbs-reply-harness";
  element.style.cssText =
    "position:fixed;inset:0;z-index:9999;overflow:auto;background:#0a0a0a;padding:16px;";
  document.body.append(element);
  const root = createRoot(element);
  const state = { attempts: 0 };
  root.render(
    <CommunityDiscussionsBbs
      t={(key) => COPY[key] ?? key}
      locale="en"
      onAddComment={async () => {
        state.attempts += 1;
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (state.attempts === 1) throw new Error("Network unavailable");
      }}
    />,
  );
  return {
    state,
    close() {
      root.unmount();
      element.remove();
    },
  };
}
