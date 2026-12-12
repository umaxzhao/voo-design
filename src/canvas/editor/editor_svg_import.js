/**
 * Pure logic SVG importer converting SVG XML markup into editor scene nodes.
 *
 * Supports <path>, <rect>, <circle>, <ellipse>, <line>, <polyline>, <polygon>,
 * <text>, and <g> elements with styling (fill, stroke, opacity, transforms).
 * Operates without requiring browser DOM (runs in Node unit tests and browser).
 */

import {
  createBooleanNode,
  createEllipseNode,
  createGroupNode,
  createPenNode,
  createRectNode,
  createTextNode,
  DEFAULT_FONT_FAMILY,
  NODE_KIND,
} from "./scene_model.js";
import { createImageNode } from "./scene_doc_factory.js";
import { dataUrlImageSize } from "./image_header_size.js";
import { getLocale } from "../../shared/i18n.js";
import { orderRingsForChain } from "./svg-boolean.js";
import { parseSvgPath } from "./editor_svg_parse.js";
import {
  measureSvgTextWidth,
  calculateSvgTextAnchorOffset,
  verticalTextTopOffset,
} from "./editor_svg_text.js";
import { VERTICAL_TEXT_RASTER_OFFSET, estimatedBaselineOffset } from "./text_baseline.js";
import { parseLineHeight, parseTextDecoration } from "./text_fidelity.js";

/** Checks if a string contains valid SVG markup. */
export function isSvgString(str) {
  if (typeof str !== "string") return false;
  const trimmed = str.trim();
  return (
    (trimmed.startsWith("<svg") && trimmed.includes("</svg>")) ||
    (trimmed.startsWith("<?xml") &&
      trimmed.includes("<svg") &&
      trimmed.includes("</svg>"))
  );
}

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const XML_ENTITY_RE = /&(amp|lt|gt|quot|apos|#x[\da-f]+|#\d+);/gi;
function decodeEntity(match, entity) {
  if (entity[0] !== "#") return XML_ENTITIES[entity] ?? match;
  const hex = entity[1].toLowerCase() === "x";
  const point = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
}
function decodeXml(value) {
  if (!value.includes("&")) return value;
  return value.replace(XML_ENTITY_RE, decodeEntity);
}

const isSpaceCode = (code) =>
  code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11;
const isNameCode = (code) =>
  (code >= 97 && code <= 122) ||
  (code >= 65 && code <= 90) ||
  (code >= 48 && code <= 57) ||
  code === 95 ||
  code === 58 ||
  code === 45;

/** The original regex parser, kept as the exact fallback for odd markup. */
function parseAttributesRegex(attrStr) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^>\s]+)))?/g;
  let match;
  while ((match = re.exec(attrStr)) !== null) {
    attrs[match[1]] = decodeXml(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

/**
 * Parses XML/HTML attributes from an attribute string. Well-formed markup is
 * scanned with indexOf so no match arrays are allocated; anything unusual
 * falls back to the regex parser for identical behaviour.
 */
function parseAttributes(attrStr) {
  if (!attrStr) return {};
  const attrs = {};
  const length = attrStr.length;
  let cursor = 0;
  while (cursor < length) {
    const equals = attrStr.indexOf("=", cursor);
    if (equals < 0) break;
    let keyEnd = equals;
    while (keyEnd > cursor && isSpaceCode(attrStr.charCodeAt(keyEnd - 1))) keyEnd -= 1;
    let keyStart = keyEnd;
    while (keyStart > cursor && isNameCode(attrStr.charCodeAt(keyStart - 1))) keyStart -= 1;
    if (keyStart === keyEnd) break;
    // Only whitespace may separate the previous value from this key.
    for (let index = cursor; index < keyStart; index += 1) {
      if (!isSpaceCode(attrStr.charCodeAt(index))) return parseAttributesRegex(attrStr);
    }
    const key = attrStr.slice(keyStart, keyEnd);
    const valueStart = equals + 1;
    if (valueStart >= length) break;
    const first = attrStr.charCodeAt(valueStart);
    if (isSpaceCode(first) || first === 62) break;
    if (first === 34 || first === 39) {
      const end = attrStr.indexOf(first === 34 ? '"' : "'", valueStart + 1);
      if (end < 0) break;
      attrs[key] = decodeXml(attrStr.slice(valueStart + 1, end));
      cursor = end + 1;
    } else {
      let end = valueStart;
      while (end < length) {
        const code = attrStr.charCodeAt(end);
        if (isSpaceCode(code) || code === 62) break;
        end += 1;
      }
      attrs[key] = decodeXml(attrStr.slice(valueStart, end));
      cursor = end;
    }
  }
  for (let index = cursor; index < length; index += 1) {
    if (!isSpaceCode(attrStr.charCodeAt(index))) return parseAttributesRegex(attrStr);
  }
  return attrs;
}

/** Parses inline CSS style string into an object. */
function parseInlineStyle(styleStr) {
  const styles = {};
  if (!styleStr || typeof styleStr !== "string") return styles;
  const parts = styleStr.split(";");
  for (const part of parts) {
    const colonIdx = part.indexOf(":");
    if (colonIdx === -1) continue;
    const prop = part.slice(0, colonIdx).trim().toLowerCase();
    const val = part.slice(colonIdx + 1).trim();
    if (prop && val) styles[prop] = val;
  }
  return styles;
}

/** Resolves an effective attribute considering inline style then presentation attribute. */
function getStyleOrAttr(attrs, style, key, attrKey = key) {
  return style[key] ?? attrs[attrKey] ?? undefined;
}

/** Parses a numeric value, ignoring 'px' or other units. */
/**
 * Distance from the given y to the top of the text box, by dominant-baseline.
 * The editor box top sits one font size above the alphabetic baseline.
 */
function baselineTopOffset(value, fontSize) {
  const mode = String(value ?? "").trim();
  if (mode === "middle" || mode === "central") return fontSize * 0.5;
  if (mode === "hanging" || mode === "text-before-edge") return 0;
  // The box is 1.25 em tall, so its bottom edge is below the baseline.
  if (mode === "text-after-edge" || mode === "ideographic") return fontSize * 1.25;
  // The math axis sits a quarter em above the baseline.
  if (mode === "mathematical") return fontSize * 0.75;
  // No explicit dominant-baseline: use the same ascent/descent estimate the
  // SVG exporter writes, so a save/reopen round-trip keeps the text top.
  return estimatedBaselineOffset(fontSize);
}

/** SVG writing modes that set text vertically (vertical-rl, tb, tb-rl). */
function isVerticalWriting(value) {
  return /^(vertical|tb)/i.test(String(value ?? "").trim());
}

function parseNum(val, defaultVal = 0) {
  if (val == null) return defaultVal;
  const num = parseFloat(val);
  return Number.isFinite(num) ? num : defaultVal;
}

/** Normalizes SVG font-weight into numeric weight consistent with TEXT_FONT_WEIGHTS. */
function normalizeSvgFontWeight(rawWeight) {
  if (rawWeight == null) return undefined;
  const str = String(rawWeight).trim().toLowerCase();
  if (!str) return undefined;
  if (str === "bold") return 700;
  if (str === "normal") return 400;
  if (str === "bolder") return 800;
  if (str === "lighter") return 300;
  const num = parseInt(str, 10);
  return Number.isFinite(num) ? num : 400;
}

/** Parses transform attribute e.g. matrix(...), translate(...), scale(...), rotate(...). */
/** Polyline samples of a cubic path, one per short step. */
function pathSamples(anchors) {
  const samples = [{ x: anchors[0].x, y: anchors[0].y }];
  for (let index = 0; index + 1 < anchors.length; index += 1) {
    const a = anchors[index];
    const b = anchors[index + 1];
    const c1 = a.out ? { x: a.x + a.out[0], y: a.y + a.out[1] } : { x: a.x, y: a.y };
    const c2 = b.in ? { x: b.x + b.in[0], y: b.y + b.in[1] } : { x: b.x, y: b.y };
    for (let step = 1; step <= 24; step += 1) {
      const t = step / 24;
      const u = 1 - t;
      samples.push({
        x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
        y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
      });
    }
  }
  return samples;
}

function pathTotalLength(samples) {
  let total = 0;
  for (let index = 1; index < samples.length; index += 1) {
    total += Math.hypot(samples[index].x - samples[index - 1].x, samples[index].y - samples[index - 1].y);
  }
  return total;
}

/** Point and tangent angle at an arc distance along the sampled path. */
function sampleAtDistance(samples, distance) {
  let travelled = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const segment = Math.hypot(samples[index].x - samples[index - 1].x, samples[index].y - samples[index - 1].y);
    if (travelled + segment >= distance) {
      const t = segment > 0 ? (distance - travelled) / segment : 0;
      return {
        x: samples[index - 1].x + (samples[index].x - samples[index - 1].x) * t,
        y: samples[index - 1].y + (samples[index].y - samples[index - 1].y) * t,
        angle: (Math.atan2(samples[index].y - samples[index - 1].y, samples[index].x - samples[index - 1].x) * 180) / Math.PI,
      };
    }
    travelled += segment;
  }
  const last = samples[samples.length - 1];
  return { x: last.x, y: last.y, angle: 0 };
}

/**
 * Simple class rules from an embedded <style> element: `.name { ... }` only.
 * Selectors with combinators, ids or tags are ignored rather than guessed.
 */
function parseSvgStyleRules(root) {
  const rules = new Map();
  const visit = (node) => {
    if (node.tag === "style") {
      const css = [
        node.text ?? "",
        ...(node.children ?? []).map((child) => child.text ?? ""),
      ].join("");
      for (const match of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        const declarations = match[2].trim();
        if (!declarations) continue;
        for (const selector of match[1].split(",")) {
          const name = selector.trim();
          if (!/^\.[A-Za-z_][\w-]*$/.test(name)) continue;
          const key = name.slice(1);
          rules.set(key, [rules.get(key), declarations].filter(Boolean).join(";"));
        }
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(root);
  return rules;
}

function parseTransform(transformStr) {
  if (!transformStr || typeof transformStr !== "string") return null;
  const transforms = [];
  const re = /([a-zA-Z]+)\s*\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(transformStr)) !== null) {
    const name = m[1].toLowerCase();
    const args = m[2]
      .split(/[\s,]+/)
      .map(parseFloat)
      .filter(Number.isFinite);
    transforms.push({ name, args });
  }
  return transforms;
}

/** Multiplies two 2D affine transform matrices [a, b, c, d, tx, ty]. */
function multiplyMatrix(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/** Transforms a point (x, y) by matrix [a, b, c, d, tx, ty]. */
function applyTransformToPoint(x, y, matrix) {
  if (!matrix) return { x, y };
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}

/**
 * The element's own box in user space, for clipPathUnits=objectBoundingBox.
 * Containers (g, text, use) have no box here and keep user space units.
 */
function elementUserBounds(tag, attrs) {
  const num = (name) => parseNum(attrs[name], 0);
  if (tag === "rect") return { x: num("x"), y: num("y"), width: num("width"), height: num("height") };
  if (tag === "circle") { const r = num("r"); return { x: num("cx") - r, y: num("cy") - r, width: 2 * r, height: 2 * r }; }
  if (tag === "ellipse") { const rx = num("rx"); const ry = num("ry"); return { x: num("cx") - rx, y: num("cy") - ry, width: 2 * rx, height: 2 * ry }; }
  if (tag === "line") return { x: Math.min(num("x1"), num("x2")), y: Math.min(num("y1"), num("y2")), width: Math.abs(num("x2") - num("x1")), height: Math.abs(num("y2") - num("y1")) };
  return null;
}

/**
 * The viewport of a nested `<svg>` or a used `<symbol>`: its rectangle in the
 * parent space plus the matrix that maps viewBox content onto it.
 * A missing viewport dimension follows the viewBox aspect, as in SVG.
 */
function nestedSvgViewport(attrs) {
  const x = parseNum(attrs.x, 0);
  const y = parseNum(attrs.y, 0);
  const box = String(attrs.viewBox ?? attrs.viewbox ?? "")
    .split(/[\s,]+/)
    .map(Number)
    .filter(Number.isFinite);
  const hasBox = box.length === 4 && box[2] > 0 && box[3] > 0;
  const width = attrs.width == null ? null : parseNum(attrs.width, 0);
  const height = attrs.height == null ? null : parseNum(attrs.height, 0);
  const [vbx, vby, vbw, vbh] = hasBox ? box : [0, 0, 1, 1];
  const w = width ?? (height != null ? (height * vbw) / vbh : hasBox ? vbw : 0);
  const h = height ?? (width != null ? (width * vbh) / vbw : hasBox ? vbh : 0);
  if (!(w > 0) || !(h > 0)) {
    return { x, y, width: 0, height: 0, matrix: x || y ? [1, 0, 0, 1, x, y] : null };
  }
  if (!hasBox) return { x, y, width: w, height: h, matrix: [1, 0, 0, 1, x, y] };
  let sx = w / vbw;
  let sy = h / vbh;
  let ox = 0;
  let oy = 0;
  const preserve = String(attrs.preserveAspectRatio ?? "xMidYMid meet").trim();
  if (!/^none\b/.test(preserve)) {
    const scale = /\bslice\b/.test(preserve) ? Math.max(sx, sy) : Math.min(sx, sy);
    sx = scale;
    sy = scale;
    const alignX = /\bxMax/.test(preserve) ? 1 : /\bxMid/.test(preserve) ? 0.5 : 0;
    const alignY = /YMax/.test(preserve) ? 1 : /YMid/.test(preserve) ? 0.5 : 0;
    ox = (w - vbw * scale) * alignX;
    oy = (h - vbh * scale) * alignY;
  }
  return {
    x,
    y,
    width: w,
    height: h,
    // The viewport in the coordinate system its content is drawn in: the
    // viewBox (or the plain box when there is none). Percentages inside the
    // nested svg resolve against this, not the root viewBox.
    content: hasBox
      ? { x: vbx, y: vby, width: vbw, height: vbh }
      : { x: 0, y: 0, width: w, height: h },
    matrix: [sx, 0, 0, sy, x + ox - vbx * sx, y + oy - vby * sy],
  };
}

/** A matrix with a turned or slanted axis is not the axis-aligned fast path. */
function hasRotationOrSkew(matrix) {
  return Boolean(
    matrix &&
      (Math.abs(matrix[1]) > 1e-9 || Math.abs(matrix[2]) > 1e-9),
  );
}

/**
 * Decomposes an affine matrix into the box transform the scene model stores:
 * rotation · shear · scale, with a vertical flip for a mirrored determinant.
 * Returns null when the box would be degenerate. Keeping a transformed `<rect>`
 * as a rect (instead of baking its corners into a path) preserves its kind,
 * corner radius and editable rectangle properties.
 */
function decomposeRectTransform(matrix, x, y, width, height) {
  const [a, b, c, d] = matrix;
  const scaleX = Math.hypot(a, b);
  const det = a * d - b * c;
  const scaleY = scaleX > 1e-9 ? det / scaleX : 0;
  if (!(scaleX > 1e-9) || !(Math.abs(scaleY) > 1e-9)) return null;
  const cos = a / scaleX;
  const sin = b / scaleX;
  const upperRight = cos * c + sin * d;
  const center = applyTransformToPoint(x + width / 2, y + height / 2, matrix);
  const nodeWidth = width * scaleX;
  const nodeHeight = height * Math.abs(scaleY);
  return {
    x: center.x - nodeWidth / 2,
    y: center.y - nodeHeight / 2,
    width: nodeWidth,
    height: nodeHeight,
    rotation: (Math.atan2(b, a) * 180) / Math.PI,
    shear: (Math.atan2(upperRight, scaleY) * 180) / Math.PI,
    flipV: scaleY < 0,
    radiusScale: Math.min(scaleX, Math.abs(scaleY)),
  };
}

/** Converts transform list into a single affine matrix [a, b, c, d, tx, ty]. */
function resolveTransformMatrix(transforms) {
  if (!transforms || transforms.length === 0) return null;
  let current = [1, 0, 0, 1, 0, 0];
  for (const { name, args } of transforms) {
    let next = null;
    switch (name) {
      case "matrix":
        if (args.length >= 6) {
          next = [args[0], args[1], args[2], args[3], args[4], args[5]];
        }
        break;
      case "translate":
        next = [1, 0, 0, 1, args[0] || 0, args[1] || 0];
        break;
      case "scale":
        next = [args[0] ?? 1, 0, 0, args[1] ?? args[0] ?? 1, 0, 0];
        break;
      case "skewx": {
        const rad = ((args[0] || 0) * Math.PI) / 180;
        next = [1, 0, Math.tan(rad), 1, 0, 0];
        break;
      }
      case "skewy": {
        const rad = ((args[0] || 0) * Math.PI) / 180;
        next = [1, Math.tan(rad), 0, 1, 0, 0];
        break;
      }
      case "rotate": {
        const rad = ((args[0] || 0) * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const cx = args[1] || 0;
        const cy = args[2] || 0;
        if (cx !== 0 || cy !== 0) {
          const t1 = [1, 0, 0, 1, cx, cy];
          const rot = [cos, sin, -sin, cos, 0, 0];
          const t2 = [1, 0, 0, 1, -cx, -cy];
          next = multiplyMatrix(t1, multiplyMatrix(rot, t2));
        } else {
          next = [cos, sin, -sin, cos, 0, 0];
        }
        break;
      }
      default:
        break;
    }
    if (next) current = multiplyMatrix(current, next);
  }
  return current;
}

/** Lightweight SVG tag tree parser. */
function parseSvgTree(svgString) {
  const root = { tag: "root", attrs: {}, children: [], text: "" };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<(\/)?([a-zA-Z0-9:_-]+)([^>]*?)(\/)?>|([^<]+)/g;
  let match;

  while ((match = re.exec(svgString)) !== null) {
    if (match[0].startsWith("<!--")) continue;
    if (match[5]) {
      const text = decodeXml(match[5].trim());
      if (text && stack.length > 0) {
        const top = stack[stack.length - 1];
        top.text = top.text ? `${top.text} ${text}` : text;
      }
      continue;
    }

    const isClosing = Boolean(match[1]);
    const rawTag = match[2] || "";
    const tagName = rawTag.split(":").pop().toLowerCase();
    const attrStr = match[3] || "";
    const isSelfClosing = Boolean(match[4]);

    if (isClosing) {
      if (
        [
          "path",
          "rect",
          "circle",
          "ellipse",
          "line",
          "polyline",
          "polygon",
        ].includes(tagName)
      ) {
        continue;
      }
      if (stack.length > 1) {
        const lastIdx = stack.map((n) => n.tag).lastIndexOf(tagName);
        if (lastIdx > 0) {
          stack.splice(lastIdx);
        } else {
          stack.pop();
        }
      }
    } else {
      const attrs = parseAttributes(attrStr);
      const node = { tag: tagName, attrs, children: [], text: "" };
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(node);
      }
      if (
        !isSelfClosing &&
        ![
          "path",
          "rect",
          "circle",
          "ellipse",
          "line",
          "polyline",
          "polygon",
        ].includes(tagName)
      ) {
        stack.push(node);
      }
    }
  }

  const svgNode = root.children.find((c) => c.tag === "svg") || root;
  return svgNode;
}

const NAMED_COLORS = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  cyan: "#00ffff",
  magenta: "#ff00ff",
  gray: "#808080",
  grey: "#808080",
  orange: "#ffa500",
  purple: "#800080",
  transparent: "transparent",
};

function normalizeColor(raw) {
  if (!raw) return "#000000";
  const str = String(raw).trim();
  if (NAMED_COLORS[str.toLowerCase()]) {
    return NAMED_COLORS[str.toLowerCase()];
  }
  return str;
}

function parseCoordPercent(val, defaultVal = 0) {
  if (val == null) return defaultVal;
  const str = String(val).trim();
  if (str.endsWith("%")) {
    const num = parseFloat(str);
    return Number.isFinite(num) ? num / 100 : defaultVal;
  }
  const num = parseFloat(str);
  return Number.isFinite(num) ? num : defaultVal;
}

function resolveGradient(def, defsMap) {
  if (!def) return null;
  const tag = def.tag;
  if (tag !== "lineargradient" && tag !== "radialgradient") return null;

  let stops = [];
  let current = def;
  const visited = new Set();
  while (current && !visited.has(current)) {
    visited.add(current);
    const stopElements = current.children.filter((c) => c.tag === "stop");
    if (stopElements.length > 0 && stops.length === 0) {
      stops = stopElements;
    }
    const href = current.attrs.href || current.attrs["xlink:href"];
    if (href && href.startsWith("#")) {
      current = defsMap?.get(href.slice(1));
    } else {
      break;
    }
  }

  if (stops.length === 0) return null;

  const parsedStops = stops.map((stop, index) => {
    const style = parseInlineStyle(stop.attrs.style);
    const rawColor = getStyleOrAttr(stop.attrs, style, "stop-color", "stop-color") || "#000000";
    const rawOpacity = getStyleOrAttr(stop.attrs, style, "stop-opacity", "stop-opacity");
    let color = normalizeColor(rawColor);
    const opacity = rawOpacity !== undefined ? Math.max(0, Math.min(1, parseNum(rawOpacity, 1))) : 1;
    if (opacity < 1 && color.startsWith("#") && (color.length === 7 || color.length === 4)) {
      if (color.length === 4) {
        color = `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
      }
      const alphaHex = Math.round(opacity * 255).toString(16).padStart(2, "0");
      color = `${color}${alphaHex}`.toUpperCase();
    }
    let offset = stop.attrs.offset;
    let pos = 0;
    if (offset !== undefined) {
      const offsetStr = String(offset).trim();
      if (offsetStr.endsWith("%")) {
        pos = parseNum(offsetStr, 0);
      } else {
        const num = parseNum(offsetStr, 0);
        pos = num <= 1 && num >= 0 ? num * 100 : num;
      }
    } else {
      pos = stops.length > 1 ? (index / (stops.length - 1)) * 100 : 0;
    }
    return { color, position: Math.max(0, Math.min(100, pos)) };
  });

  const stopStrings = parsedStops
    .sort((a, b) => a.position - b.position)
    .map((s) => `${s.color} ${Math.round(s.position)}%`);

  if (tag === "radialgradient") {
    const matrix = resolveTransformMatrix(parseTransform(def.attrs.gradientTransform));
    const center = applyTransformToPoint(
      parseCoordPercent(def.attrs.cx ?? def.attrs.fx, 0.5),
      parseCoordPercent(def.attrs.cy ?? def.attrs.fy, 0.5), matrix,
    );
    const percent = value => Math.round(value * 10000) / 100;
    const cx = percent(center.x), cy = percent(center.y);
    const radius = parseCoordPercent(def.attrs.r, 0.5);
    const rx = percent(radius * (matrix ? Math.hypot(matrix[0], matrix[2]) : 1));
    const ry = percent(radius * (matrix ? Math.hypot(matrix[1], matrix[3]) : 1));
    if (rx !== 50 || ry !== 50) {
      return `radial-gradient(ellipse ${rx}% ${ry}% at ${cx}% ${cy}%, ${stopStrings.join(", ")})`;
    }
    if (cx !== 50 || cy !== 50) {
      return `radial-gradient(circle at ${cx}% ${cy}%, ${stopStrings.join(", ")})`;
    }
    return `radial-gradient(circle, ${stopStrings.join(", ")})`;
  }

  const x1 = parseCoordPercent(def.attrs.x1, 0);
  const y1 = parseCoordPercent(def.attrs.y1, 0);
  const x2 = parseCoordPercent(def.attrs.x2, 1);
  const y2 = parseCoordPercent(def.attrs.y2, 0);
  const dx = x2 - x1;
  const dy = y2 - y1;
  let angle = 90;
  if (dx !== 0 || dy !== 0) {
    angle = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360);
  }
  const gradient = `linear-gradient(${angle}deg, ${stopStrings.join(", ")})`;
  // Exported lines compensate for the box aspect with a positive scale.
  // User-space coordinates need the painted object's bounds before conversion.
  if (def.attrs.gradientTransform && def.attrs.gradientUnits !== "userSpaceOnUse") {
    const matrix = resolveTransformMatrix(parseTransform(def.attrs.gradientTransform));
    if (matrix && matrix[0] > 0 && matrix[3] > 0 && matrix[1] === 0 && matrix[2] === 0) {
      const start = applyTransformToPoint(x1, y1, matrix);
      const end = applyTransformToPoint(x2, y2, matrix);
      const coords = [start.x, start.y, end.x, end.y];
      if (coords.every(Number.isFinite)) {
        const line = coords.map(value => `${Math.round(value * 10000) / 100}%`).join(" ");
        return `${gradient} /* voo-gradient-line: ${line} */`;
      }
    }
  }
  return gradient;
}

function resolvePaintServer(value, defsMap) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed.toLowerCase().startsWith("url(")) return value;
  const match = /^url\(["']?#([^"')]+)["']?\)/i.exec(trimmed);
  if (!match) return value;
  const def = defsMap?.get(match[1]);
  if (!def) return value;
  const gradient = resolveGradient(def, defsMap);
  return gradient || value;
}

function collectElementText(element) {
  let result = element.text || "";
  for (const child of element.children) {
    if (child.tag === "tspan" || child.tag === "text") {
      const childText = collectElementText(child);
      if (childText) {
        result = result ? `${result} ${childText}` : childText;
      }
    }
  }
  return result.trim();
}

function buildDefsMap(root) {
  const map = new Map();
  function visit(node) {
    if (node.attrs && node.attrs.id) {
      const id = String(node.attrs.id).trim();
      // Follow W3C getElementById first-match semantics so a later body <g id="foo">
      // never overwrites an earlier <defs> resource or triggers self-referential <use> cycles.
      if (id && !map.has(id)) map.set(id, node);
    }
    for (const child of node.children) {
      visit(child);
    }
  }
  visit(root);
  return map;
}

/** Parses stroke and fill visual styling attributes. */
function parsePaintProps(attrs, inherited = {}, defsMap = null) {
  const style = parseInlineStyle(attrs.style);
  const rawFill = getStyleOrAttr(attrs, style, "fill");
  const rawStroke = getStyleOrAttr(attrs, style, "stroke");
  const rawStrokeWidth = getStyleOrAttr(
    attrs,
    style,
    "stroke-width",
    "stroke-width",
  );
  const rawOpacity = getStyleOrAttr(attrs, style, "opacity");
  const rawLineCap = getStyleOrAttr(
    attrs,
    style,
    "stroke-linecap",
    "stroke-linecap",
  );
  const rawLineJoin = getStyleOrAttr(
    attrs,
    style,
    "stroke-linejoin",
    "stroke-linejoin",
  );
  const rawDash = getStyleOrAttr(
    attrs,
    style,
    "stroke-dasharray",
    "stroke-dasharray",
  );

  let fill = rawFill !== undefined ? rawFill : inherited.fill;
  fill = resolvePaintServer(fill, defsMap);
  if (fill === "none") fill = "transparent";
  if (!fill && fill !== "transparent" && inherited.fill === undefined) {
    fill = "#000000";
  }

  let stroke = rawStroke !== undefined ? rawStroke : inherited.stroke;
  stroke = resolvePaintServer(stroke, defsMap);
  if (stroke === "none") stroke = "transparent";

  const strokeWidth =
    rawStrokeWidth !== undefined
      ? parseNum(rawStrokeWidth, 1)
      : (inherited.strokeWidth ?? (stroke && stroke !== "transparent" ? 1 : 0));

  // Opacity composites: a container's value multiplies into its children.
  const opacity =
    rawOpacity !== undefined
      ? Math.max(0, Math.min(1, parseNum(rawOpacity, 1))) * (inherited.opacity ?? 1)
      : (inherited.opacity ?? 1);

  const strokeCap = rawLineCap || inherited.strokeCap || "round";
  const strokeJoin = rawLineJoin || inherited.strokeJoin || "round";
  const strokeDash =
    rawDash && rawDash !== "none" ? "dashed" : inherited.strokeDash || "solid";

  return {
    fill: fill || "transparent",
    stroke: stroke || "transparent",
    strokeWidth,
    opacity,
    strokeCap,
    strokeJoin,
    strokeDash,
  };
}

/** The editor's UI language for <switch systemLanguage>; navigator is a fallback. */
export function parseSvgWithUiLanguage(svgString, options = {}) {
  return parseSvgStringToNodes(svgString, {
    language: getLocale() || null,
    ...options,
  });
}

/** Normalises parsed SVG shapes into editor scene nodes. */
export function parseSvgStringToNodes(svgString, { validateTree, preserveNamedGroups = false, preserveGaussianBlur = false, language = null } = {}) {
  const activeLanguage = String(
    language ?? globalThis.navigator?.language ?? "en",
  ).toLowerCase();
  if (!svgString || typeof svgString !== "string") {
    return { nodes: [], bounds: null, width: 0, height: 0 };
  }

  const svgTree = parseSvgTree(svgString);
  validateTree?.(svgTree);
  const defsMap = buildDefsMap(svgTree);
  const classStyles = parseSvgStyleRules(svgTree);
  const nodes = [];
  /** Non-fatal import problems, keyed so one cause is reported once. */
  const warnings = new Set();

  const svgAttrs = svgTree.attrs || {};
  let vbX = 0;
  let vbY = 0;
  let vbWidth = parseNum(svgAttrs.width, 0);
  let vbHeight = parseNum(svgAttrs.height, 0);

  if (svgAttrs.viewBox) {
    const parts = svgAttrs.viewBox
      .split(/[\s,]+/)
      .map(parseFloat)
      .filter(Number.isFinite);
    if (parts.length >= 4) {
      vbX = parts[0];
      vbY = parts[1];
      vbWidth = parts[2];
      vbHeight = parts[3];
    }
  }

  function parseShapeNode(element, matrix, currentPaint, clipId = null, groupId = null) {
    const { tag, attrs } = element;
    if (tag === "path") {
      const d = attrs.d;
      if (!d) return null;
      const rawAnchors = parseSvgPath(d);
      if (!rawAnchors || rawAnchors.length === 0) return null;

      const anchors = rawAnchors.map((a) => {
        const pt = applyTransformToPoint(a.x, a.y, matrix);
        let inHandle = null;
        let outHandle = null;
        if (a.in) {
          const inPt = applyTransformToPoint(a.x + a.in[0], a.y + a.in[1], matrix);
          inHandle = [inPt.x - pt.x, inPt.y - pt.y];
        }
        if (a.out) {
          const outPt = applyTransformToPoint(a.x + a.out[0], a.y + a.out[1], matrix);
          outHandle = [outPt.x - pt.x, outPt.y - pt.y];
        }
        return {
          x: pt.x,
          y: pt.y,
          in: inHandle,
          out: outHandle,
          close: Boolean(a.close),
          ...(a.moveTo ? { moveTo: true } : {}),
        };
      });

      const penNode = createPenNode(anchors, currentPaint.stroke, currentPaint.strokeWidth);
      penNode.fill = currentPaint.fill;
      penNode.opacity = currentPaint.opacity;
      penNode.strokeCap = currentPaint.strokeCap;
      penNode.strokeJoin = currentPaint.strokeJoin;
      penNode.strokeDash = currentPaint.strokeDash;
      const fillRule = attrs.fillRule ?? attrs["fill-rule"] ??
        parseInlineStyle(attrs.style).fillRule ?? parseInlineStyle(attrs.style)["fill-rule"];
      // SVG's default is nonzero; the renderer's own default differs, so write it.
      penNode.fillRule = fillRule === "evenodd" ? "evenodd" : "nonzero";
      if (groupId) penNode.parentId = groupId;
      if (clipId) penNode.clipTo = clipId;

      // A tagged boolean outline carries its rings as subpaths and the
      // operation sequence that rebuilds the same even-odd chain.
      const booleanOperations = String(attrs["data-voo-boolean"] ?? "")
        .split(",")
        .map((operation) => operation.trim())
        .filter((operation) =>
          ["union", "subtract", "intersect", "exclude"].includes(operation),
        );
      if (booleanOperations.length) {
        const rings = [];
        let current = [];
        for (const anchor of anchors) {
          if (anchor.moveTo && current.length) {
            rings.push(current);
            current = [];
          }
          current.push(anchor);
          if (anchor.close) {
            rings.push(current);
            current = [];
          }
        }
        if (current.length) rings.push(current);
        const ringList = rings.filter((ring) => ring.length > 1);
        const ordered = orderRingsForChain(ringList);
        // A containment cycle cannot be rebuilt faithfully; keep the path.
        if (ordered.length !== ringList.length) return penNode;
        const usable = ordered;
        if (usable.length >= 2) {
          let boolean = createPenNode(
            usable[0].ring,
            penNode.stroke,
            penNode.strokeWidth,
          );
          for (let index = 1; index < usable.length; index++) {
            const operation =
              booleanOperations[index - 1] ??
              (usable[index].depth % 2 === 1 ? "subtract" : "union");
            boolean = createBooleanNode(
              [
                boolean,
                createPenNode(
                  usable[index].ring,
                  penNode.stroke,
                  penNode.strokeWidth,
                ),
              ],
              operation,
            );
          }
          boolean.fill = penNode.fill;
          boolean.opacity = penNode.opacity;
          boolean.stroke = penNode.stroke;
          boolean.strokeWidth = penNode.strokeWidth;
          boolean.strokeCap = penNode.strokeCap;
          boolean.strokeJoin = penNode.strokeJoin;
          boolean.strokeDash = penNode.strokeDash;
          boolean.parentId = groupId ?? null;
          if (clipId) boolean.clipTo = clipId;
          return boolean;
        }
      }
      return penNode;
    }

    if (tag === "rect") {
      const x = parseNum(attrs.x, 0);
      const y = parseNum(attrs.y, 0);
      const w = parseNum(attrs.width, 0);
      const h = parseNum(attrs.height, 0);
      const style = parseInlineStyle(attrs.style);
      const rxVal = attrs.rx ?? attrs.ry ?? style.rx ?? style.ry ?? style["border-radius"];
      const rx = parseNum(rxVal, 0);
      if (w <= 0 || h <= 0) return null;

      const p1 = applyTransformToPoint(x, y, matrix);
      const p2 = applyTransformToPoint(x + w, y + h, matrix);
      const turned = hasRotationOrSkew(matrix)
        ? decomposeRectTransform(matrix, x, y, w, h)
        : null;

      const rectNode = createRectNode(
        turned
          ? {
              x: turned.x,
              y: turned.y,
              width: turned.width,
              height: turned.height,
              fill: currentPaint.fill,
              stroke: currentPaint.stroke,
              strokeWidth: currentPaint.strokeWidth,
            }
          : {
              x: Math.min(p1.x, p2.x),
              y: Math.min(p1.y, p2.y),
              width: Math.abs(p2.x - p1.x),
              height: Math.abs(p2.y - p1.y),
              fill: currentPaint.fill,
              stroke: currentPaint.stroke,
              strokeWidth: currentPaint.strokeWidth,
            },
      );
      if (turned) {
        rectNode.rotation = turned.rotation;
        rectNode.shear = turned.shear;
        if (turned.flipV) rectNode.flipV = true;
      }
      rectNode.cornerRadius = turned ? rx * turned.radiusScale : rx;
      rectNode.opacity = currentPaint.opacity;
      if (groupId) rectNode.parentId = groupId;
      if (clipId) rectNode.clipTo = clipId;
      return rectNode;
    }

    if (tag === "circle" || tag === "ellipse") {
      let cx = parseNum(attrs.cx, 0);
      let cy = parseNum(attrs.cy, 0);
      let rx = tag === "circle" ? parseNum(attrs.r, 0) : parseNum(attrs.rx, 0);
      let ry = tag === "circle" ? parseNum(attrs.r, 0) : parseNum(attrs.ry, 0);
      if (rx <= 0 || ry <= 0) return null;

      const p1 = applyTransformToPoint(cx - rx, cy - ry, matrix);
      const p2 = applyTransformToPoint(cx + rx, cy + ry, matrix);

      const ellipseNode = createEllipseNode({
        x: Math.min(p1.x, p2.x),
        y: Math.min(p1.y, p2.y),
        width: Math.abs(p2.x - p1.x),
        height: Math.abs(p2.y - p1.y),
        stroke: currentPaint.stroke,
        strokeWidth: currentPaint.strokeWidth,
      });
      ellipseNode.fill = currentPaint.fill;
      ellipseNode.opacity = currentPaint.opacity;
      if (groupId) ellipseNode.parentId = groupId;
      if (clipId) ellipseNode.clipTo = clipId;
      return ellipseNode;
    }

    if (tag === "line") {
      const x1 = parseNum(attrs.x1, 0);
      const y1 = parseNum(attrs.y1, 0);
      const x2 = parseNum(attrs.x2, 0);
      const y2 = parseNum(attrs.y2, 0);
      const pt1 = applyTransformToPoint(x1, y1, matrix);
      const pt2 = applyTransformToPoint(x2, y2, matrix);

      const penNode = createPenNode(
        [
          { x: pt1.x, y: pt1.y },
          { x: pt2.x, y: pt2.y },
        ],
        currentPaint.stroke !== "transparent" ? currentPaint.stroke : currentPaint.fill || "#000000",
        currentPaint.strokeWidth || 1,
      );
      penNode.opacity = currentPaint.opacity;
      if (groupId) penNode.parentId = groupId;
      if (clipId) penNode.clipTo = clipId;
      return penNode;
    }

    if (tag === "polyline" || tag === "polygon") {
      const pointsStr = attrs.points || "";
      const coords = pointsStr
        .split(/[\s,]+/)
        .map(parseFloat)
        .filter(Number.isFinite);
      if (coords.length < 4) return null;
      const anchors = [];
      for (let i = 0; i < coords.length; i += 2) {
        const pt = applyTransformToPoint(coords[i], coords[i + 1], matrix);
        anchors.push({ x: pt.x, y: pt.y });
      }
      if (tag === "polygon" && anchors.length > 0) {
        anchors[anchors.length - 1].close = true;
      }
      const penNode = createPenNode(anchors, currentPaint.stroke, currentPaint.strokeWidth);
      penNode.fill = tag === "polygon" ? currentPaint.fill : "transparent";
      penNode.opacity = currentPaint.opacity;
      if (groupId) penNode.parentId = groupId;
      if (clipId) penNode.clipTo = clipId;
      return penNode;
    }

    return null;
  }

  // A clipPath referenced by both a mask and a clip-path used to be parsed
  // twice, which reimported the same base rect as two layers. Top-level
  // resolutions are cached by def, matrix, parent clip and element box; nested
  // resolutions (inside an ancestor stack) stay uncached because they depend
  // on the stack.
  const resolvedDefCache = new Map();

  function resolveMaskOrClip(refAttr, matrix, parentClipId = null, ancestors = new Set(), elementBounds = null, viewport = { x: vbX, y: vbY, width: vbWidth, height: vbHeight }) {
    // The element box only changes the result for objectBoundingBox units.
    const def = defsMap.get(/^url\(["']?#([^"')]+)["']?\)/i.exec(String(refAttr ?? "").trim())?.[1]);
    // A def that is already being resolved is a reference cycle, never a hit.
    if (def && ancestors.has(def)) return null;
    const boundingBoxUnits = Boolean(def) &&
      ((def.tag === "clippath" && def.attrs?.clipPathUnits === "objectBoundingBox") ||
        (def.tag === "mask" && def.attrs?.maskContentUnits === "objectBoundingBox"));
    // The ancestor stack is deliberately not part of the key: it only guards
    // against cycles, so the same def under the same matrix, parent clip and
    // box resolves to the same node whether it is reached through a mask's
    // inner group or from the document root.
    const key = JSON.stringify([refAttr, matrix ?? null, parentClipId, boundingBoxUnits ? elementBounds : null]);
    if (resolvedDefCache.has(key)) return resolvedDefCache.get(key);
    const resolved = resolveMaskOrClipUncached(refAttr, matrix, parentClipId, ancestors, elementBounds, viewport);
    resolvedDefCache.set(key, resolved);
    return resolved;
  }

  function resolveMaskOrClipUncached(refAttr, matrix, parentClipId = null, ancestors = new Set(), elementBounds = null, viewport = { x: vbX, y: vbY, width: vbWidth, height: vbHeight }) {
    if (!refAttr) return null;
    const match = /^url\(["']?#([^"')]+)["']?\)/i.exec(String(refAttr).trim());
    if (!match) return null;
    const def = defsMap.get(match[1]);
    if (!def || !def.children?.length || ancestors.has(def)) return null;
    const stack = new Set([...ancestors, def]);

    const currentTransform = resolveTransformMatrix(parseTransform(def.attrs?.transform));
    let defMatrix = matrix && currentTransform ? multiplyMatrix(matrix, currentTransform) : currentTransform || matrix;
    // objectBoundingBox units are fractions of the element's own box, applied
    // inside its user space before the element transform.
    const boundingBoxUnits =
      (def.tag === "clippath" && def.attrs?.clipPathUnits === "objectBoundingBox") ||
      (def.tag === "mask" && def.attrs?.maskContentUnits === "objectBoundingBox");
    if (
      boundingBoxUnits &&
      elementBounds &&
      elementBounds.width > 0 &&
      elementBounds.height > 0
    ) {
      const boxMatrix = [elementBounds.width, 0, 0, elementBounds.height, elementBounds.x, elementBounds.y];
      defMatrix = defMatrix ? multiplyMatrix(defMatrix, boxMatrix) : boxMatrix;
    }

    const shapes = [];
    const childRuled = new Set();
    function collect(children, inherited, transform, clipId) {
      for (const child of children) {
        const attrs = child.attrs;
        const paint = parsePaintProps(attrs, inherited, defsMap);
        const local = resolveTransformMatrix(parseTransform(attrs.transform));
        const combined = transform && local ? multiplyMatrix(transform, local) : local || transform;
        const style = parseInlineStyle(attrs.style);
        const clip = resolveMaskOrClip(attrs["clip-path"] || style["clip-path"], combined, clipId, stack) || clipId;
        const mask = resolveMaskOrClip(attrs.mask || style.mask, combined, clip, stack) || clip;
        if (child.tag === "g") collect(child.children, paint, combined, mask);
        else {
          const shape = parseShapeNode(child, combined, paint, mask);
          if (shape) {
            // clip-rule inherits, so a child's own value beats the clipPath's.
            const childRule = attrs["clip-rule"] ?? attrs.clipRule ?? style["clip-rule"] ?? style.clipRule;
            if (childRule) {
              shape.fillRule = childRule === "evenodd" ? "evenodd" : "nonzero";
              childRuled.add(shape);
            }
            shapes.push(shape);
          }
        }
      }
    }
    collect(def.children, {}, defMatrix, parentClipId);
    if (shapes.length === 0) return null;
    // clip-rule decides how overlapping/multi-contour clip shapes fill.
    const rule = def.attrs?.["clip-rule"] ?? def.attrs?.clipRule;
    if (rule && def.tag === "clippath") {
      for (const shape of shapes) {
        if (childRuled.has(shape)) continue;
        shape.fillRule = rule === "evenodd" ? "evenodd" : "nonzero";
      }
    }

    if (def.tag === "clippath") {
      if (shapes.length === 1) {
        const clipBase = shapes[0];
        clipBase.maskBase = true;
        clipBase.fill = clipBase.fill && clipBase.fill !== "transparent" && clipBase.fill !== "none" ? clipBase.fill : "#ffffff";
        nodes.push(clipBase);
        return clipBase.id;
      }
      const booleanClip = createBooleanNode(shapes, "union");
      booleanClip.op = "union";
      booleanClip.maskBase = true;
      booleanClip.fill = "#ffffff";
      if (parentClipId) booleanClip.clipTo = parentClipId;
      nodes.push(booleanClip);
      return booleanClip.id;
    }

    if (def.tag === "mask") {
      // An explicit mask region limits what the mask may reveal. It becomes a
      // mask of its own and the content is clipped to it, so the effective
      // mask is region x content.
      const regionAttrs = def.attrs ?? {};
      let regionId = null;
      let regionNode = null;
      if (elementBounds && elementBounds.width > 0 && elementBounds.height > 0) {
        const units = regionAttrs.maskUnits === "userSpaceOnUse" ? "user" : "bbox";
        const resolve = (name, fallback) => {
          const raw = regionAttrs[name] ?? fallback;
          const isPercent = String(raw ?? "").trim().endsWith("%");
          const value = parseNum(raw, 0);
          const horizontal = name === "x" || name === "width";
          if (units === "bbox") {
            // Every number is a fraction of the element box here.
            const fraction = isPercent ? value / 100 : value;
            const base = name === "x" ? elementBounds.x : name === "y" ? elementBounds.y : 0;
            const size = horizontal ? elementBounds.width : elementBounds.height;
            return base + fraction * size;
          }
          // userSpaceOnUse: a percentage is the nearest viewport, a number is user units.
          const base = name === "x" ? viewport.x : name === "y" ? viewport.y : 0;
          const viewportSize = horizontal ? viewport.width : viewport.height;
          return base + (isPercent ? (value / 100) * viewportSize : value);
        };
        // Per spec the default region is -10% / 120% of the element box.
        const regionX = resolve("x", "-10%");
        const regionY = resolve("y", "-10%");
        const regionWidth = Math.max(0, resolve("width", "120%"));
        const regionHeight = Math.max(0, resolve("height", "120%"));
        // The region is computed in the element's user space; the mask nodes
        // live in document space, so it must follow the same matrix.
        const skew = matrix && (Math.abs(matrix[1]) > 1e-9 || Math.abs(matrix[2]) > 1e-9);
        let region;
        if (skew) {
          const corners = [
            applyTransformToPoint(regionX, regionY, matrix),
            applyTransformToPoint(regionX + regionWidth, regionY, matrix),
            applyTransformToPoint(regionX + regionWidth, regionY + regionHeight, matrix),
            applyTransformToPoint(regionX, regionY + regionHeight, matrix),
          ].map((point) => ({ x: point.x, y: point.y }));
          corners[corners.length - 1].close = true;
          region = createPenNode(corners, null, 0);
          region.fill = "#ffffff";
          region.stroke = null;
          region.strokeWidth = 0;
        } else {
          const topLeft = applyTransformToPoint(regionX, regionY, matrix);
          const bottomRight = applyTransformToPoint(regionX + regionWidth, regionY + regionHeight, matrix);
          region = createRectNode({
            x: Math.min(topLeft.x, bottomRight.x),
            y: Math.min(topLeft.y, bottomRight.y),
            width: Math.abs(bottomRight.x - topLeft.x),
            height: Math.abs(bottomRight.y - topLeft.y),
            fill: "#ffffff",
            // The region is a geometric mask, not a painted shape: a stroke
            // would add alpha to the mask edge and differ from the skew path.
            stroke: "transparent",
            strokeWidth: 0,
          });
        }
        region.maskBase = true;
        nodes.push(region);
        regionNode = region;
        regionId = region.id;
      }
      if (shapes.length === 1) {
        const maskBase = shapes[0];
        maskBase.maskBase = true;
        maskBase.maskType = def.attrs?.["mask-type"] || "luminance";
        if (!maskBase.fill || maskBase.fill === "transparent" || maskBase.fill === "none") {
          maskBase.fill = "#ffffff";
        }
        if (regionId) {
          // The region inherits the mask's own clip chain, so nesting is kept.
          if (maskBase.clipTo) regionNode.clipTo = maskBase.clipTo;
          else if (parentClipId) regionNode.clipTo = parentClipId;
          maskBase.clipTo = regionId;
        } else if (parentClipId) maskBase.clipTo = parentClipId;
        nodes.push(maskBase);
        return maskBase.id;
      }
      const booleanMask = createBooleanNode(shapes, "subtract");
      booleanMask.op = "subtract";
      booleanMask.maskBase = true;
      booleanMask.maskType = def.attrs?.["mask-type"] || "luminance";
      if (!booleanMask.fill || booleanMask.fill === "transparent" || booleanMask.fill === "none") {
        booleanMask.fill = "#ffffff";
      }
      if (regionId) {
        if (booleanMask.clipTo) regionNode.clipTo = booleanMask.clipTo;
        else if (parentClipId) regionNode.clipTo = parentClipId;
        booleanMask.clipTo = regionId;
      } else if (parentClipId) booleanMask.clipTo = parentClipId;
      nodes.push(booleanMask);
      return booleanMask.id;
    }
    return null;
  }

  function resolveFilterBlur(filterAttr, defs) {
    if (!filterAttr || !defs) return 0;
    const match = filterAttr.match(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/i);
    if (!match) return 0;
    const def = defs.get(match[1]);
    if (!def || def.tag !== "filter") return 0;
    const blurEl = (def.children ?? []).find((child) => child.tag === "fegaussianblur");
    if (!blurEl) return 0;
    const raw = String(blurEl.attrs?.stddeviation ?? blurEl.attrs?.stdDeviation ?? "").trim();
    const parts = raw.split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v) && v > 0);
    if (!parts.length) return 0;
    return parts.length >= 2 ? Math.sqrt(parts[0] * parts[1]) : parts[0];
  }

  const activeUseTargets = new Set();

  /**
   * Clips a subtree to its viewport. SVG defaults `overflow` to hidden for
   * nested viewports, so content outside the viewport must not leak out.
   * Only an axis-aligned viewport maps to an exact rect clip; a skewed one is
   * left unclipped rather than clipped to a wrong box.
   */
  function viewportClipId(viewport, matrix, overflow, parentClipId) {
    const mode = String(overflow ?? "").trim();
    if (mode === "visible" || mode === "auto") return parentClipId;
    if (!(viewport.width > 0) || !(viewport.height > 0)) return parentClipId;
    const skew = matrix && (Math.abs(matrix[1]) > 1e-9 || Math.abs(matrix[2]) > 1e-9);
    let clip;
    if (skew) {
      // A rotated or skewed viewport is still a parallelogram: mask the chain
      // with its four transformed corners instead of an axis-aligned box.
      const corners = [
        applyTransformToPoint(viewport.x, viewport.y, matrix),
        applyTransformToPoint(viewport.x + viewport.width, viewport.y, matrix),
        applyTransformToPoint(viewport.x + viewport.width, viewport.y + viewport.height, matrix),
        applyTransformToPoint(viewport.x, viewport.y + viewport.height, matrix),
      ].map((point) => ({ x: point.x, y: point.y }));
      corners[corners.length - 1].close = true;
      clip = createPenNode(corners, null, 0);
      clip.fill = "#ffffff";
      clip.stroke = null;
      clip.strokeWidth = 0;
    } else {
      const topLeft = applyTransformToPoint(viewport.x, viewport.y, matrix);
      const bottomRight = applyTransformToPoint(
        viewport.x + viewport.width,
        viewport.y + viewport.height,
        matrix,
      );
      clip = createRectNode({
        x: Math.min(topLeft.x, bottomRight.x),
        y: Math.min(topLeft.y, bottomRight.y),
        width: Math.abs(bottomRight.x - topLeft.x),
        height: Math.abs(bottomRight.y - topLeft.y),
        fill: "#ffffff",
      });
    }
    clip.maskBase = true;
    if (parentClipId) clip.clipTo = parentClipId;
    nodes.push(clip);
    return clip.id;
  }

  /** The user-space vertices a marker can attach to, in paint order. */
  function markerVertices(tag, attrs) {
    if (tag === "line") {
      return [
        { x: parseNum(attrs.x1, 0), y: parseNum(attrs.y1, 0) },
        { x: parseNum(attrs.x2, 0), y: parseNum(attrs.y2, 0) },
      ];
    }
    if (tag === "polyline" || tag === "polygon") {
      const values = String(attrs.points ?? "")
        .split(/[\s,]+/)
        .map(parseFloat)
        .filter(Number.isFinite);
      const points = [];
      for (let index = 0; index + 1 < values.length; index += 2) {
        points.push({ x: values[index], y: values[index + 1] });
      }
      return points;
    }
    if (tag === "path" && attrs.d) {
      const anchors = parseSvgPath(attrs.d) ?? [];
      return anchors.map((point) => ({ x: point.x, y: point.y }));
    }
    return [];
  }

  /**
   * Minimal pattern fill: the shape becomes a mask and the pattern content is
   * tiled over it. Only axis-aligned tiling is attempted, with a tile cap.
   */
  function paintPatternFill(node, matrix, groupId, hidden, viewport) {
    const match = /^url\(\s*["']?#([^"')]+)["']?\s*\)$/i.exec(String(node.fill ?? "").trim());
    const pattern = match ? defsMap.get(match[1]) : null;
    if (!pattern || pattern.tag !== "pattern" || !pattern.children?.length) return false;
    const attrs = pattern.attrs ?? {};
    const userSpace = String(attrs.patternUnits ?? "objectBoundingBox").trim() === "userSpaceOnUse";
    const scaleX = userSpace ? 1 : node.width;
    const scaleY = userSpace ? 1 : node.height;
    const tileWidth = parseNum(attrs.width, 0) * scaleX;
    const tileHeight = parseNum(attrs.height, 0) * scaleY;
    if (!(tileWidth > 0.5) || !(tileHeight > 0.5)) return false;
    const originX = (userSpace ? parseNum(attrs.x, 0) : node.x + parseNum(attrs.x, 0) * scaleX);
    const originY = (userSpace ? parseNum(attrs.y, 0) : node.y + parseNum(attrs.y, 0) * scaleY);
    const patternMatrix = resolveTransformMatrix(parseTransform(attrs.patternTransform));
    const left = userSpace ? node.x : node.x;
    const top = userSpace ? node.y : node.y;
    const firstX = originX + Math.floor((left - originX) / tileWidth) * tileWidth;
    const firstY = originY + Math.floor((top - originY) / tileHeight) * tileHeight;
    const columns = Math.ceil((node.x + node.width - firstX) / tileWidth);
    const rows = Math.ceil((node.y + node.height - firstY) / tileHeight);
    if (columns * rows > 256) return false;
    // The shape's own paint becomes the clip; the tiles draw the pattern.
    node.maskBase = true;
    node.fill = "#ffffff";
    node.stroke = null;
    node.strokeWidth = 0;
    nodes.push(node);
    const patternPaint = parsePaintProps(attrs, {}, defsMap);
    const overflow = String(attrs.overflow ?? "hidden").trim();
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const tileX = firstX + column * tileWidth;
        const tileY = firstY + row * tileHeight;
        const tile = [1, 0, 0, 1, tileX, tileY];
        const placed = patternMatrix ? multiplyMatrix(tile, patternMatrix) : tile;
        const combined = matrix ? multiplyMatrix(matrix, placed) : placed;
        // Each tile is its own viewport (overflow hidden): content of one tile
        // must not leak into the next.
        let tileClipId = node.id;
        if (overflow !== "visible") {
          const skew = matrix && (Math.abs(matrix[1]) > 1e-9 || Math.abs(matrix[2]) > 1e-9);
          let tileClip;
          if (skew) {
            // A skewed tile is a parallelogram; an axis-aligned box would leak.
            const corners = [
              applyTransformToPoint(tileX, tileY, matrix),
              applyTransformToPoint(tileX + tileWidth, tileY, matrix),
              applyTransformToPoint(tileX + tileWidth, tileY + tileHeight, matrix),
              applyTransformToPoint(tileX, tileY + tileHeight, matrix),
            ].map((point) => ({ x: point.x, y: point.y }));
            corners[corners.length - 1].close = true;
            tileClip = createPenNode(corners, null, 0);
            tileClip.fill = "#ffffff";
            tileClip.stroke = null;
            tileClip.strokeWidth = 0;
          } else {
            const topLeft = applyTransformToPoint(tileX, tileY, matrix);
            const bottomRight = applyTransformToPoint(tileX + tileWidth, tileY + tileHeight, matrix);
            tileClip = createRectNode({
              x: Math.min(topLeft.x, bottomRight.x),
              y: Math.min(topLeft.y, bottomRight.y),
              width: Math.abs(bottomRight.x - topLeft.x),
              height: Math.abs(bottomRight.y - topLeft.y),
              fill: "#ffffff",
            });
          }
          tileClip.maskBase = true;
          tileClip.clipTo = node.id;
          nodes.push(tileClip);
          tileClipId = tileClip.id;
        }
        for (const child of pattern.children) {
          walk(child, patternPaint, combined, groupId, tileClipId, hidden, viewport);
        }
      }
    }
    return true;
  }

  /**
   * Minimal marker painting for marker-start/mid/end: orient=auto (or an
   * angle), the marker viewBox mapped into markerWidth x markerHeight and
   * refX/refY aligned to the vertex. markerUnits=strokeWidth is not applied.
   */
  function paintMarkers(element, matrix, groupId, hidden, viewport, paint) {
    const attrs = element.attrs ?? {};
    const style = parseInlineStyle(attrs.style);
    const vertices = markerVertices(element.tag, attrs);
    if (!vertices.length) return;
    const refOf = (name) => {
      const raw = attrs[name] ?? style[name];
      return /url\(\s*["']?#([^"')]+)/i.exec(String(raw ?? ""))?.[1] ?? null;
    };
    const entries = [];
    const first = refOf("marker-start");
    if (first && vertices.length > 1) entries.push([first, vertices[0], vertices[1]]);
    const middle = refOf("marker-mid");
    if (middle) {
      for (let index = 1; index + 1 < vertices.length; index += 1) {
        entries.push([middle, vertices[index], vertices[index + 1]]);
      }
    }
    const last = refOf("marker-end");
    if (last && vertices.length > 1) {
      entries.push([last, vertices[vertices.length - 1], vertices[vertices.length - 2]]);
    }
    for (const [id, point, previous] of entries) {
      const marker = defsMap.get(id);
      if (!marker || marker.tag !== "marker") continue;
      const markerAttrs = marker.attrs ?? {};
      const orient = String(markerAttrs.orient ?? "auto").trim();
      const angle = orient === "auto"
        ? (Math.atan2(point.y - previous.y, point.x - previous.x) * 180) / Math.PI
        : parseNum(orient, 0);
      const box = String(markerAttrs.viewBox ?? "")
        .split(/[\s,]+/)
        .map(Number)
        .filter(Number.isFinite);
      const hasBox = box.length === 4 && box[2] > 0 && box[3] > 0;
      const markerWidth = parseNum(markerAttrs.markerWidth, 3);
      const markerHeight = parseNum(markerAttrs.markerHeight, 3);
      const radians = (angle * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      // markerUnits defaults to strokeWidth: the marker scales with the stroke.
      const strokeWidth = parseNum(
        attrs["stroke-width"] ?? style["stroke-width"] ?? paint.strokeWidth,
        1,
      ) || 1;
      const units = String(markerAttrs.markerUnits ?? "strokeWidth").trim() === "userSpaceOnUse"
        ? 1
        : strokeWidth;
      const scaleX = (hasBox ? markerWidth / box[2] : 1) * units;
      const scaleY = (hasBox ? markerHeight / box[3] : 1) * units;
      const refX = parseNum(markerAttrs.refX, 0) * scaleX;
      const refY = parseNum(markerAttrs.refY, 0) * scaleY;
      // matrix * translate(point) * rotate(angle) * scale * translate(-ref)
      const local = [
        scaleX * cos, scaleX * sin,
        -scaleY * sin, scaleY * cos,
        point.x - refX * cos + refY * sin,
        point.y - refX * sin - refY * cos,
      ];
      const combined = matrix ? multiplyMatrix(matrix, local) : local;
      const markerPaint = parsePaintProps(markerAttrs, {}, defsMap);
      for (const child of marker.children ?? []) {
        walk(child, markerPaint, combined, groupId, null, hidden, viewport);
      }
    }
  }

  function walk(
    element,
    inheritedStyle = {},
    parentMatrix = null,
    parentGroupId = null,
    currentClipId = null,
    inheritedHidden = false,
    viewport = { x: vbX, y: vbY, width: vbWidth, height: vbHeight },
  ) {
    const { tag, children, text } = element;
    // A class rule is a style declaration list that the inline style then wins over.
    const classStyle = String(element.attrs?.class ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => classStyles.get(name))
      .filter(Boolean)
      .join(";");
    const attrs = classStyle
      ? { ...element.attrs, style: `${classStyle};${element.attrs.style ?? ""}` }
      : element.attrs;
    if (["defs", "clippath", "mask", "marker", "pattern", "symbol", "metadata", "title", "desc"].includes(tag)) {
      return;
    }

    const currentTransform = resolveTransformMatrix(
      parseTransform(attrs.transform),
    );
    const matrix =
      parentMatrix && currentTransform
        ? multiplyMatrix(parentMatrix, currentTransform)
        : currentTransform || parentMatrix;

    const paint = parsePaintProps(attrs, inheritedStyle, defsMap);
    const style = parseInlineStyle(attrs.style);
    // display:none removes the subtree outright; visibility is inherited but a
    // descendant may override it (SVG's visibility is not "remove from tree").
    if (String(style.display ?? attrs.display ?? "").trim() === "none") return;
    const ownVisibility = String(style.visibility ?? attrs.visibility ?? "").trim();
    const hidden =
      ownVisibility === "hidden"
        ? true
        : ownVisibility === "visible"
          ? false
          : inheritedHidden;
    const clipAttr = attrs["clip-path"] || style["clip-path"];
    const maskAttr = attrs["mask"] || style["mask"];
    const filterAttr = attrs.filter || style.filter;
    const filterBlur = preserveGaussianBlur ? resolveFilterBlur(filterAttr, defsMap) : 0;
    const bounds = elementUserBounds(tag, attrs);
    const elemClipId = resolveMaskOrClip(clipAttr, matrix, currentClipId, new Set(), bounds, viewport);
    const elemMaskId = resolveMaskOrClip(maskAttr, matrix, elemClipId || currentClipId, new Set(), bounds, viewport);
    const effectiveClipId = elemMaskId || elemClipId || currentClipId;

    if (tag === "use") {
      const href = attrs.href || attrs["xlink:href"];
      // A <use> can only inline a target from this document; an external
      // file would need a fetch the importer does not do.
      if (href && !href.startsWith("#") && !href.startsWith("data:")) {
        warnings.add("use-external-href");
      }
      if (href && href.startsWith("#")) {
        const target = defsMap.get(href.slice(1));
        if (!target) warnings.add("use-missing-target");
        if (target && !activeUseTargets.has(target)) {
          // A used <symbol>/<svg> is a viewport: x/y/width/height from the
          // <use>, viewBox from the target, and hidden overflow by default.
          if (target.tag === "symbol" || target.tag === "svg") {
            const viewport = nestedSvgViewport({
              ...target.attrs,
              x: attrs.x ?? target.attrs?.x,
              y: attrs.y ?? target.attrs?.y,
              width: attrs.width ?? target.attrs?.width,
              height: attrs.height ?? target.attrs?.height,
              // The <use> element's own preserveAspectRatio wins over the symbol's.
              preserveAspectRatio:
                attrs.preserveAspectRatio ?? target.attrs?.preserveAspectRatio,
            });
            const useMatrix = viewport.matrix
              ? matrix
                ? multiplyMatrix(matrix, viewport.matrix)
                : viewport.matrix
              : matrix;
            const style = parseInlineStyle(attrs.style);
            const useClip = viewportClipId(
              viewport,
              matrix,
              style.overflow ?? attrs.overflow,
              effectiveClipId,
            );
            activeUseTargets.add(target);
            try {
              // A symbol may carry its own transform; it composes with the use matrix.
              const targetTransform = resolveTransformMatrix(parseTransform(target.attrs?.transform));
              const targetMatrix = targetTransform ? (useMatrix ? multiplyMatrix(useMatrix, targetTransform) : targetTransform) : useMatrix;
              const targetPaint = parsePaintProps(target.attrs ?? {}, paint, defsMap);
              // The symbol's own clip-path/mask applies inside the use's clip.
              const targetStyle = parseInlineStyle(target.attrs?.style);
              // display:none removes the subtree; a hidden symbol paints nothing.
              const targetDisplay = String(targetStyle.display ?? target.attrs?.display ?? "").trim();
              const targetVisibility = String(targetStyle.visibility ?? target.attrs?.visibility ?? "").trim();
              if (targetDisplay === "none") return;
              const targetHidden =
                targetVisibility === "hidden" ? true : targetVisibility === "visible" ? false : hidden;
              const targetClip =
                resolveMaskOrClip(
                  target.attrs?.["clip-path"] || targetStyle["clip-path"],
                  targetMatrix,
                  useClip,
                ) ?? useClip;
              const targetMask =
                resolveMaskOrClip(
                  target.attrs?.mask || targetStyle.mask,
                  targetMatrix,
                  targetClip,
                ) ?? targetClip;
              for (const child of target.children) {
                walk(child, targetPaint, targetMatrix, parentGroupId, targetMask, targetHidden);
              }
            } finally {
              activeUseTargets.delete(target);
            }
            return;
          }
          const useX = parseNum(attrs.x, 0);
          const useY = parseNum(attrs.y, 0);
          let useMatrix = matrix;
          if (useX !== 0 || useY !== 0) {
            const tr = [1, 0, 0, 1, useX, useY];
            useMatrix = useMatrix ? multiplyMatrix(useMatrix, tr) : tr;
          }
          activeUseTargets.add(target);
          try {
            walk(target, paint, useMatrix, parentGroupId, effectiveClipId);
          } finally {
            activeUseTargets.delete(target);
          }
        }
      }
      return;
    }

    if (tag === "foreignobject") {
      // HTML inside an SVG document is not canvas content; ignore the subtree.
      return;
    }

    if (tag === "switch") {
      // First child that matches the conditions and produces content wins;
      // an unrenderable child (foreignObject) must not drop the rest.
      const matchesLanguage = (childAttrs) => {
        const required = childAttrs?.systemLanguage;
        if (!required) return true;
        return String(required)
          .split(",")
          .map((entry) => entry.trim().toLowerCase())
          .filter(Boolean)
          .some(
            (entry) =>
              entry === activeLanguage ||
              activeLanguage.startsWith(`${entry}-`) ||
              entry.startsWith(`${activeLanguage}-`),
          );
      };
      for (const child of children) {
        // requiredFeatures is treated as supported: no feature registry here.
        if (!matchesLanguage(child.attrs)) continue;
        const before = nodes.length;
        walk(child, paint, matrix, parentGroupId, effectiveClipId, hidden, viewport);
        if (nodes.length > before) break;
      }
      return;
    }

    if (tag === "svg") {
      // A nested svg is its own viewport: x/y, viewBox and preserveAspectRatio
      // compose with the outer transform for everything inside it.
      const viewport = nestedSvgViewport(attrs);
      const nextMatrix = viewport.matrix
        ? matrix
          ? multiplyMatrix(matrix, viewport.matrix)
          : viewport.matrix
        : matrix;
      const nextClip = viewportClipId(
        viewport,
        matrix,
        style.overflow ?? attrs.overflow,
        effectiveClipId,
      );
      if (hidden) return;
      for (const child of children) {
        walk(child, paint, nextMatrix, parentGroupId, nextClip, hidden, viewport.content);
      }
      return;
    }

    if (tag === "g") {
      let groupId = parentGroupId;
      let childClipId = effectiveClipId;
      if (filterBlur > 0 || (attrs.id && (!groupId || preserveNamedGroups))) {
        const group = createGroupNode({ x: 0, y: 0, width: 0, height: 0, parentId: groupId });
        if (attrs.id) group.name = attrs.id;
        else if (filterBlur > 0) group.name = "Blur";
        if (filterBlur > 0) {
          group.layerBlur = filterBlur;
          if (effectiveClipId) {
            group.clipTo = effectiveClipId;
            childClipId = null;
          }
        }
        nodes.push(group);
        groupId = group.id;
      }
      for (const child of children) {
        walk(child, paint, matrix, groupId, childClipId, hidden);
      }
      return;
    }

    if (tag === "image") {
      // Minimal <image>: placement, transform and any clip/mask. The href stays
      // the source; asset resolution happens where the document is opened.
      const href = attrs.href || attrs["xlink:href"];
      if (!href || hidden) return;
      const x = parseNum(attrs.x, 0);
      const y = parseNum(attrs.y, 0);
      const width = parseNum(attrs.width, 0);
      const height = parseNum(attrs.height, 0);
      if (!(width > 0) || !(height > 0)) return;
      // preserveAspectRatio fits the intrinsic picture inside the box; without
      // a known size (non-PNG data or a file path) the box is used as-is.
      let box = { x, y, width, height };
      const intrinsic = dataUrlImageSize(href);
      const preserve = String(attrs.preserveAspectRatio ?? "xMidYMid meet").trim();
      if (intrinsic && !/^none\b/.test(preserve)) {
        const scale = /\bslice\b/.test(preserve)
          ? Math.max(width / intrinsic.width, height / intrinsic.height)
          : Math.min(width / intrinsic.width, height / intrinsic.height);
        const fittedWidth = intrinsic.width * scale;
        const fittedHeight = intrinsic.height * scale;
        const alignX = /\bxMax/.test(preserve) ? 1 : /\bxMid/.test(preserve) ? 0.5 : 0;
        const alignY = /YMax/.test(preserve) ? 1 : /YMid/.test(preserve) ? 0.5 : 0;
        box = {
          x: x + (width - fittedWidth) * alignX,
          y: y + (height - fittedHeight) * alignY,
          width: fittedWidth,
          height: fittedHeight,
        };
      }
      const topLeft = applyTransformToPoint(box.x, box.y, matrix);
      const bottomRight = applyTransformToPoint(box.x + box.width, box.y + box.height, matrix);
      const image = createImageNode({
        x: Math.min(topLeft.x, bottomRight.x),
        y: Math.min(topLeft.y, bottomRight.y),
        width: Math.abs(bottomRight.x - topLeft.x),
        height: Math.abs(bottomRight.y - topLeft.y),
        src: href,
      });
      image.opacity = paint.opacity;
      if (parentGroupId) image.parentId = parentGroupId;
      if (effectiveClipId) image.clipTo = effectiveClipId;
      nodes.push(image);
      return;
    }

    if (tag === "path" || tag === "rect" || tag === "circle" || tag === "ellipse" || tag === "line" || tag === "polyline" || tag === "polygon") {
      if (hidden) return;
      const node = parseShapeNode(element, matrix, paint, effectiveClipId, parentGroupId);
      if (node) {
        if (filterBlur > 0) node.layerBlur = filterBlur;
        if (!paintPatternFill(node, matrix, parentGroupId, hidden, viewport)) {
          nodes.push(node);
        }
      }
      paintMarkers(element, matrix, parentGroupId, hidden, viewport, paint);
      return;
    }

    if (tag === "text") {
      // <textPath> lays its content along a path. Minimal support: the whole run
      // is placed at the path start, turned to its initial direction.
      const textPaths = children.filter((child) => child.tag === "textpath");
      if (textPaths.length) {
        const ownStyle = parseInlineStyle(attrs.style);
        for (const textPath of textPaths) {
          const content = collectElementText(textPath) || "";
          if (!content.trim()) continue;
          const href = textPath.attrs.href || textPath.attrs["xlink:href"];
          const target = href && href.startsWith("#") ? defsMap.get(href.slice(1)) : null;
          const anchors = target?.tag === "path" && target.attrs?.d ? parseSvgPath(target.attrs.d) : null;
          const tpStyle = parseInlineStyle(textPath.attrs.style);
          const tpPaint = parsePaintProps(textPath.attrs, paint, defsMap);
          const fontSize = parseNum(
            tpStyle["font-size"] ?? textPath.attrs["font-size"] ?? attrs["font-size"] ?? ownStyle["font-size"],
            16,
          );
          const cleanContent = content.trim();
          const fill = tpPaint.fill !== "transparent" && tpPaint.fill !== "none" ? tpPaint.fill : "#000000";
          const samples = anchors?.length ? pathSamples(anchors) : null;
          const rawOffset = String(textPath.attrs.startOffset ?? "0").trim();
          const offsetValue = parseNum(rawOffset.replace("%", ""), 0);
          let distance = samples
            ? rawOffset.endsWith("%")
              ? (offsetValue / 100) * pathTotalLength(samples)
              : offsetValue
            : 0;
          if (!samples) {
            const pt = applyTransformToPoint(parseNum(attrs.x, 0), parseNum(attrs.y, 0) - fontSize, matrix);
            const textNode = createTextNode({ x: pt.x, y: pt.y, text: cleanContent, fontSize, fill });
            textNode.width = Math.ceil(measureSvgTextWidth(cleanContent, fontSize, "sans-serif", null, 0));
            textNode.height = Math.ceil(fontSize * 1.25);
            textNode.opacity = tpPaint.opacity;
            if (parentGroupId) textNode.parentId = parentGroupId;
            if (effectiveClipId) textNode.clipTo = effectiveClipId;
            nodes.push(textNode);
            continue;
          }
          // method="stretch" spreads the run evenly over the rest of the path.
          const stretch = String(textPath.attrs.method ?? "align").trim() === "stretch";
          const stretchStep = stretch
            ? Math.max(0, pathTotalLength(samples) - distance) / Math.max(1, cleanContent.length)
            : 0;
          // One node per character, each on the curve at its own distance.
          for (const character of cleanContent) {
            const charWidth = measureSvgTextWidth(character, fontSize, "sans-serif", null, 0);
            const at = sampleAtDistance(samples, distance);
            const onRight = String(textPath.attrs.side ?? "left").trim() === "right";
            const pt = applyTransformToPoint(at.x, at.y - (onRight ? 0 : fontSize), matrix);
            const textNode = createTextNode({ x: pt.x, y: pt.y, text: character, fontSize, fill });
            textNode.width = Math.ceil(Math.round(charWidth * 1000) / 1000);
            textNode.height = Math.ceil(fontSize * 1.25);
            textNode.rotation = onRight ? (at.angle + 180) % 360 : at.angle;
            textNode.opacity = tpPaint.opacity;
            if (parentGroupId) textNode.parentId = parentGroupId;
            if (effectiveClipId) textNode.clipTo = effectiveClipId;
            if (stretch && stretchStep > charWidth) {
              // Real glyph stretch: the renderer warps text through a
              // perspective box, so widen the box to the character's share.
              const factor = stretchStep / Math.max(1e-6, charWidth);
              textNode.perspectiveCorners = [
                { x: 0, y: 0 },
                { x: factor, y: 0 },
                { x: factor, y: 1 },
                { x: 0, y: 1 },
              ];
            }
            nodes.push(textNode);
            distance += stretch ? stretchStep : charWidth;
          }
        }
        return;
      }
      // An inline tspan run (style, font/paint override, dx/dy, nesting or
      // textLength) needs its own text node so nothing is silently flattened.
      const elementText = collectElementText(element).trim();
      const tspanRuns = (() => {
        const runs = [];
        const collect = (parent, inheritedAttrs) => {
          let seenText = false;
          for (const child of parent.children ?? []) {
            if (child.tag !== "tspan") continue;
            const merged = { ...inheritedAttrs, ...child.attrs };
            const ownText = (child.text || "").trim();
            if (ownText) runs.push({ text: ownText, attrs: merged, own: child.attrs });
          seenText = seenText || Boolean(ownText);
            seenText = collect(child, merged) || seenText;
          }
          return seenText;
        };
        const covered = collect(element, attrs);
        // The text sitting directly under <text> is the first line; when the
        // tspans already carry content it is a run of its own, so columns and
        // wrapped lines are not silently dropped.
        // The parser keeps text that sits before a child element on the
        // parent, and the text after the last child on that child.
        const direct = (element.text || "").trim();
        if (direct && elementText !== direct) {
          // elementText is the whole text; the tspans re-supply the rest.
          runs.unshift({ text: direct, attrs, own: {} });
        } else if (!covered && elementText) {
          runs.push({ text: elementText, attrs, own: {} });
        }
        return runs;
      })();
      const needsRuns = children.some((child) => {
        if (child.tag !== "tspan") return false;
        const hasNested = (child.children ?? []).some((grand) => grand.tag === "tspan");
        return (
          hasNested ||
          child.attrs.x !== undefined ||
          child.attrs.y !== undefined ||
          child.attrs.dx !== undefined ||
          child.attrs.dy !== undefined ||
          child.attrs.textLength !== undefined ||
          child.attrs.style ||
          ["font-size", "font-family", "font-weight", "fill", "stroke", "text-anchor", "writing-mode", "rotate", "lengthAdjust", "textLength", "text-decoration"].some(
            (name) => child.attrs[name] !== undefined,
          )
        );
      });
      if (needsRuns && tspanRuns.length > 0) {
        // Runs flow from the previous one: x advances by its width, and dx/dy
        // shift the current position for this and every later run.
        const parentVertical = isVerticalWriting(
          attrs["writing-mode"] ?? parseInlineStyle(attrs.style)["writing-mode"],
        );
        const verticalXOffset = parentVertical ? VERTICAL_TEXT_RASTER_OFFSET : 0;
        let cursorX = (attrs.x !== undefined ? parseNum(attrs.x, 0) : 0) + verticalXOffset;
        let lastParagraph = null;
        let cursorY = attrs.y !== undefined ? parseNum(attrs.y, 0) : 0;
        for (const run of tspanRuns) {
          const tContent = run.text;
          const tAttrs = run.attrs;
          const tStyle = parseInlineStyle(tAttrs.style);
          const tPaint = parsePaintProps(tAttrs, paint, defsMap);
          cursorX += parseNum(run.own.dx, 0);
          cursorY += parseNum(run.own.dy, 0);
          const tx = run.own.x !== undefined ? parseNum(run.own.x, 0) : cursorX;
          // A vertical-rl column shift is not an along-line advance, so it
          // must not move the flow cursor; keep the anchor for later columns.
          const verticalAnchorX = (attrs.x !== undefined ? parseNum(attrs.x, 0) : 0) + verticalXOffset;
          const ty = run.own.y !== undefined ? parseNum(run.own.y, 0) : cursorY;
          const tFontSize = parseNum(tStyle["font-size"] ?? tStyle.fontSize ?? tAttrs["font-size"] ?? tAttrs.fontSize, 16);
          const tFontFamily = tAttrs["font-family"] ?? tAttrs.fontFamily ?? tStyle["font-family"] ?? tStyle.fontFamily;
          const cleanTFontFamily = tFontFamily ? tFontFamily.replace(/['"]/g, "").trim() : DEFAULT_FONT_FAMILY;
          const rawTFontWeight = tAttrs["font-weight"] ?? tAttrs.fontWeight ?? tStyle["font-weight"] ?? tStyle.fontWeight;
          const tFontWeight = normalizeSvgFontWeight(rawTFontWeight);
          const tFontStyle = tAttrs["font-style"] ?? tAttrs.fontStyle ?? tStyle["font-style"] ?? tStyle.fontStyle;
          let tLetterSpacing = parseNum(tAttrs["letter-spacing"] ?? tAttrs.letterSpacing ?? tStyle["letter-spacing"] ?? tStyle.letterSpacing, 0);
          const textAnchor =
            tAttrs["text-anchor"] ??
            tAttrs.textAnchor ??
            tAttrs.textanchor ??
            tStyle["text-anchor"] ??
            tStyle.textAnchor ??
            tStyle.textanchor;

          const textWidth = measureSvgTextWidth(tContent, tFontSize, cleanTFontFamily, tFontWeight, tLetterSpacing);
          // textLength (default lengthAdjust="spacing") distributes the
          // difference over the gaps rather than stretching the glyphs.
          const rawTextLength = run.own.textLength ?? run.own.textlength;
          const textLength = rawTextLength === undefined ? null : parseNum(rawTextLength, 0);
          const adjustedWidth = textLength > 0 ? textLength : textWidth;
          const lengthAdjust = String(tAttrs.lengthAdjust ?? tAttrs.lengthadjust ?? "spacing").trim();
          if (textLength > 0 && tContent.length > 1) {
            tLetterSpacing = (textLength - textWidth) / (tContent.length - 1);
          }
          const runRotation = parseNum(String(tAttrs.rotate ?? "").trim().split(/[\s,]+/)[0], 0);
          const rotateList = String(tAttrs.rotate ?? "")
            .trim()
            .split(/[\s,]+/)
            .map(Number)
            .filter(Number.isFinite);
          // A rotate list gives each character its own angle; one node can only
          // carry one rotation, so such a run becomes one node per character.
          if (rotateList.length > 1 && tContent.length > 1) {
            let prefix = 0;
            for (let index = 0; index < tContent.length; index += 1) {
              const character = tContent[index];
              const charWidth = measureSvgTextWidth(character, tFontSize, cleanTFontFamily, tFontWeight, tLetterSpacing);
              if (character.trim()) {
                const charWidthPx = Math.ceil(Math.round(charWidth * 1000) / 1000);
                const charHeightPx = Math.ceil(tFontSize * 1.25);
                const angle = rotateList[Math.min(index, rotateList.length - 1)];
                const radians = (angle * Math.PI) / 180;
                const cos = Math.cos(radians);
                const sin = Math.sin(radians);
                // The renderer rotates about the node centre, but SVG rotates
                // each glyph about its baseline origin. Place the centre so
                // that, after rotation, the origin lands back on the baseline.
                const originX = tx + prefix;
                const originY = ty;
                const relX = -charWidthPx / 2;
                const relY = tFontSize - charHeightPx / 2;
                const centerX = originX - (relX * cos - relY * sin);
                const centerY = originY - (relX * sin + relY * cos);
                const charPoint = applyTransformToPoint(
                  centerX - charWidthPx / 2,
                  centerY - charHeightPx / 2,
                  matrix,
                );
                const charNode = createTextNode({
                  x: charPoint.x,
                  y: charPoint.y,
                  text: character,
                  fontSize: tFontSize,
                  fill: tPaint.fill !== "transparent" && tPaint.fill !== "none" ? tPaint.fill : "#000000",
                });
                charNode.width = charWidthPx;
                charNode.height = charHeightPx;
                if (tFontFamily) charNode.fontFamily = cleanTFontFamily;
                if (tFontWeight != null) charNode.fontWeight = tFontWeight;
                if (tFontStyle) charNode.fontStyle = tFontStyle;
                if (tFontStyle === "italic") charNode.italic = true;
                if (tLetterSpacing) charNode.letterSpacing = tLetterSpacing;
                charNode.rotation = angle;
                charNode.opacity = tPaint.opacity;
                if (parentGroupId) charNode.parentId = parentGroupId;
                if (effectiveClipId) charNode.clipTo = effectiveClipId;
                nodes.push(charNode);
              }
              prefix += charWidth;
            }
            cursorX = tx + prefix;
            continue;
          }
          const tDominant = tAttrs.dominantBaseline ?? tAttrs["dominant-baseline"] ?? tStyle.dominantBaseline ?? tStyle["dominant-baseline"];
          const tVertical = isVerticalWriting(
            tAttrs["writing-mode"] ?? tStyle["writing-mode"] ?? attrs["writing-mode"] ?? parseInlineStyle(attrs.style)["writing-mode"],
          );
          const nodeWidth = Math.ceil(Math.round(adjustedWidth * 1000) / 1000);
          // Anchor the box the editor actually paints: its width is rounded up.
          const anchorOffsetX = calculateSvgTextAnchorOffset(textAnchor, tVertical ? adjustedWidth : nodeWidth);
          const tpt = applyTransformToPoint(
            tx + anchorOffsetX,
            ty - (tVertical ? verticalTextTopOffset(tFontSize) : baselineTopOffset(tDominant, tFontSize)),
            matrix,
          );
          const textNode = createTextNode({
            x: tpt.x,
            y: tpt.y,
            text: tContent,
            fontSize: tFontSize,
            fill: tPaint.fill !== "transparent" && tPaint.fill !== "none" ? tPaint.fill : "#000000",
          });
          textNode.width = nodeWidth;
          textNode.height = Math.ceil(tFontSize * 1.25);
          if (tFontFamily) textNode.fontFamily = cleanTFontFamily;
          if (tFontWeight != null) textNode.fontWeight = tFontWeight;
          if (tFontStyle) textNode.fontStyle = tFontStyle;
          if (tFontStyle === "italic") textNode.italic = true;
          if (tLetterSpacing) textNode.letterSpacing = tLetterSpacing;
          if (textAnchor === "middle") textNode.align = "center";
          else if (textAnchor === "end") textNode.align = "right";
          if (parseTextDecoration(tAttrs["text-decoration"] ?? tStyle["text-decoration"]).underline) {
            textNode.underline = true;
          }
          if (runRotation) {
            textNode.rotation = runRotation;
            // Same axis rule as per-character runs: SVG rotates about the
            // baseline origin, the renderer about the node centre.
            const radians = (runRotation * Math.PI) / 180;
            const cos = Math.cos(radians);
            const sin = Math.sin(radians);
            const relX = -nodeWidth / 2;
            const relY = tFontSize - textNode.height / 2;
            const originX = tx + anchorOffsetX;
            const originY = ty;
            const centerX = originX - (relX * cos - relY * sin);
            const centerY = originY - (relX * sin + relY * cos);
            const point = applyTransformToPoint(
              centerX - nodeWidth / 2,
              centerY - textNode.height / 2,
              matrix,
            );
            textNode.x = point.x;
            textNode.y = point.y;
          }
          if (textLength > 0) textNode.lengthAdjust = lengthAdjust;
          if (isVerticalWriting(tAttrs["writing-mode"] ?? tStyle["writing-mode"])) {
            textNode.direction = "vertical";
          }
          textNode.opacity = tPaint.opacity;
          if (parentGroupId) textNode.parentId = parentGroupId;
          if (effectiveClipId) textNode.clipTo = effectiveClipId;
          // A following tspan with only dy starts a new line of the same
          // paragraph: keep one multi-line text node so the block stays editable.
          const styleKey = JSON.stringify([
            tFontSize, cleanTFontFamily, tFontWeight, tFontStyle, textNode.fill,
            textAnchor, tLetterSpacing, runRotation, textNode.direction ?? "horizontal",
            textNode.underline === true,
            textNode.opacity, parentGroupId ?? null, effectiveClipId ?? null,
            textLength > 0 ? lengthAdjust : null,
          ]);
          // In a vertical-rl block a tspan's dx steps to the next column
          // (leftwards), it does not advance along the line.
          if (textNode.direction === "vertical" && run.own.x === undefined &&
              run.own.dx !== undefined) {
            textNode.x = verticalAnchorX + parseNum(run.own.dx, 0) * lastParagraph.lines;
          }
          const lineDy = run.own.dy === undefined && textNode.direction === "vertical"
            ? -parseNum(run.own.dx, 0)
            : run.own.dy === undefined ? 0 : parseNum(run.own.dy, 0);
          if (
            lastParagraph &&
            lastParagraph.styleKey === styleKey &&
            run.own.x === undefined &&
            (run.own.y === undefined || textNode.direction === "vertical") &&
            lineDy > 0 &&
            // One text node has one lineHeight: a different line step cannot
            // be represented, so it starts a new node instead.
            (lastParagraph.lineStep === null ||
              Math.abs(lastParagraph.lineStep - lineDy) < 0.5)
          ) {
            // Vertical-rl columns are written right to left: the column's
            // position is the paragraph anchor shifted by dx, and the block's
            // top-left moves left as columns are added.
            if (textNode.direction === "vertical") {
              lastParagraph.node.x = Math.min(lastParagraph.node.x, textNode.x);
              lastParagraph.node.y = Math.min(lastParagraph.node.y, textNode.y);
            }
            lastParagraph.node.text += `\n${tContent}`;
            lastParagraph.lines += 1;
            lastParagraph.node.height = Math.ceil(tFontSize * 1.25 * lastParagraph.lines);
            lastParagraph.node.width = Math.max(lastParagraph.node.width, nodeWidth);
            // A vertical block's box is the columns tall and the column
            // count wide, both at the line pitch.
            if (textNode.direction === "vertical") {
              lastParagraph.node.width = Math.ceil(tFontSize * 1.25 * lastParagraph.lines);
              lastParagraph.node.height = Math.ceil(Math.max(20, nodeWidth));
            }
            // The renderer's line height must reproduce the SVG line step.
            lastParagraph.lineStep = lineDy;
            lastParagraph.node.lineHeight = lineDy / tFontSize;
            // The retained anchor is the element's x: every column shift is
            // applied to it, and the merged node takes the leftmost column.
            lastParagraph.startX = parseNum(attrs.x, 0);
            cursorX = lastParagraph.startX + nodeWidth;
            continue;
          }
          nodes.push(textNode);
          lastParagraph = { node: textNode, styleKey, lines: 1, startX: textNode.x, lineStep: null };
          cursorX = textNode.x + nodeWidth;
        }
        return;
      }
      const content = collectElementText(element) || attrs["aria-label"] || "";
      if (!content.trim()) return;
      const x = parseNum(attrs.x, 0);
      const y = parseNum(attrs.y, 0);
      const style = parseInlineStyle(attrs.style);
      const fontSize = parseNum(attrs["font-size"] ?? attrs.fontSize ?? style["font-size"] ?? style.fontSize, 16);
      const fontFamily = attrs["font-family"] ?? attrs.fontFamily ?? style["font-family"] ?? style.fontFamily;
      const cleanFontFamily = fontFamily ? fontFamily.replace(/['"]/g, "").trim() : DEFAULT_FONT_FAMILY;
      const rawFontWeight = attrs["font-weight"] ?? attrs.fontWeight ?? style["font-weight"] ?? style.fontWeight;
      const fontWeight = normalizeSvgFontWeight(rawFontWeight);
      const fontStyle = attrs["font-style"] ?? attrs.fontStyle ?? style["font-style"] ?? style.fontStyle;
      const letterSpacing = parseNum(attrs["letter-spacing"] ?? attrs.letterSpacing ?? style["letter-spacing"] ?? style.letterSpacing, 0);
      const textAnchor =
        attrs["text-anchor"] ??
        attrs.textAnchor ??
        attrs.textanchor ??
        style["text-anchor"] ??
        style.textAnchor ??
        style.textanchor;

      const textWidth = measureSvgTextWidth(content, fontSize, cleanFontFamily, fontWeight, letterSpacing);
      const vertical = isVerticalWriting(attrs["writing-mode"] ?? style["writing-mode"]);
      const nodeWidth = Math.ceil(Math.round(textWidth * 1000) / 1000);
      // Anchor the box the editor actually paints: its width is rounded up.
      const anchorOffsetX = calculateSvgTextAnchorOffset(textAnchor, vertical ? textWidth : nodeWidth);

      // SVG y is a baseline; editor text positions are the top of the box.
      // Vertical writing is the exception: y is the inline start (em-box top).
      const dominant = attrs.dominantBaseline ?? attrs["dominant-baseline"] ?? style.dominantBaseline ?? style["dominant-baseline"];
      const topOffset = vertical ? verticalTextTopOffset(fontSize) : baselineTopOffset(dominant, fontSize);
      const pt = applyTransformToPoint(
        x + anchorOffsetX + (vertical ? VERTICAL_TEXT_RASTER_OFFSET : 0),
        y - topOffset,
        matrix,
      );
      const textNode = createTextNode({
        x: pt.x,
        y: pt.y,
        text: content,
        fontSize,
        fill: paint.fill !== "transparent" && paint.fill !== "none" ? paint.fill : "#000000",
      });
      // A vertical block is one column pitch wide and as tall as its ink.
      if (vertical) {
        textNode.width = Math.ceil(fontSize * 1.25);
        textNode.height = Math.ceil(Math.max(20, textWidth));
      } else {
        textNode.width = nodeWidth;
        textNode.height = Math.ceil(fontSize * 1.25);
      }
      if (fontFamily) textNode.fontFamily = cleanFontFamily;
      if (fontWeight != null) textNode.fontWeight = fontWeight;
      if (fontStyle) textNode.fontStyle = fontStyle;
      if (fontStyle === "italic") textNode.italic = true;
      if (letterSpacing) textNode.letterSpacing = letterSpacing;
      if (textAnchor === "middle") textNode.align = "center";
      else if (textAnchor === "end") textNode.align = "right";
      // text-decoration arrives as a presentation attribute or in the style;
      // strikethrough has no node field and is dropped (see text_fidelity).
      if (parseTextDecoration(attrs["text-decoration"] ?? style["text-decoration"]).underline) {
        textNode.underline = true;
      }
      if (vertical) {
        textNode.direction = "vertical";
      }
      textNode.opacity = paint.opacity;
      if (parentGroupId) textNode.parentId = parentGroupId;
      if (effectiveClipId) textNode.clipTo = effectiveClipId;
      nodes.push(textNode);
      return;
    }
  }

  const rootPaint = parsePaintProps(svgAttrs, {}, defsMap);
  const rootMatrix = resolveTransformMatrix(parseTransform(svgAttrs.transform));
  for (const child of svgTree.children) {
    walk(child, rootPaint, rootMatrix, null, null);
  }

  // Calculate overall bounding box of generated nodes
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    if (node.kind === NODE_KIND.GROUP) continue;
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + (node.width || 0));
    maxY = Math.max(maxY, node.y + (node.height || 0));
  }

  const bounds =
    Number.isFinite(minX) && Number.isFinite(minY)
      ? {
          x: minX,
          y: minY,
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
        }
      : { x: vbX, y: vbY, width: vbWidth || 100, height: vbHeight || 100 };

  return {
    nodes,
    warnings: [...warnings],
    bounds,
    viewBox: { x: vbX, y: vbY, width: vbWidth, height: vbHeight },
    width: vbWidth || bounds.width,
    height: vbHeight || bounds.height,
  };
}
