import { t } from "./i18n.js";

/**
 * Minimal reload prompt for an activated offline-shell update. Plain DOM so
 * the shell stays independent of the React tree and is easy to remove.
 */
export function showOfflineShellUpdatePrompt({ onReload = () => window.location.reload() } = {}) {
  if (typeof document === "undefined" || document.querySelector("[data-offline-update]")) return null;
  const banner = document.createElement("div");
  banner.dataset.offlineUpdate = "1";
  banner.setAttribute("role", "status");
  banner.style.cssText = [
    "position:fixed", "left:50%", "bottom:18px", "transform:translateX(-50%)", "z-index:9999",
    "display:flex", "align-items:center", "gap:12px", "padding:10px 12px 10px 16px",
    "border-radius:12px", "background:#161616", "color:#f5f5f5",
    "border:1px solid rgba(255,255,255,.12)", "box-shadow:0 12px 32px rgba(0,0,0,.45)",
    "font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace",
  ].join(";");
  const text = document.createElement("span");
  text.textContent = t("offline.updateAvailable");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = t("offline.reload");
  button.style.cssText = [
    "border:0", "border-radius:8px", "padding:6px 10px", "background:#a7ffd4",
    "color:#0a0a0a", "font:inherit", "font-weight:600", "cursor:pointer",
  ].join(";");
  button.addEventListener("click", onReload);
  banner.append(text, button);
  document.body.appendChild(banner);
  return banner;
}
