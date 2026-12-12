/** Reject unsupported model output before the native, DOM-free SVG importer expands it. */
import { TOOL_ERROR, toolError } from "./canvas-asset-shared.js";

const TAGS = new Set("svg g path rect circle ellipse line polyline polygon text tspan defs lineargradient radialgradient stop clippath mask use symbol pattern filter fedropshadow fegaussianblur feoffset femerge femergenode feblend fecolormatrix fecomposite feflood title desc metadata".split(" "));
const LIMIT = 8192;
export function invalidModelSvg(message) {
  throw toolError(TOOL_ERROR.VECTOR_EMPTY, message);
}

export function validateModelSvgTree(root, warnings) {
  const ids = new Map();
  const references = new Map();
  let size = 0;
  function inspect(element, depth) {
    if (++size > LIMIT || depth > 64) invalidModelSvg("SVG exceeds the editable layer limit.");
    if (!TAGS.has(element.tag)) invalidModelSvg(`Unsupported SVG element <${element.tag}>.`);
    const refs = [];
    for (const [name, value] of Object.entries(element.attrs)) {
      if (/^on/i.test(name) || name.toLowerCase() === "xml:base") invalidModelSvg("Active SVG attributes are not supported.");
      if (/(^|:)href$/i.test(name)) {
        if (!/^#[^\s#]+$/.test(value)) invalidModelSvg("External SVG references are not supported.");
        refs.push(value.slice(1));
      }
      for (const match of value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
        if (!/^#[^\s#]+$/.test(match[2])) invalidModelSvg("External SVG resources are not supported.");
        refs.push(match[2].slice(1));
      }
      if (name === "style" && /@import|expression\s*\(/i.test(value)) invalidModelSvg("Active SVG styles are not supported.");

    }
    if (element.attrs.id && !ids.has(element.attrs.id)) ids.set(element.attrs.id, element);
    references.set(element, refs);
    for (const child of element.children) inspect(child, depth + 1);
  }
  // SVG inherits a one-unit stroke width even while the current stroke is none.
  root.attrs["stroke-width"] ??= "1";
  inspect(root, 0);
  // <use>, masks and clip paths may turn a small input into a large expansion.
  size = 0;
  const visiting = new Set();
  function checkExpansion(element, depth) {
    if (++size > LIMIT || depth > 64 || visiting.has(element)) invalidModelSvg("SVG references are circular or exceed the editable layer limit.");
    visiting.add(element);
    for (const id of references.get(element)) {
      const target = ids.get(id);
      if (!target) {
        if (element.tag === "use") {
          element.tag = "metadata";
          element.children = [];
        }
        warnings.add(`SVG referenced undefined resource #${id}; omitted that reference so other shapes remain editable.`);
        continue;
      }
      checkExpansion(target, depth + 1);
    }
    for (const child of element.children) checkExpansion(child, depth + 1);
    visiting.delete(element);
  }
  checkExpansion(root, 0);

  let clipIndex = 0;
  for (const element of references.keys()) {
    const a = element.attrs;
    if (element.tag === "svg" && element !== root) {
      const view = String(a.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
      if (view.length !== 4 || !view.every(Number.isFinite) || view[2] <= 0 || view[3] <= 0) invalidModelSvg("Invalid nested SVG viewport.");
      const w = parseFloat(a.width ?? view[2]), h = parseFloat(a.height ?? view[3]);
      if (!(w > 0 && h > 0)) invalidModelSvg("Invalid nested SVG dimensions.");
      let sx = w / view[2], sy = h / view[3];
      const align = a.preserveAspectRatio || "xMidYMid meet";
      if (align !== "none") sx = sy = /slice/.test(align) ? Math.max(sx, sy) : Math.min(sx, sy);
      const x = (parseFloat(a.x) || 0) + (w - sx * view[2]) * (/xMax/.test(align) ? 1 : /xMid/.test(align) ? 0.5 : 0);
      const y = (parseFloat(a.y) || 0) + (h - sy * view[3]) * (/YMax/.test(align) ? 1 : /YMid/.test(align) ? 0.5 : 0);
      a.transform = `${a.transform ?? ""} matrix(${sx} 0 0 ${sy} ${x - sx * view[0]} ${y - sy * view[1]})`;
      element.tag = "g";
      if (a.overflow !== "visible") {
        let id;
        do { id = `voo-model-viewport-${++clipIndex}`; } while (ids.has(id));
        const clip = { tag: "clippath", attrs: { id }, children: [{ tag: "rect", attrs: {
          x: String(view[0] + ((parseFloat(a.x) || 0) - x) / sx), y: String(view[1] + ((parseFloat(a.y) || 0) - y) / sy),
          width: String(w / sx), height: String(h / sy),
        }, children: [] }] };
        element.children = [{ tag: "defs", attrs: {}, children: [clip] },
          { tag: "g", attrs: { "clip-path": `url(#${id})` }, children: element.children }];
      }
    }
    if (a.filter || /(?:^|;)\s*filter\s*:/i.test(a.style || "")) warnings.add("SVG filter effects were omitted; their shapes remain editable.");
    for (const attr of ["fill", "stroke", "style", "clip-path", "mask", "filter"]) {
      if (!a[attr]) continue;
      a[attr] = a[attr].replace(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)(?:\s+(#[a-f0-9]+|[a-z]+))?/gi, (paint, id, fallback) => {
        const target = ids.get(id);
        if (!target) {
          return attr === "fill" || attr === "stroke" || attr === "style" ? (fallback || "none") : "";
        }
        if (target.tag !== "pattern") return paint;
        warnings.add("SVG pattern paints were omitted; other paints and geometry remain editable.");
        return fallback || "none";
      });
      if (!a[attr].trim() && (attr === "clip-path" || attr === "mask" || attr === "filter")) delete a[attr];
    }
    if (a.display === "none" || a.visibility === "hidden" || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(a.style || "")) {
      element.tag = "metadata";
      element.children = [];
    }
  }
}
