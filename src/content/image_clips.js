import { VOO_BRAND_MARK_PATH, VOO_BRAND_MARK_VIEW_BOX } from "../shared/voo_brand_mark.js";
import { mediaUrlToDataUrl } from "./dom-utils.js";
import { isReadyResultImage } from "./result_collection.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

function createClipButton(document, image, adapter, importImage) {
  const zh = document.documentElement.lang.toLowerCase().startsWith("zh");
  const idle = zh ? "添加到 VOO 画布" : "Add to VOO canvas";
  const busy = zh ? "正在添加" : "Adding to VOO canvas";
  const done = zh ? "已添加到 VOO 画布" : "Added to VOO canvas";
  const failed = zh ? "添加失败，点击重试" : "Could not add image. Click to retry";
  const button = document.createElement("button");
  button.type = "button";
  const label = document.createElement("span");
  label.setAttribute("role", "status");
  const icon = document.createElementNS(SVG_NAMESPACE, "svg");
  icon.setAttribute("viewBox", VOO_BRAND_MARK_VIEW_BOX);
  icon.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(SVG_NAMESPACE, "path");
  shape.setAttribute("d", VOO_BRAND_MARK_PATH);
  shape.setAttribute("fill", "currentColor");
  icon.append(shape);
  button.append(icon, label);
  const setLabel = (text) => {
    button.title = text;
    button.setAttribute("aria-label", text);
    label.textContent = text;
  };
  setLabel(idle);
  let reset;
  button.addEventListener("click", async (event) => {
    if (!event.isTrusted) return;
    event.preventDefault();
    event.stopPropagation();
    if (button.disabled || !image.isConnected) return;
    clearTimeout(reset);
    button.disabled = true;
    setLabel(busy);
    try {
      const dataUrl = await mediaUrlToDataUrl(image.currentSrc || image.src, adapter.backgroundFetch, image);
      const name = (image.alt || (adapter.platform === "gemini" ? "Gemini image" : "ChatGPT image")).trim();
      const result = await importImage(dataUrl, name.slice(0, 120));
      setLabel(result?.ok ? done : failed);
    } catch {
      setLabel(failed);
    } finally {
      reset = setTimeout(() => {
        button.disabled = false;
        if (button.title === done) setLabel(idle);
      }, 1300);
    }
  });
  return button;
}

/** Match provider images without wrapping or changing their native controls. */
export function mountImageClips(document, adapter, importImage) {
  const view = document.defaultView;
  const host = document.createElement("div");
  host.id = "voo-create-image-clips";
  Object.assign(host.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483646" });
  const root = host.attachShadow({ mode: "open" });
  const style = new view.CSSStyleSheet();
  style.replaceSync(`
    button {
      all: initial;
      position: absolute;
      display: grid;
      place-items: center;
      box-sizing: border-box;
      width: 32px;
      height: 32px;
      border: 1px solid rgb(255 255 255 / 0.35);
      border-radius: 50%;
      background: linear-gradient(160deg, #a7ffd4, #e5b2ff);
      color: #000;
      cursor: pointer;
      pointer-events: auto;
    }
    button[hidden] { display: none; }
    button:disabled { cursor: wait; }
    button:focus-visible { outline: 2px solid white; outline-offset: 2px; }
    svg { width: 21px; height: 21px; }
    span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  `);
  root.adoptedStyleSheets = [style];
  document.body.append(host);

  const clips = new Map();
  let updateQueued = false;
  let scanNeeded = false;
  const sizes = new view.ResizeObserver(() => schedule());
  const visibility = new view.IntersectionObserver(() => schedule(), { threshold: [0, 0.99, 1] });

  function scan() {
    const previews = new Set(adapter.collectGeneratedPreviews().filter(isReadyResultImage));
    for (const [image, button] of clips) {
      if (previews.has(image)) continue;
      clips.delete(image);
      button.remove();
      sizes.unobserve(image);
      visibility.unobserve(image);
    }
    for (const image of previews) {
      if (clips.has(image)) continue;
      const button = createClipButton(document, image, adapter, importImage);
      clips.set(image, button);
      root.append(button);
      sizes.observe(image);
      visibility.observe(image);
    }
  }

  function schedule(rescan = false) {
    scanNeeded ||= rescan;
    if (updateQueued) return;
    updateQueued = true;
    view.requestAnimationFrame(() => {
      updateQueued = false;
      if (scanNeeded) scan();
      scanNeeded = false;
      for (const [image, button] of clips) {
        const { right, bottom, width, height } = image.getBoundingClientRect();
        button.hidden = width < 40 || height < 40 || right > view.innerWidth ||
          bottom > view.innerHeight || right < 40 || bottom < 40;
        if (button.hidden) continue;
        button.style.left = `${right - 40}px`;
        button.style.top = `${bottom - 40}px`;
      }
    });
  }

  new view.MutationObserver(() => schedule(true)).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src", "srcset", "data-testid", "data-test-id"],
  });
  document.addEventListener("load", (event) => {
    if (event.target instanceof view.HTMLImageElement) schedule(true);
  }, true);
  document.addEventListener("visibilitychange", () => schedule(true));
  document.addEventListener("transitionend", () => schedule(), true);
  document.addEventListener("animationend", () => schedule(), true);
  view.addEventListener("scroll", () => schedule(), true);
  view.addEventListener("resize", () => schedule());
  schedule(true);
}
