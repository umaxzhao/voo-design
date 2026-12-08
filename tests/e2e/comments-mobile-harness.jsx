import React from "react";
import { createRoot } from "react-dom/client";
import EditorCommentsSurface from "../../src/canvas/components/editor_comments_surface.jsx";
import { CommentLauncherHost } from "../../src/canvas/components/comment_launcher_host.jsx";

/** A standalone comments surface for the 390px keyboard fixture. */
export function mountCommentsMobileAudit() {
  const element = document.createElement("div");
  element.id = "comments-mobile-audit";
  Object.assign(element.style, {
    position: "absolute",
    inset: "0",
    pointerEvents: "none",
  });
  document.body.append(element);
  const root = createRoot(element);
  const now = Date.now();
  const comments = [
    {
      id: "mobile-thread-a",
      x: 90,
      y: 80,
      createdAt: now,
      messages: [
        {
          id: "mobile-message-a",
          body: "First mobile thread",
          createdAt: now,
          author: { id: "user-a", name: "Ada" },
        },
      ],
    },
    {
      id: "mobile-thread-b",
      x: 220,
      y: 140,
      createdAt: now,
      messages: [
        {
          id: "mobile-message-b",
          body: "Second mobile thread",
          createdAt: now,
          author: { id: "user-b", name: "Lin" },
        },
      ],
    },
  ];
  const api = { open: false };
  api.render = (patch = {}) => {
    Object.assign(api, patch);
    root.render(
      <>
        <CommentLauncherHost />
        <EditorCommentsSurface
          open={api.open}
          comments={comments}
          onOpen={() => api.render({ open: true })}
          onClose={() => api.render({ open: false })}
          onToggleAddMode={() => {}}
          t={(key) => key}
        />
      </>,
    );
  };
  api.close = () => {
    root.unmount();
    element.remove();
  };
  api.render();
  return api;
}
