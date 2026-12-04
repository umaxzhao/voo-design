/**
 * Zero-dependency Electron IPC sender origin guard.
 *
 * Kept separate from `local_backend_bridge.js` so standalone Node services
 * (like the packaged VOO Local Engine daemon and `hy3d_swift_manager.js`)
 * never pull in Electron-only CLI agent modules.
 */

/**
 * Only our own app frames may drive local privileged IPC channels. The
 * packaged app loads from `file://`, the dev build from the Vite server;
 * any other page is refused.
 */
export function isAuthorizedSender(event) {
  const frameUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || "";
  if (typeof frameUrl !== "string" || !frameUrl) return false;
  const devUrl = process.env.VITE_DEV_SERVER_URL || "http://localhost:5173";
  return (
    frameUrl.startsWith("file://") ||
    frameUrl.startsWith(devUrl) ||
    frameUrl.startsWith("http://127.0.0.1:5173")
  );
}
