/**
 * Modality-aware selection context for the AI turn.
 *
 * A multi-Frame selection can be sent to the model either as rendered pixels
 * (useful when the answer is another bitmap) or as a compact description of the
 * selected object tree (useful when the answer is code or another structured
 * artifact). This module is the pure decision point for that choice:
 *
 *   buildSelectionContext(selection, "raster") -> { images, structure, truncated }
 *   buildSelectionContext(selection, "code")   -> { structure, truncated }
 *
 * `selection` may be a plain array of selected nodes, or an object:
 *
 *   {
 *     nodes,           // selected roots (required)
 *     documentNodes,   // flat document nodes used to resolve children by parentId
 *     images,          // already-rendered references: [{ name, dataUrl }]
 *   }
 *
 * Nodes may also carry nested `children`; both shapes are understood. Nothing
 * here touches the DOM, the editor engine or a store, so the same input always
 * produces the same output and the function is unit-testable in Node.
 *
 * `structure` is a JSON string. `maxChars` (default 60 KB) bounds it for both
 * targets; when the tree is larger it is sampled (every selected Frame first,
 * then text layers, then breadth-first order) and the payload says how many
 * nodes were omitted. Raster images are bounded separately by `maxImages` /
 * `maxImageChars` because encoded pixels are not text context.
 */

export const SELECTION_CONTEXT_LIMITS = Object.freeze({
  maxChars: 60_000,
  maxNodes: 400,
  maxDepth: 4,
  maxImages: 6,
  maxTextChars: 500,
});

const DEFAULT_TARGET = "raster";
const MAX_COLLECTED_NODES = 50_000;

function isNode(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round(value) {
  const number = finiteNumber(value);
  return number === null ? 0 : Math.round(number * 100) / 100;
}

function positiveInteger(value, fallback) {
  const number = finiteNumber(value);
  if (number === null || number <= 0) return fallback;
  return Math.max(1, Math.round(number));
}

function nonNegativeInteger(value, fallback) {
  const number = finiteNumber(value);
  if (number === null || number < 0) return fallback;
  return Math.round(number);
}

function clipText(value, maxChars) {
  if (typeof value !== "string" || !value) return "";
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(0, maxChars - 1))}…`;
}

/**
 * Paint fields are CSS colour strings in this document model, but older
 * documents and imported files also carry `{ fill }` / `{ color }` paint
 * objects or paint stacks. Collapse all of them to one readable colour.
 */
function paintColor(value) {
  if (typeof value === "string") return value || null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const color = paintColor(item);
      if (color) return color;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;
  for (const key of ["fill", "color", "hex", "value", "paint"]) {
    if (key in value) {
      const color = paintColor(value[key]);
      if (color) return color;
    }
  }
  return null;
}

function nodeKind(node) {
  if (
    node?.isFrame ||
    node?.kind === "frame" ||
    node?.kind === "artboard" ||
    node?.kind === "section"
  ) {
    return "frame";
  }
  if (typeof node?.kind === "string" && node.kind) return node.kind;
  if (typeof node?.type === "string" && node.type) return node.type;
  return "layer";
}

function nodeName(node) {
  const name = node?.name || node?.label;
  return typeof name === "string" && name.trim() ? name : nodeKind(node);
}

function nodeText(node) {
  const text = node?.text ?? node?.textContent ?? node?.content;
  return typeof text === "string" ? text : "";
}

/** Style keys the model can act on without a second inspection round trip. */
function styleSummary(node) {
  const style = {};
  const fill = paintColor(node?.fill) ?? paintColor(node?.fills);
  if (fill && fill !== "transparent") style.fill = fill;
  const strokePaint = Array.isArray(node?.strokes) ? node.strokes[0] : node?.strokes;
  const stroke = paintColor(node?.stroke) ?? paintColor(strokePaint);
  if (stroke && stroke !== "transparent") style.stroke = stroke;
  const strokeWidth =
    finiteNumber(node?.strokeWidth) ?? finiteNumber(strokePaint?.strokeWidth);
  if (strokeWidth !== null && strokeWidth > 0) style.strokeWidth = strokeWidth;
  const cornerRadius = finiteNumber(node?.cornerRadius);
  if (cornerRadius !== null && cornerRadius > 0) {
    style.cornerRadius = cornerRadius;
  }
  const opacity = finiteNumber(node?.opacity);
  if (opacity !== null && opacity !== 1) style.opacity = opacity;
  if (nodeKind(node) === "text" || nodeText(node)) {
    const fontSize = finiteNumber(node?.fontSize);
    if (fontSize !== null) style.fontSize = fontSize;
    if (node?.fontWeight !== null && node?.fontWeight !== undefined) {
      style.fontWeight = node.fontWeight;
    }
    if (typeof node?.fontFamily === "string" && node.fontFamily) {
      style.fontFamily = node.fontFamily;
    }
  }
  if (node?.blendMode && node.blendMode !== "source-over") {
    style.blendMode = node.blendMode;
  }
  return style;
}

function summarizeNode(node, maxTextChars) {
  const summary = {
    id: node?.id ?? null,
    name: nodeName(node),
    kind: nodeKind(node),
    x: round(node?.x),
    y: round(node?.y),
    w: round(node?.width ?? node?.w),
    h: round(node?.height ?? node?.h),
  };
  const text = clipText(nodeText(node), maxTextChars);
  if (text) summary.text = text;
  const style = styleSummary(node);
  if (Object.keys(style).length) summary.style = style;
  if (node?.hidden === true || node?.visible === false) summary.hidden = true;
  return summary;
}

function normalizeSelection(selection) {
  if (!selection) return { roots: [], documentNodes: [], images: [] };
  if (Array.isArray(selection)) {
    const roots = selection.filter(isNode);
    const images = [];
    for (const node of roots) {
      if (typeof node?.dataUrl === "string" && node.dataUrl.startsWith("data:image/")) {
        images.push({ name: nodeName(node), dataUrl: node.dataUrl });
      }
    }
    return { roots, documentNodes: roots, images };
  }
  if (!isNode(selection)) return { roots: [], documentNodes: [], images: [] };
  const roots = [selection.nodes, selection.frames, selection.selection]
    .find(Array.isArray) ?? [];
  const documentNodes = Array.isArray(selection.documentNodes)
    ? selection.documentNodes
    : Array.isArray(selection.document?.nodes)
      ? selection.document.nodes
      : [];
  const images = Array.isArray(selection.images) ? selection.images : [];
  return {
    roots: roots.filter(isNode),
    documentNodes: documentNodes.filter(isNode),
    images: images.filter(
      (image) =>
        isNode(image) &&
        typeof image.dataUrl === "string" &&
        image.dataUrl.startsWith("data:image/"),
    ),
  };
}

/**
 * Drops a selected root when it is already a descendant of another selected
 * root: the child is still in the tree, just once and under its real parent.
 */
function topLevelRoots(roots, documentNodes) {
  if (!roots.length || !documentNodes.length) return roots;
  const byId = new Map(
    documentNodes.filter((node) => node?.id).map((node) => [node.id, node]),
  );
  const rootIds = new Set(roots.map((node) => node?.id).filter(Boolean));
  return roots.filter((root) => {
    const visited = new Set([root?.id]);
    let ancestor = root?.parentId ? byId.get(root.parentId) : null;
    while (ancestor && !visited.has(ancestor.id)) {
      if (rootIds.has(ancestor.id)) return false;
      visited.add(ancestor.id);
      ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : null;
    }
    return true;
  });
}

function childrenResolver({ documentNodes }) {
  const byParent = new Map();
  for (const node of documentNodes) {
    if (!node?.parentId) continue;
    const siblings = byParent.get(node.parentId);
    if (siblings) siblings.push(node);
    else byParent.set(node.parentId, [node]);
  }
  return (node) => {
    if (Array.isArray(node?.children) && node.children.length) {
      return node.children.filter(isNode);
    }
    return byParent.get(node?.id) ?? [];
  };
}

function countDescendants(node, childrenOf) {
  const visited = new Set();
  const stack = [...childrenOf(node)];
  let count = 0;
  while (stack.length && count < MAX_COLLECTED_NODES) {
    const child = stack.pop();
    if (!isNode(child)) continue;
    const key = child.id ?? child;
    if (visited.has(key)) continue;
    visited.add(key);
    count += 1;
    stack.push(...childrenOf(child));
  }
  return count;
}

/**
 * Breadth-first walk: roots first, then their children level by level. The
 * prefix of this order is the sampling order used when a budget is exceeded,
 * so every selected Frame keeps its own entry before deep descendants win.
 */
function collectEntries(roots, childrenOf, maxDepth) {
  const entries = [];
  const visited = new Set();
  const queue = [];
  const push = (node, depth, parentIndex, rootIndex) => {
    if (!isNode(node)) return;
    const key = node.id ?? node;
    if (visited.has(key)) return;
    visited.add(key);
    queue.push({ node, depth, parentIndex, rootIndex });
  };
  roots.forEach((root, index) => push(root, 0, null, index));
  let depthOmitted = 0;
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const entry = queue[cursor];
    entries.push(entry);
    if (entries.length >= MAX_COLLECTED_NODES) break;
    if (entry.depth >= maxDepth) {
      depthOmitted += countDescendants(entry.node, childrenOf);
      continue;
    }
    const children = childrenOf(entry.node);
    children.forEach((child) => push(child, entry.depth + 1, cursor, entry.rootIndex));
  }
  return { entries, depthOmitted };
}

/**
 * Deterministic sampling order. Every selected Frame is placed first so each
 * one is represented, then text layers (with the ancestor chain a tree needs),
 * then the remaining breadth-first entries. Any prefix is parent-closed, so a
 * sampled tree never contains a child whose parent was dropped.
 */
function samplingOrder(entries) {
  const order = [];
  const placed = new Set();
  const place = (index) => {
    if (index === null || index === undefined || placed.has(index)) return;
    const entry = entries[index];
    if (!entry) return;
    if (entry.parentIndex !== null) place(entry.parentIndex);
    placed.add(index);
    order.push(index);
  };
  entries.forEach((entry, index) => {
    if (entry.parentIndex === null) place(index);
  });
  entries.forEach((entry, index) => {
    if (hasTextLayer(entry.node)) place(index);
  });
  entries.forEach((_entry, index) => place(index));
  return order;
}

/** Builds the tree from a selected set while keeping document order siblings. */
function treeFromSelected(entries, selected, maxTextChars) {
  const items = new Map();
  const roots = [];
  for (let index = 0; index < entries.length; index += 1) {
    if (!selected.has(index)) continue;
    const entry = entries[index];
    const item = summarizeNode(entry.node, maxTextChars);
    items.set(index, item);
    if (entry.parentIndex === null) {
      roots.push(item);
      continue;
    }
    const parent = items.get(entry.parentIndex);
    if (!parent) {
      roots.push(item);
      continue;
    }
    if (!parent.children) parent.children = [];
    parent.children.push(item);
  }
  return roots;
}

function hasTextLayer(node) {
  return nodeText(node).length > 0 || nodeKind(node) === "text";
}

function omittedNotice(omitted) {
  return `已截断 ${omitted} 个节点`;
}

function metaFor({ kept, total, limits, sampled, depthOmitted = 0 }) {
  const omitted = Math.max(0, total + depthOmitted - kept);
  const meta = {
    nodeCount: kept,
    nodeLimit: limits.maxNodes,
    depthLimit: limits.maxDepth,
    charLimit: limits.maxChars,
    truncated: omitted > 0,
  };
  if (omitted > 0) {
    meta.omitted = omitted;
    meta.sampled = sampled;
    meta.notice = omittedNotice(omitted);
  }
  return meta;
}

/** Largest prefix whose serialisation fits; 1 is the floor for a non-empty tree. */
function fitPrefix(buildAt, maxCount, maxChars) {
  if (maxCount <= 0) return 0;
  if (buildAt(maxCount).length <= maxChars) return maxCount;
  let low = 1;
  let high = maxCount;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (buildAt(middle).length <= maxChars) low = middle;
    else high = middle - 1;
  }
  return low;
}

function buildCodeContext(entries, depthOmitted, limits) {
  const order = samplingOrder(entries);
  const cap = Math.min(order.length, limits.maxNodes);
  const serializeAt = (kept) => {
    const selected = new Set(order.slice(0, kept));
    return JSON.stringify({
      target: "code",
      selection: treeFromSelected(entries, selected, limits.maxTextChars),
      meta: metaFor({
        kept,
        total: entries.length,
        depthOmitted,
        limits,
        sampled: kept < entries.length,
      }),
    });
  };
  const kept = fitPrefix(serializeAt, cap, limits.maxChars);
  let structure = serializeAt(Math.max(1, kept));
  if (structure.length > limits.maxChars) {
    // One node alone can only exceed a very small budget: keep the identity
    // and the truncation notice rather than returning an unparsable prefix.
    const first = entries[0];
    structure = JSON.stringify({
      target: "code",
      selection: [
        {
          id: first?.node?.id ?? null,
          name: clipText(nodeName(first?.node), 60),
          kind: nodeKind(first?.node),
        },
      ],
      meta: metaFor({
        kept: 1,
        total: entries.length,
        depthOmitted,
        limits,
        sampled: true,
      }),
    });
  }
  const parsed = JSON.parse(structure);
  return { structure, truncated: parsed.meta.truncated === true };
}

function buildRasterContext(normalized, limits) {
  const { roots } = normalized;
  const serializeAt = (kept) => {
    const selection = roots.slice(0, kept).map((root) => ({
      name: nodeName(root),
      kind: nodeKind(root),
      x: round(root.x),
      y: round(root.y),
      w: round(root.width ?? root.w),
      h: round(root.height ?? root.h),
    }));
    const meta = {
      frameCount: roots.length,
      charLimit: limits.maxChars,
      imageLimit: limits.maxImages,
    };
    if (kept < roots.length) {
      meta.omitted = roots.length - kept;
      meta.notice = omittedNotice(meta.omitted);
    }
    return JSON.stringify({ target: "raster", selection, meta });
  };
  const keptRoots = fitPrefix(serializeAt, roots.length, limits.maxChars);
  let structure = serializeAt(Math.max(1, keptRoots));
  let structureTrimmed = false;
  if (structure.length > limits.maxChars) {
    structureTrimmed = true;
    const first = roots[0];
    const omitted = Math.max(0, roots.length - 1);
    structure = JSON.stringify({
      target: "raster",
      selection: [
        {
          name: clipText(nodeName(first), 60),
          kind: nodeKind(first),
          w: round(first?.width ?? first?.w),
          h: round(first?.height ?? first?.h),
        },
      ],
      meta: {
        frameCount: roots.length,
        ...(omitted > 0
          ? { omitted, notice: omittedNotice(omitted) }
          : {}),
      },
    });
  }

  const maxImageChars = Number.isFinite(Number(limits.maxImageChars))
    ? Number(limits.maxImageChars)
    : Infinity;
  const images = [];
  const seen = new Set();
  let droppedImages = 0;
  let usedChars = 0;
  const candidates = [
    ...normalized.images,
    ...roots
      .filter((root) => typeof root?.dataUrl === "string")
      .map((root) => ({ name: nodeName(root), dataUrl: root.dataUrl })),
  ];
  for (const image of candidates) {
    if (typeof image?.dataUrl !== "string" || seen.has(image.dataUrl)) continue;
    seen.add(image.dataUrl);
    if (images.length >= limits.maxImages || usedChars + image.dataUrl.length > maxImageChars) {
      droppedImages += 1;
      continue;
    }
    usedChars += image.dataUrl.length;
    images.push({
      name: typeof image.name === "string" && image.name ? image.name : `Reference ${images.length + 1}`,
      dataUrl: image.dataUrl,
    });
  }
  const truncated = structureTrimmed || keptRoots < roots.length || droppedImages > 0;
  return { images, structure, truncated };
}

/**
 * Builds the reference context for one selection and one output modality.
 *
 * @param {Array|object|null} selection selected nodes, or { nodes, documentNodes, images }
 * @param {"raster"|"code"} [target] bitmap output (raster) or code/structure output (code)
 * @param {object} [options]
 * @param {number} [options.maxChars] serialised `structure` budget (default 60 000)
 * @param {number} [options.maxNodes] node cap before sampling (default 400)
 * @param {number} [options.maxDepth] deepest descendant level, root = 0 (default 4)
 * @param {number} [options.maxImages] raster reference cap (default 6)
 * @param {number} [options.maxImageChars] optional encoded-pixel budget
 * @param {number} [options.maxTextChars] per-text-layer cap (default 500)
 * @returns {{images?: Array<{name:string,dataUrl:string}>, structure?: string, truncated: boolean}}
 */
export function buildSelectionContext(selection, target = DEFAULT_TARGET, options = {}) {
  const mode = target === "code" ? "code" : DEFAULT_TARGET;
  const limits = {
    maxChars: positiveInteger(options.maxChars, SELECTION_CONTEXT_LIMITS.maxChars),
    maxNodes: positiveInteger(options.maxNodes, SELECTION_CONTEXT_LIMITS.maxNodes),
    maxDepth: nonNegativeInteger(options.maxDepth, SELECTION_CONTEXT_LIMITS.maxDepth),
    maxImages: positiveInteger(options.maxImages, SELECTION_CONTEXT_LIMITS.maxImages),
    maxImageChars: options.maxImageChars,
    maxTextChars: positiveInteger(options.maxTextChars, SELECTION_CONTEXT_LIMITS.maxTextChars),
  };
  const normalized = normalizeSelection(selection);
  normalized.roots = topLevelRoots(normalized.roots, normalized.documentNodes);
  if (!normalized.roots.length) {
    return mode === "raster"
      ? { images: [], truncated: false }
      : { truncated: false };
  }
  if (mode === "raster") return buildRasterContext(normalized, limits);

  const childrenOf = childrenResolver(normalized);
  const { entries, depthOmitted } = collectEntries(
    normalized.roots,
    childrenOf,
    limits.maxDepth,
  );
  if (!entries.length) return { truncated: false };
  return buildCodeContext(entries, depthOmitted, limits);
}
