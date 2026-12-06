import * as UZIPModule from "uzip";
import { buildEditorHtml } from "./editor_html_clipboard.js";

const UZIP = UZIPModule.encode ? UZIPModule : UZIPModule.default;
const ASSET_EXTENSIONS = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/ogg": "ogv",
  "video/quicktime": "mov",
  "video/x-m4v": "m4v",
};

/** Package the editable HTML/CSS renderer inherited from Voo Create. */
export async function buildHtmlProject(doc, { name, engine, selectedIds, resolveCanvas, signal }) {
  const markup = await buildEditorHtml(doc, { engine, selectedIds, resolveCanvas, signal }).catch((error) => {
    if (!["html-export-image-source", "html-export-video-source"].includes(error?.message)) throw error;
    throw new Error("EXPORT_HTML_ASSET", { cause: error });
  });
  const page = document.implementation.createHTMLDocument(name || "VOO");
  page.documentElement.lang = navigator.language || "en";
  const charset = page.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  page.head.prepend(charset);
  const viewport = page.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1";
  page.head.append(viewport);
  const stylesheet = page.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "styles.css";
  page.head.append(stylesheet);

  // Keep the fragment inert until its media URLs have been replaced with
  // archive entries. This avoids loading remote assets as a side effect of parsing.
  const fragment = page.createElement("template");
  fragment.innerHTML = markup;
  const entries = {};
  const assets = new Map();
  function packageAsset(source) {
    if (assets.has(source)) return assets.get(source);
    if (!/^(?:https?:\/\/|data:(?:image|video)\/)/i.test(source)) {
      throw new Error("EXPORT_HTML_ASSET");
    }
    const id = assets.size + 1;
    const asset = (async () => {
      signal?.throwIfAborted();
      const response = await fetch(source, { signal, credentials: "omit" });
      const blob = await response.blob();
      const extension = ASSET_EXTENSIONS[blob.type.split(";")[0]];
      if (!response.ok || !extension || !blob.size) throw new Error("EXPORT_HTML_ASSET");
      const path = `assets/asset-${id}.${extension}`;
      entries[path] = new Uint8Array(await blob.arrayBuffer());
      return path;
    })().catch((error) => {
      signal?.throwIfAborted();
      throw new Error("EXPORT_HTML_ASSET", { cause: error });
    });
    assets.set(source, asset);
    return asset;
  }

  const styleElements = [...fragment.content.querySelectorAll("style")];
  const rawCss = styleElements.map((style) => style.textContent).join("\n");
  styleElements.forEach((style) => style.remove());
  const cssUrls = /url\((?:"([^"]+)"|'([^']+)'|([^\s)]+))\)/g;
  const replacements = await Promise.all(Array.from(rawCss.matchAll(cssUrls), async (match) => {
    const source = match[1] ?? match[2] ?? match[3];
    return source.startsWith("#") ? match[0] : `url("${await packageAsset(source)}")`;
  }));
  let urlIndex = 0;
  const css = rawCss.replace(cssUrls, () => replacements[urlIndex++]);
  await Promise.all(Array.from(fragment.content.querySelectorAll("img[src], video[src]"), async (node) => {
    node.setAttribute("src", await packageAsset(node.getAttribute("src")));
  }));
  signal?.throwIfAborted();
  page.body.append(fragment.content);
  const encoder = new TextEncoder();
  entries["index.html"] = encoder.encode(`<!doctype html>\n${page.documentElement.outerHTML}`);
  entries["styles.css"] = encoder.encode(`html, body { margin: 0; }\n${css}\n`);
  return new Blob([UZIP.encode(entries)], { type: "application/zip" });
}
