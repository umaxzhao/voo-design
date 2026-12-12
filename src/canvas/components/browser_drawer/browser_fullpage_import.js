import { prepareImportTargetProject } from "./browser_import_target.js";
import { useDesignStore } from "../../../store/design_store.js";
import { createGroupNode } from "../../editor/scene_model_groups.js";
import { createRectNode } from "../../editor/scene_model_node_builders.js";
import { createTextNode } from "../../editor/scene_model_text_effects.js";

/** Script to measure and extract DOM elements and text ranges in source coordinates */
export function extractWYSIWYGData(doc) {
  const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const body = doc.body;
  const html = doc.documentElement;
  const scrollH = Math.max(
    body ? body.scrollHeight : 0,
    html ? html.scrollHeight : 0,
    win?.innerHeight || 0,
  );
  const vw = win?.innerWidth || html?.clientWidth || 1200;
  const title = doc.title || "Web Page";
  const bodyBg = body ? win.getComputedStyle(body).backgroundColor : "transparent";
  const docBg = html ? win.getComputedStyle(html).backgroundColor : "transparent";
  const resolvedBg =
    bodyBg && bodyBg !== "rgba(0, 0, 0, 0)" && bodyBg !== "transparent"
      ? bodyBg
      : docBg && docBg !== "rgba(0, 0, 0, 0)" && docBg !== "transparent"
        ? docBg
        : "#ffffff";

  const elements = [];
  const textNodes = [];

  function walk(el) {
    if (!el || el.nodeType !== 1) return;
    if (["SCRIPT", "STYLE", "NOSCRIPT", "IFRAME"].includes(el.tagName)) return;
    const cs = win.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return;

    const r = el.getBoundingClientRect();
    const hasVisibleBg =
      cs.backgroundColor &&
      cs.backgroundColor !== "rgba(0, 0, 0, 0)" &&
      cs.backgroundColor !== "transparent";
    const hasBgImg = cs.backgroundImage && cs.backgroundImage !== "none";
    const hasBorder =
      (parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderRightWidth) > 0) &&
      cs.borderTopStyle !== "none";
    const hasShadow = cs.boxShadow && cs.boxShadow !== "none";

    // Only create a backing rect if element has background, border, shadow or is an image
    if (
      el !== body &&
      r.width > 0 &&
      r.height > 0 &&
      (hasVisibleBg || hasBgImg || hasBorder || hasShadow || el.tagName === "IMG")
    ) {
      elements.push({
        id: el.id || undefined,
        tag: el.tagName.toLowerCase(),
        x: Math.round(r.left),
        y: Math.round(r.top + win.scrollY),
        width: Math.round(r.width),
        height: Math.round(r.height),
        fill: hasBgImg ? cs.backgroundImage : hasVisibleBg ? cs.backgroundColor : undefined,
        cornerRadius: parseFloat(cs.borderRadius) || 0,
        stroke: hasBorder ? cs.borderTopColor : undefined,
        strokeWidth: hasBorder ? Math.round(parseFloat(cs.borderTopWidth)) : 0,
      });
    }

    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        const text = child.textContent.trim();
        if (text) {
          const range = doc.createRange();
          range.selectNodeContents(child);
          const tr = range.getBoundingClientRect();
          if (tr.width > 0 && tr.height > 0) {
            textNodes.push({
              text,
              x: Math.round(tr.left),
              y: Math.round(tr.top + win.scrollY),
              width: Math.round(tr.width),
              height: Math.round(tr.height),
              color: cs.color,
              fontSize: Math.round(parseFloat(cs.fontSize)) || 16,
              fontFamily: cs.fontFamily.split(",")[0].trim().replace(/^[\"\x27]|[\"\x27]$/g, ""),
              fontWeight: cs.fontWeight,
            });
          }
        }
      } else if (child.nodeType === 1) {
        walk(child);
      }
    }
  }

  walk(body);
  return { title, width: vw, height: scrollH, backgroundColor: resolvedBg, elements, textNodes };
}

export const WYSIWYG_EXTRACTION_SCRIPT = `(${extractWYSIWYGData.toString()})(document);`;

const IMPORT_LOAD_TIMEOUT_MS = 10000;

function escapeHtmlAttribute(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Fetched HTML becomes a same-origin srcdoc document so its layout can be
 * measured even when the live iframe is cross-origin. Scripts are stripped and
 * the frame is sandboxed without script execution; the base URL keeps the
 * page's own CSS, fonts and images resolving.
 */
export function buildImportSrcdoc(html, url) {
  let source = String(html ?? "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, "");
  const base = `<base href="${escapeHtmlAttribute(url)}">`;
  if (/<head\b[^>]*>/i.test(source)) {
    source = source.replace(/<head\b[^>]*>/i, (match) => `${match}${base}`);
  } else {
    source = `${base}${source}`;
  }
  return source;
}

function loadSrcdocDocument(srcdoc, { width = 1280, height = 800, timeoutMs = IMPORT_LOAD_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("No document available for import"));
      return;
    }
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("tabindex", "-1");
    // Same-origin access for measurement, but no script execution from the
    // fetched page. CSS, fonts and images still load normally.
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${Math.max(320, Math.round(width))}px;height:${Math.max(240, Math.round(height))}px;visibility:hidden;border:0;`;
    let settled = false;
    const cleanup = () => frame.remove();
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        cleanup();
        reject(error);
      } else {
        resolve({ ...value, cleanup });
      }
    };
    const timer = setTimeout(() => finish(new Error("Import document timed out")), timeoutMs);
    frame.onload = async () => {
      try {
        const doc = frame.contentDocument;
        if (!doc?.body) throw new Error("Import document has no body");
        const fontsReady = doc.fonts?.ready ?? Promise.resolve();
        await Promise.race([
          fontsReady,
          new Promise((done) => setTimeout(done, 1500)),
        ]);
        finish(null, { doc });
      } catch (error) {
        finish(error);
      }
    };
    frame.onerror = () => finish(new Error("Import document failed to load"));
    frame.srcdoc = srcdoc;
    document.body.appendChild(frame);
  });
}

async function extractFetchedPage(url, { width, height } = {}) {
  if (!url) return null;
  let response;
  try {
    response = await fetch(url, { mode: "cors", credentials: "omit" });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  const html = await response.text();
  const loaded = await loadSrcdocDocument(buildImportSrcdoc(html, url), { width, height });
  try {
    return extractWYSIWYGData(loaded.doc);
  } finally {
    loaded.cleanup();
  }
}

/**
 * Executes a full page import using real getBoundingClientRect measurements from source document.
 */
export async function executeFullPageImport({
  isElectron,
  webviewRef,
  iframeRef,
  injectPickerScript,
  url,
  t,
}) {
  let pageData = null;

  if (isElectron && webviewRef?.current) {
    injectPickerScript?.();
    pageData = await webviewRef.current.executeJavaScript(WYSIWYG_EXTRACTION_SCRIPT);
  } else if (iframeRef?.current) {
    try {
      const doc = iframeRef.current.contentDocument;
      if (doc && doc.body) {
        pageData = extractWYSIWYGData(doc);
      }
    } catch {
      pageData = null;
    }
    // A cross-origin iframe hides its DOM, but a CORS-enabled page can still
    // be fetched and laid out in a same-origin srcdoc frame for measurement.
    if (!pageData) {
      const rect = iframeRef.current.getBoundingClientRect?.();
      try {
        pageData = await extractFetchedPage(url, {
          width: rect?.width ?? 1280,
          height: rect?.height ?? 800,
        });
      } catch {
        pageData = null;
      }
    }
  }

  if (!pageData) {
    throw new Error(t("browser.extractError"));
  }

  const { editor, doc: currentDoc, placement } = await prepareImportTargetProject(pageData.title);
  const existingNodes = currentDoc.nodes || [];

  // 1. Root Frame with exact width, height, title and background
  const frameNode = {
    ...createGroupNode({
      x: placement.x,
      y: placement.y,
      width: Math.round(pageData.width),
      height: Math.round(pageData.height),
      parentId: null,
    }),
    isFrame: true,
    name: pageData.title || t("browser.page"),
    fill: pageData.backgroundColor || "#ffffff",
    clipContent: true,
  };

  const childrenNodes = [];

  // 2. Element backgrounds, borders and shapes
  for (const el of pageData.elements || []) {
    const rect = createRectNode({
      x: placement.x + el.x,
      y: placement.y + el.y,
      width: el.width,
      height: el.height,
      fill: el.fill || "transparent",
      stroke: el.stroke || "transparent",
      strokeWidth: el.strokeWidth || 0,
    });
    rect.parentId = frameNode.id;
    if (el.id) rect.name = el.id;
    if (el.cornerRadius) rect.cornerRadius = el.cornerRadius;
    childrenNodes.push(rect);
  }

  // 3. Exact text nodes using Range positions
  for (const item of pageData.textNodes || []) {
    const textNode = createTextNode({
      x: placement.x + item.x,
      y: placement.y + item.y,
      text: item.text,
      fill: item.color || "#000000",
      fontSize: item.fontSize || 16,
    });
    textNode.parentId = frameNode.id;
    textNode.width = item.width;
    textNode.height = item.height;
    if (item.fontFamily) textNode.fontFamily = item.fontFamily;
    if (item.fontWeight) textNode.fontWeight = item.fontWeight;
    childrenNodes.push(textNode);
  }

  const allNodes = [...existingNodes, frameNode, ...childrenNodes];
  const nextDoc = {
    ...currentDoc,
    nodes: allNodes,
  };

  if (typeof editor.setDoc === "function") {
    editor.setDoc(nextDoc, { name: `Import: ${pageData.title}` });
  } else if (typeof editor.setDocument === "function") {
    editor.setDocument(nextDoc, { name: `Import: ${pageData.title}` });
  }

  if (typeof editor.selectExactly === "function") {
    editor.selectExactly([frameNode.id]);
  }

  return {
    success: true,
    count: childrenNodes.length + 1,
    rootId: frameNode.id,
    title: pageData.title,
  };
}
