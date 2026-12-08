import { useSyncExternalStore } from "react";

// The page-navigation row owns placement; the focused comments surface owns state.
let target = null;
const listeners = new Set();
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const snapshot = () => target;
const serverSnapshot = () => null;
function setTarget(element) {
  if (target === element) return;
  target = element;
  for (const listener of listeners) listener();
}

export function CommentLauncherHost() {
  // Sticky at the row's right edge: the toolbar scrolls horizontally on narrow
  // editors, and the comments entry should never scroll out of reach.
  return <span ref={setTarget} className="sticky right-0 z-10 flex shrink-0 items-center bg-black/90 empty:hidden" data-testid="comment-launcher-host" />;
}

export function useCommentLauncherHost() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
