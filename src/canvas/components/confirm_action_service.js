/**
 * Promise-based confirmation used outside React render paths.
 * The host installs a handler; without one it falls back to window.confirm.
 */
let handler = null;

export function setConfirmActionHandler(next) {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export function confirmAction(options) {
  if (handler) return handler(options);
  if (typeof window !== "undefined" && typeof window.confirm === "function") {
    const message = typeof options === "string" ? options : options?.body || options?.title || "";
    return Promise.resolve(window.confirm(message));
  }
  return Promise.resolve(false);
}
