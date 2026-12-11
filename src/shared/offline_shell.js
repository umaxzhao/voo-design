/**
 * Registers the generated offline-shell service worker when the build flag
 * (VITE_OFFLINE_SHELL=1) is on. The worker updates itself with skipWaiting +
 * clientsClaim, so the page offers a reload instead of silently running old
 * code after a new build takes over.
 */
export function offlineShellEnabled() {
  return import.meta.env?.VITE_OFFLINE_SHELL === "1";
}

export function registerOfflineShell({ onUpdateAvailable } = {}) {
  if (!offlineShellEnabled() || typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  // A first install also fires controllerchange; only a replacement should
  // prompt, otherwise every first visit would show "new version".
  const hadController = Boolean(navigator.serviceWorker.controller);
  let prompted = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || prompted) return;
    prompted = true;
    onUpdateAvailable?.();
  });
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`)
    .catch((error) => console.warn("[offline] Service worker registration failed:", error));
  return { hadController };
}
