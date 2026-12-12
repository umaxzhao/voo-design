import { elementFor } from "./skia_adapter_elements.js";
import { isPlainRect } from "./render_plain_rects.js";

const elements = new WeakMap();
const cacheablePaths = new WeakMap();

export function isCacheableVector(node) {
  if (node.parentId) return false;
  if (node.kind === "ellipse") return true;
  if (node.kind !== "path") return isPlainRect(node);
  if (!cacheablePaths.has(node)) {
    // A soft or pressure-dependent stroke can expand into thousands of stamps.
    cacheablePaths.set(node, (node.hardness ?? 1) >= 1 &&
      !node.points?.some((point) => typeof point[2] === "number" && point[2] !== 0.5));
  }
  return cacheablePaths.get(node);
}

/**
 * Whether an element can be reused for this node alone.
 *
 * `elementFor` reads only the node (plus the paint index and page offsets) for
 * every kind except images, whose URL comes from the caller's resolver, and
 * children, whose locked state depends on ancestors in the document. Expensive
 * soft/pressure strokes stay uncached because one node would retain thousands
 * of stamp elements.
 */
function isReusableElement(node) {
  if (node.parentId) return false;
  if (node.kind === "image") return false;
  // Soft/pressure paths expand into many stamp elements; other kinds map to
  // one element (or a small arrow/ribbon set) from the node alone.
  return node.kind === "path" ? isCacheableVector(node) : true;
}

/** These immutable elements have no resource or ancestor dependency. */
export function cachedElementFor(node, index, offsetX, offsetY, resolveImageUrl, doc, parentId = null) {
  if (!isReusableElement(node)) return elementFor(node, index, offsetX, offsetY, resolveImageUrl, doc);
  const cached = elements.get(node);
  if (cached && cached.index === index && cached.offsetX === offsetX && cached.offsetY === offsetY && cached.parentId === parentId) return cached.element;
  const raw = elementFor(node, index, offsetX, offsetY, resolveImageUrl, doc);
  const withParent = (item) => ({ ...item, parentId });
  const element = parentId && raw ? (Array.isArray(raw) ? raw.map(withParent) : withParent(raw)) : raw;
  elements.set(node, { index, offsetX, offsetY, parentId, element });
  return element;
}
