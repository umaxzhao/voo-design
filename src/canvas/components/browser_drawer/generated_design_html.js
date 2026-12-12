import { importHtmlSnippetToCanvas } from "./browser_import_helpers.js";

const SAFE_TAGS = new Set(
  "style main header nav section article aside footer div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd figure figcaption strong b em i small mark blockquote br hr button a table thead tbody tr th td svg g path rect circle ellipse line polyline polygon defs lineargradient radialgradient stop clippath mask text tspan use img".split(" "),
);
const SAFE_ATTRIBUTE = /^(?:class|id|style|role|aria-[a-z-]+|alt|viewbox|preserveaspectratio|width|height|d|points|x|x1|x2|y|y1|y2|rx|ry|cx|cy|r|fill|fill-rule|fill-opacity|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-opacity|opacity|transform|offset|stop-color|stop-opacity|gradientunits|gradienttransform|clip-path|mask|font-size|font-weight|font-family|text-anchor|dominant-baseline)$/i;
const RESOURCE_VALUE = /\\|\/\*|url\s*\(|(?:-webkit-)?image-set\s*\(|https?:|(?:^|[\s"'])\/\//i;

/** Keep the generated document inert and self-contained before measuring it. */
export function sanitizeGeneratedDesignHtml(html) {
  if (typeof html !== "string" || !html.trim() || html.length > 180_000) return "";
  const template = document.createElement("template");
  template.innerHTML = html;
  const elements = [...template.content.querySelectorAll("*")];
  if (elements.length > 2000) return "";
  for (const element of elements) {
    const tag = element.localName.toLowerCase();
    if (!SAFE_TAGS.has(tag)) {
      element.remove();
      continue;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name;
      const value = attribute.value;
      const safeDataSrc = name === "src" && /^data:image\//i.test(value);
      const safeFragmentHref = name === "href" && value.startsWith("#");
      if (safeDataSrc || safeFragmentHref) continue;
      if (!SAFE_ATTRIBUTE.test(name) || RESOURCE_VALUE.test(value)) {
        element.removeAttribute(name);
      }
    }
    if (tag === "style" && (RESOURCE_VALUE.test(element.textContent) || /@(?:import|font-face)\b/i.test(element.textContent))) {
      element.remove();
    }
  }
  return template.innerHTML.trim();
}

export async function importGeneratedDesign({ result, engine, node, title, canCommit }) {
  if (!result.html) {
    throw Object.assign(new Error(result.error || "noHtml"), { code: result.code || "noHtml" });
  }
  const imported = await importHtmlSnippetToCanvas({
    html: sanitizeGeneratedDesignHtml(result.html),
    width: Number(node?.width) || 1080,
    height: Number(node?.height) || 900,
    title,
    isFullPage: true,
    targetEditor: engine,
    canCommit,
  });
  if (!imported.success) {
    throw Object.assign(new Error(imported.error), { code: imported.error === "editorChanged" ? imported.error : "noHtml" });
  }
}
