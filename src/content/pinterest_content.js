/**
 * Pinterest content script: adds a one-click "To VOO" button on Pin images
 * to copy high-resolution artwork straight into the active VOO Design canvas.
 */

import { BG } from "../shared/messages.js";

const BTN_ATTR = "data-voo-pin-btn";
const MIN_IMG_SIZE = 120;

/** Upgrade a Pinterest thumbnail URL to the highest-resolution /originals/ URL. */
export function upgradePinterestImageUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return "";
  if (!/pinimg\.com/i.test(rawUrl)) return rawUrl;
  return rawUrl.replace(/\/(236x|474x|564x|736x|1200x)\//i, "/originals/");
}

function createButton() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute(BTN_ATTR, "1");
  btn.setAttribute("aria-label", "Send image to VOO Create");
  btn.textContent = "To VOO";
  Object.assign(btn.style, {
    position: "fixed",
    zIndex: "2147483640",
    display: "none",
    alignItems: "center",
    gap: "6px",
    height: "30px",
    padding: "0 12px",
    borderRadius: "9999px",
    border: "1px solid rgba(178, 255, 214, 0.45)",
    background: "rgba(16, 16, 18, 0.92)",
    color: "#f5f5f5",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: "11px",
    fontWeight: "600",
    letterSpacing: "0.02em",
    cursor: "pointer",
    backdropFilter: "blur(8px)",
    transition: "transform 120ms ease, background 120ms ease, border-color 120ms ease",
    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.4)",
  });
  return btn;
}

export function attachPinterestClipper({ doc = globalThis.document, chrome = globalThis.chrome } = {}) {
  if (!doc?.body || !chrome?.runtime?.sendMessage) return () => {};
  if (doc.querySelector(`[${BTN_ATTR}="1"]`)) return () => {};

  const btn = createButton();
  doc.body.appendChild(btn);

  let activeImg = null;
  let busy = false;
  let rafId = null;

  const positionButton = () => {
    rafId = null;
    if (!activeImg || !activeImg.isConnected) {
      btn.style.display = "none";
      return;
    }
    const rect = activeImg.getBoundingClientRect();
    if (rect.width < MIN_IMG_SIZE || rect.height < MIN_IMG_SIZE) {
      btn.style.display = "none";
      return;
    }
    btn.style.display = "inline-flex";
    btn.style.top = `${Math.max(8, Math.round(rect.top + 10))}px`;
    btn.style.left = `${Math.max(8, Math.round(rect.left + 10))}px`;
  };

  const schedulePosition = () => {
    if (rafId !== null) return;
    rafId = globalThis.requestAnimationFrame?.(positionButton) ?? null;
    if (rafId === null) positionButton();
  };

  const findPinImage = (target) => {
    if (!target || typeof target.closest !== "function") return null;
    if (target.tagName === "IMG" && /pinimg\.com/i.test(target.currentSrc || target.src || "")) {
      return target;
    }
    const container =
      target.closest('[data-test-id="pin"], [data-test-id="pinWrapper"], [data-test-id="closeup-image"], a[href*="/pin/"]') ||
      target.parentElement;
    if (!container) return null;
    const img = container.querySelector('img[src*="pinimg.com"]');
    return img || null;
  };

  const onPointerOver = (event) => {
    if (event.target === btn || btn.contains(event.target)) return;
    const img = findPinImage(event.target);
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (rect.width < MIN_IMG_SIZE || rect.height < MIN_IMG_SIZE) return;
    activeImg = img;
    schedulePosition();
  };

  const onScrollOrResize = () => {
    if (activeImg) schedulePosition();
  };

  const onClick = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy || !activeImg) return;
    const rawUrl = activeImg.currentSrc || activeImg.src || "";
    if (!rawUrl) return;
    const upgradedUrl = upgradePinterestImageUrl(rawUrl);
    const title = (activeImg.alt || "Pinterest Image").trim().slice(0, 80);

    busy = true;
    btn.textContent = "Copying…";
    btn.style.borderColor = "rgba(229, 178, 255, 0.7)";
    try {
      const response = await chrome.runtime.sendMessage({
        type: BG.IMPORT_PINTEREST_IMAGE,
        url: upgradedUrl,
        fallbackUrl: rawUrl,
        name: title || "Pinterest Image",
        sourceUrl: globalThis.location?.href || "",
      });
      if (response?.ok) {
        btn.textContent = "✓ Sent to VOO";
        btn.style.borderColor = "#a7ffd4";
        btn.style.color = "#a7ffd4";
      } else {
        btn.textContent = "Retry";
        btn.style.borderColor = "#f87171";
      }
    } catch {
      btn.textContent = "Retry";
      btn.style.borderColor = "#f87171";
    } finally {
      setTimeout(() => {
        busy = false;
        btn.textContent = "To VOO";
        btn.style.color = "#f5f5f5";
        btn.style.borderColor = "rgba(178, 255, 214, 0.45)";
      }, 1600);
    }
  };

  doc.addEventListener("pointerover", onPointerOver, true);
  globalThis.addEventListener?.("scroll", onScrollOrResize, true);
  globalThis.addEventListener?.("resize", onScrollOrResize);
  btn.addEventListener("click", onClick);

  return () => {
    doc.removeEventListener("pointerover", onPointerOver, true);
    globalThis.removeEventListener?.("scroll", onScrollOrResize, true);
    globalThis.removeEventListener?.("resize", onScrollOrResize);
    btn.removeEventListener("click", onClick);
    if (rafId !== null) globalThis.cancelAnimationFrame?.(rafId);
    btn.remove();
  };
}

if (typeof globalThis.location?.hostname === "string" && /pinterest\./i.test(globalThis.location.hostname)) {
  attachPinterestClipper();
}
