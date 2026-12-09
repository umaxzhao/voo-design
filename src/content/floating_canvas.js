import { VOO_BRAND_MARK_PATH, VOO_BRAND_MARK_VIEW_BOX } from "../shared/voo_brand_mark.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const HOVER_OPEN_DELAY = 0;
const HOVER_CLOSE_DELAY = 500;
const DOCK_MIN_VIEWPORT = 900;
const DOCK_MAX_PANEL = 900;
const DOCK_MAX_RESIZE = 1400;
const DOCK_MIN_PANEL = 420;
const DOCK_MIN_PAGE = 320;
const DOCK_GUTTER = 0;
const DOCK_WIDTH_KEY = "voo.panel.width";

/** Editor width when the in-page panel is docked beside the chat page. */
export function dockWidthFor(viewportWidth) {
  return Math.min(
    DOCK_MAX_PANEL,
    Math.max(DOCK_MIN_PANEL, Math.round(viewportWidth * 0.55)),
    viewportWidth - DOCK_GUTTER - 120,
  );
}

/** A remembered drag width, kept below the viewport so the chat page survives. */
export function clampDockWidth(width, viewportWidth) {
  const max = Math.max(
    DOCK_MIN_PANEL,
    Math.min(DOCK_MAX_RESIZE, viewportWidth - DOCK_MIN_PAGE),
  );
  return Math.round(Math.min(max, Math.max(DOCK_MIN_PANEL, width)));
}

import { mediaUrlToDataUrl } from "./dom-utils.js";
import { isReadyResultImage } from "./result_collection.js";

export function conversationKey(url) {
  const { hostname, pathname } = new URL(url);
  const match = hostname === "gemini.google.com"
    ? pathname.match(/^\/(?:u\/\d+\/)?app\/([a-zA-Z0-9_-]+)\/?$/)
    : pathname.match(/\/c\/([a-zA-Z0-9_-]+)\/?$/);
  return match ? (hostname === "gemini.google.com" ? "gemini-" : "chatgpt-") + match[1] : null;
}

function attachStyles(shadow) {
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
    :host {
      --panel-inset: 12px;
      --launcher-gutter: 68px;
      --panel-width: min(760px, max(420px, 50vw), calc(100vw - var(--launcher-gutter) - var(--panel-inset)));
    }
    button {
      position: fixed;
      top: 50%;
      right: 20px;
      transform: translateY(-50%);
      display: grid;
      place-items: center;
      box-sizing: border-box;
      width: 40px;
      height: 40px;
      padding: 0;
      border: 1px solid rgb(255 255 255 / 0.32);
      border-radius: 50%;
      background: linear-gradient(135deg, rgb(255 255 255 / 0.38), transparent 48%, rgb(0 0 0 / 0.10)) #b3ccff;
      color: #000000;
      cursor: pointer;
      animation: launcher-palette 12s linear infinite;
    }
    button:hover { transform: translateY(-50%) scale(1.08); }
    iframe {
      position: fixed;
      top: var(--panel-inset);
      right: 0;
      box-sizing: border-box;
      width: var(--panel-width);
      height: calc(100% - 2 * var(--panel-inset));
      border: 2px solid #b2ffd6;
      border-right: 0;
      border-radius: 16px 0 0 16px;
      background: #171717;
    }
    .resize {
      position: fixed;
      top: var(--panel-inset);
      bottom: var(--panel-inset);
      right: var(--panel-width);
      width: 8px;
      cursor: ew-resize;
      touch-action: none;
    }
    .resize[hidden] { display: none; }
    .resize::after {
      content: "";
      position: absolute;
      inset: 50% 3px auto;
      height: 48px;
      transform: translateY(-50%);
      border-radius: 999px;
      background: rgb(178 255 214 / 0.35);
      opacity: 0;
      transition: opacity 120ms ease;
    }
    .resize:hover::after { opacity: 1; }
    svg { animation: voo-loading-turn 1.8s linear infinite; }
    @keyframes voo-loading-turn { to { transform: rotate(360deg); } }
    @keyframes launcher-palette {
      0% { background-color: #b3ccff; }
      8.333%, 33.333% { background-color: #e5b2ff; }
      41.666%, 66.666% { background-color: #b2ffd6; }
      75%, 100% { background-color: #b3ccff; }
    }
    @media (prefers-reduced-motion: reduce) {
      button, svg { animation: none; }
      button:hover { transform: translateY(-50%); }
    }
  `);
  shadow.adoptedStyleSheets = [styles];
}

function createLauncherLogo(document) {
  const logo = document.createElementNS(SVG_NAMESPACE, "svg");
  logo.setAttribute("viewBox", VOO_BRAND_MARK_VIEW_BOX);
  logo.setAttribute("width", "28");
  logo.setAttribute("height", "28");
  logo.setAttribute("aria-hidden", "true");
  const mark = document.createElementNS(SVG_NAMESPACE, "path");
  mark.setAttribute("d", VOO_BRAND_MARK_PATH);
  mark.setAttribute("fill", "currentColor");
  logo.append(mark);
  return logo;
}

/** Mount the Voo Create launcher without inheriting the chat page's styles. */
export function mountFloatingCanvas({ document, panelUrl, adapter }) {
  if (!document.body || document.getElementById("voo-create-floating-canvas")) return;

  const host = document.createElement("div");
  host.id = "voo-create-floating-canvas";
  Object.assign(host.style, {
    all: "initial",
    position: "fixed",
    zIndex: "2147483647",
  });
  const shadow = host.attachShadow({ mode: "open" });
  attachStyles(shadow);
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.title = "Voo Create";
  toggle.append(createLauncherLogo(document));
  toggle.setAttribute("aria-label", "Voo Create");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "voo-create-panel");
  toggle.setAttribute("aria-pressed", "false");

  const panel = document.createElement("iframe");
  panel.id = "voo-create-panel";
  panel.title = "Voo Create";
  panel.hidden = true;
  let pinned = false;
  let docked = false;
  let savedBodyStyles = null;
  let showTimer;
  let hideTimer;
  const view = document.defaultView;
  let rememberedWidth = null;
  try {
    const stored = Number(view.localStorage.getItem(DOCK_WIDTH_KEY));
    if (Number.isFinite(stored) && stored > 0) rememberedWidth = stored;
  } catch {
    // Storage may be blocked on the chat origin; the default width still works.
  }
  const extensionOrigin = panelUrl.split("/").slice(0, 3).join("/");
  let session;
  let delivered = new Set();
  let pending;
  let previousImages = new Map();
  const previews = () => adapter?.collectGeneratedPreviews().filter(isReadyResultImage) ?? [];
  const src = (image) => image.currentSrc || image.src;
  function syncRoute() {
    const next = conversationKey(view.location.href);
    if (next === session) return;
    if (session !== undefined) previousImages = new Map(lastScan);
    session = next;
    delivered = new Set();
    pending = null;
    panel.src = next ? panelUrl + "?session=" + encodeURIComponent(next) : panelUrl;
  }
  let lastScan = [];
  view.addEventListener("message", async (event) => {
    if (event.source !== panel.contentWindow || event.origin !== extensionOrigin ||
        !["voo-session-pull", "voo-session-ack"].includes(event.data?.type) || panel.hidden) return;
    syncRoute();
    if (!session || event.data.session !== session) return;
    if (event.data.type === "voo-session-ack") {
      if (pending && pending.token === event.data.token) {
        delivered.add(pending.url);
        pending = null;
      }
      return;
    }
    if (pending && Date.now() - pending.started < 12000) return;
    const route = session;
    const seen = delivered;
    lastScan = previews().map(image => [image, src(image)]);
    for (const [image, url] of lastScan) {
      if (seen.has(url) || previousImages.get(image) === url) continue;
      const task = { url, started: Date.now(), token: crypto.randomUUID() };
      pending = task;
      try {
        const dataUrl = await mediaUrlToDataUrl(url, adapter.backgroundFetch, image);
        if (conversationKey(view.location.href) !== route || !image.isConnected || pending !== task) return;
        panel.contentWindow.postMessage({ type: "voo-session-image", session: route, token: task.token, dataUrl }, extensionOrigin);
      } catch { if (pending === task) pending = null; }
      break;
    }
  });
  view.setInterval(() => { if (!panel.hidden && panel.isConnected) syncRoute(); }, 500);
  const viewportWidth = () =>
    document.documentElement.clientWidth || view.innerWidth;

  function currentDockWidth() {
    const viewport = viewportWidth();
    const desired = rememberedWidth ?? dockWidthFor(viewport);
    return clampDockWidth(desired, viewport);
  }

  function updateDockWidth() {
    const width = currentDockWidth();
    host.style.setProperty("--panel-width", `${width}px`);
    // clientWidth excludes the host page scrollbar; 100vw would not, leaving
    // the editor's right edge under it.
    document.body.style.width = `${Math.max(0, viewportWidth() - width - DOCK_GUTTER)}px`;
    document.body.style.maxWidth = "none";
  }

  function setDocked(next) {
    const shouldDock = Boolean(next) && viewportWidth() >= DOCK_MIN_VIEWPORT;
    if (shouldDock === docked) {
      if (docked) updateDockWidth();
      return;
    }
    docked = shouldDock;
    resize.hidden = !docked;
    if (docked) {
      const body = document.body;
      savedBodyStyles = {
        width: body.style.width,
        maxWidth: body.style.maxWidth,
        overflowX: body.style.overflowX,
        transform: body.style.transform,
        transition: body.style.transition,
      };
      document.documentElement.dataset.vooDocked = "true";
      body.style.transition = "width 160ms ease";
      body.style.overflowX = "hidden";
      // A transformed body becomes the containing block for the chat page's
      // fixed chrome, so it reflows into the space left of the editor instead
      // of staying pinned to the full viewport under it.
      body.style.transform = "translateZ(0)";
      updateDockWidth();
      return;
    }
    delete document.documentElement.dataset.vooDocked;
    host.style.removeProperty("--panel-width");
    if (savedBodyStyles) {
      Object.assign(document.body.style, savedBodyStyles);
      savedBodyStyles = null;
    }
  }

  function setOpen(open) {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-pressed", String(pinned));
    setDocked(open);
    if (open) {
      syncRoute();
      if (!panel.isConnected) shadow.append(panel);
    }
    // A hover preview covers the launcher; a pinned panel keeps it so the
    // user can click again to close.
    toggle.style.visibility = open && !pinned ? "hidden" : "visible";
  }

  toggle.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(hideTimer);
    if (panel.hidden) showTimer = setTimeout(() => setOpen(true), HOVER_OPEN_DELAY);
  });
  function scheduleHide(event) {
    if (event.pointerType !== "mouse") return;
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (pinned || panel.hidden) return;
    hideTimer = setTimeout(() => {
      if (!panel.matches(":hover") && !toggle.matches(":hover")) setOpen(false);
    }, HOVER_CLOSE_DELAY);
  }
  toggle.addEventListener("pointerleave", scheduleHide);
  panel.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  panel.addEventListener("pointerleave", scheduleHide);
  toggle.addEventListener("click", () => {
    pinned = !pinned;
    setOpen(pinned);
  });
  view.addEventListener("resize", () => {
    if (!pinned || panel.hidden) return;
    if (!docked && viewportWidth() >= DOCK_MIN_VIEWPORT) setDocked(true);
    else if (docked && viewportWidth() < DOCK_MIN_VIEWPORT) setDocked(false);
    else if (docked) updateDockWidth();
  });
  const resize = document.createElement("div");
  resize.className = "resize";
  resize.hidden = true;
  resize.setAttribute("aria-hidden", "true");
  resize.addEventListener("pointerdown", (event) => {
    if (!docked) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = currentDockWidth();
    const move = (moveEvent) => {
      rememberedWidth = clampDockWidth(
        startWidth + (startX - moveEvent.clientX),
        view.innerWidth,
      );
      updateDockWidth();
    };
    const stop = () => {
      view.removeEventListener("pointermove", move);
      view.removeEventListener("pointerup", stop);
      view.removeEventListener("pointercancel", stop);
      try {
        view.localStorage.setItem(DOCK_WIDTH_KEY, String(currentDockWidth()));
      } catch {
        // Width persistence is optional.
      }
    };
    view.addEventListener("pointermove", move);
    view.addEventListener("pointerup", stop);
    view.addEventListener("pointercancel", stop);
  });
  shadow.append(toggle, resize);
  // Outside body: a docked body is narrowed and transformed, and the editor
  // must stay anchored to the real viewport on its right.
  document.documentElement.append(host);
}
