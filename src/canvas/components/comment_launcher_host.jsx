import { useCallback, useRef, useSyncExternalStore } from "react";

// One launcher, several possible homes. The editor shows the comments entry in
// the top toolbar on wide layouts, but that toolbar is display:none on phones,
// so a second host sits by the mobile tools button. Only enabled hosts take the
// portal, and exactly one is enabled per layout, so the toggle never doubles.
let slots = [];
const listeners = new Set();
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => slots.at(-1)?.element ?? null;
const serverSnapshot = () => null;
const emit = () => {
  for (const listener of listeners) listener();
};
function register(slot, live) {
  slots = slots.filter((entry) => entry !== slot);
  if (live) slots.push(slot);
  emit();
}

export function CommentLauncherHost({ enabled = true }) {
  const slot = useRef({ element: null });
  const ref = useCallback(
    (element) => {
      slot.current.element = element;
      register(slot.current, enabled && Boolean(element));
    },
    [enabled],
  );
  return (
    <span
      ref={ref}
      className="flex shrink-0 items-center empty:hidden"
      data-testid="comment-launcher-host"
    />
  );
}

export function useCommentLauncherHost() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
