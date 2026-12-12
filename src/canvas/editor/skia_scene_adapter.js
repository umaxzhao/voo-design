import { containerOpacity } from "./container-opacity.js";
import { frameSceneFills } from "./frame-fills.js";
import { isPlainRectList } from "./render_plain_rects.js";
/**
 * Our editor document, expressed as the scene the Skia renderer draws.
 *
 * Facade module re-exporting documentToScene and documentsToScene.
 */

import { NODE_KIND, resolveCornerRadii } from "./scene_model_core.js";
import { isGroupNode, isHiddenByGroup } from "./scene_model.js";
import { isFrameSelectionBoundary } from "./frame-selection-unit.js";
import { cachedElementFor as elementFor, isCacheableVector } from "./skia-rect-scene-cache.js";
import { toSkiaBlendMode, strokeOf } from "./skia_adapter_paint.js";
import { isBoxOffscreen, spatialIndexMatchesNodes } from "./viewport_culling.js";
import { hasUnsupportedBooleanSources } from "./unsupported-boolean-sources.js";
import { isMeshGradient } from "../color_picker/mesh_gradient.js";
import { activePsdTextCoverage } from "./psd-text-coverage.js";
import { importedTextCache } from "./imported-text-cache.js";

/** Where a page sits in world space when several are laid out at once. */
export const PAGE_GAP = 80;

const vectorPaintOrders = new WeakMap();

function vectorPaintOrder(nodes) {
  let order = vectorPaintOrders.get(nodes);
  if (order !== undefined) return order;
  order = null;
  if (nodes.every(isCacheableVector)) {
    const positions = new Map(nodes.map((node, index) => [String(node.id), index]));
    if (positions.size === nodes.length) order = positions;
  }
  vectorPaintOrders.set(nodes, order);
  return order;
}

/**
 * The nodes an index query returned, in paint order, or null when the index
 * entries cannot prove it. Each entry carries the slot it was inserted with;
 * comparing the node at that slot catches a stale slot after an edit, in which
 * case the caller keeps the exact full-scan path.
 */
function orderedNodesFromHits(hits, nodes) {
  hits.sort((a, b) => a.slot - b.slot);
  const ordered = new Array(hits.length);
  for (let i = 0; i < hits.length; i += 1) {
    const { slot, node } = hits[i];
    if (!Number.isInteger(slot) || nodes[slot] !== node) return null;
    ordered[i] = node;
  }
  return ordered;
}

/** Whether the viewport contains the JS index's whole bounds (all items hit). */
function indexCovers(spatialIndex, rect) {
  const box = spatialIndex?.data;
  return !!box && Number.isFinite(box.minX) && Number.isFinite(box.minY) &&
    rect.minX <= box.minX && rect.minY <= box.minY &&
    rect.maxX >= box.maxX && rect.maxY >= box.maxY;
}

export function supportsSkiaVectorCulling(doc) {
  return Boolean(doc?.nodes && vectorPaintOrder(doc.nodes) && !requiresCanvas2dMediaFallback(doc));
}

/** A PSD-only blend mode (dissolve, vivid-light, ...) that only the Canvas2D
 * per-pixel compositor can draw. */
function hasCanvas2dOnlyBlendMode(node) {
  const mode = node.blendMode;
  return Boolean(mode) && mode !== "source-over" && mode !== "normal" && !toSkiaBlendMode(mode);
}

/** Check if a node specifies non-uniform per-corner radii. */
function hasIndependentCornerRadius(node) {
  if (!node || !node.cornerRadius || typeof node.cornerRadius !== "object") return false;
  return !resolveCornerRadii(node.cornerRadius, node.width, node.height).isUniform;
}

/** Skia has no video decoder, transparent GLTF compositor or PSD-only blend
 * modes. Route the whole composition through Canvas2D so layer order,
 * clipping, opacity and blending agree. */
const fallbackDocuments = new WeakMap();
const fallbackNodes = new WeakMap();
function requiresNodeFallback(node) {
  const cached = fallbackNodes.get(node);
  if (cached !== undefined) return cached;
  const fallback = Boolean(containerOpacity(node) !== 1 ||
  // The scene adapter cannot express painted alpha/luminance mask chains,
  // per-node pixel layer masks, live mesh/perspective/puppet deformations, or per-paint blends.
  node.maskBase || node.clipTo || node.maskId || node.warpMesh || node.perspectiveCorners || node.perspectiveQuad || (node.puppetPins?.length ?? 0) > 0 || Array.isArray(node.fills) ||
  // The adapter cannot express native glyph outlines as editable Skia text.
  importedTextCache(node) || activePsdTextCoverage(node) ||
  // Mesh fills use Skia image paints. Glyph and stroke image paints have
  // no equivalent adapter representation, so retain the 2D silhouette.
  node.kind === "text" && isMeshGradient(node.fill) || isMeshGradient(node.stroke) || hasUnsupportedBooleanSources(node) || node.fillHidden || node.strokeHidden || Array.isArray(node.strokes) && node.strokes.some(stroke => stroke?.visible !== false && stroke?.strokeWidth > 0) ||
  // Image/text scene elements do not carry their node stroke. Keep the
  // authoritative border/glyph compositor rather than silently dropping it.
  ["image", "text"].includes(node.kind) && node.strokeWidth > 0 && node.stroke && node.stroke !== "transparent" ||
  // Effects and rectangle dash styles have no adapter representation.
  // Preserve their pixels with the existing authoritative compositor.
  node.layerBlur > 0 || node.backgroundBlur > 0 || node.noise || node.effects && Object.values(node.effects).some(effect => effect?.enabled) || node.strokeDash && node.strokeDash !== "solid" || node.kind === "image" && (node.fillOpacity ?? 1) !== 1 || /^(?:blob:|data:image\/|https?:|file:)/i.test(node.fill ?? "") || node.fillBlendMode && node.fillBlendMode !== "source-over" || node.kind === "video" || node.kind === "model3d" || node.kind === "adjustment" || (node.animations?.length ?? 0) > 0 || node.timing || hasCanvas2dOnlyBlendMode(node) || hasIndependentCornerRadius(node));
  fallbackNodes.set(node, fallback);
  return fallback;
}
/**
 * A layer smaller than one device pixel on both axes while the camera moves
 * paints a dot indistinguishable from its neighbours, and a pan or zoom
 * redraws every one of them. The viewport repaints exactly once the camera
 * settles (see camera_motion.js), so this only ever shortens a gesture.
 *
 * Containers stay: their children carry their own scene entries and refer to
 * them as parents, and mask/clip bases are referenced by other elements.
 */
export function belowPixelDuringMotion(node, zoom, cameraMoving) {
  if (!cameraMoving || !(zoom > 0)) return false;
  if (node.isFrame || isGroupNode(node) || node.kind === NODE_KIND.BOOLEAN) return false;
  if (node.kind === NODE_KIND.ADJUSTMENT || node.maskId || node.maskBase || node.clipTo) return false;
  return Math.abs(node.width ?? 0) * zoom < 1 && Math.abs(node.height ?? 0) * zoom < 1;
}

export function requiresCanvas2dMediaFallback(doc) {
  if (!doc || typeof doc !== "object") return false;
  const cached = fallbackDocuments.get(doc);
  if (cached !== undefined) return cached;
  const nodes = doc.nodes ?? [];
  const clippingFrames = new Set(nodes.filter(node => isFrameSelectionBoundary(node) && node.clipContent !== false).map(node => node.id));
  // Scene documents and nodes are immutable; one edit only rechecks touched nodes.
  const fallback = Boolean(doc.timeline || nodes.some(node => clippingFrames.has(node.parentId) || requiresNodeFallback(node)));
  fallbackDocuments.set(doc, fallback);
  return fallback;
}

/**
 * Turns one document into a frame and its contents.
 *
 * `resolveImageUrl` is passed in rather than read from the store, because the
 * caller is the only thing that knows whether it wants the live object URL or
 * an exported one.
 */
export function documentToScene(doc, {
  offsetX = 0,
  offsetY = 0,
  resolveImageUrl,
  visibleRect,
  vectorSlots = null,
  hiddenNodeId = null,
  cameraMoving = false,
  zoom = 1
}) {
  if (requiresCanvas2dMediaFallback(doc)) {
    throw new Error("Media and motion documents require the Canvas2D renderer");
  }
  const frame = {
    id: `frame-${doc.id ?? "page"}`,
    parentId: null,
    kind: "frame",
    title: doc.title ?? "Canvas",
    bounds: {
      x: offsetX,
      y: offsetY,
      width: doc.width,
      height: doc.height
    },
    visible: true,
    opacity: doc.opacity ?? 1,
    rotation: doc.rotation ?? 0,
    flipX: doc.flipX ?? false,
    flipY: doc.flipY ?? false,
    zIndex: 0,
    clipContent: doc.clipContent ?? true,
    cornerRadius: doc.cornerRadius ?? 0,
    cornerRadii: doc.cornerRadii ?? null,
    stroke: doc.stroke ? strokeOf(doc) : undefined,
    effects: doc.effects ?? [],
    fills: frameSceneFills(doc)
  };

  // Frustum culling: if frame is entirely offscreen, omit its children
  if (visibleRect && !doc.isCanvasRoot) {
    const frameBox = {
      x: offsetX,
      y: offsetY,
      width: doc.width,
      height: doc.height
    };
    if (isBoxOffscreen(frameBox, visibleRect)) {
      return [frame];
    }
  }

  // Flat rectangle frames dominate large design pages. Reuse immutable scene
  // elements directly instead of allocating four intermediate lists and a new
  // parented element per rectangle on every camera or single-object drag.
  if (isPlainRectList(doc.nodes ?? [])) {
    const elements = doc.isCanvasRoot ? [] : [frame];
    const parentId = doc.isCanvasRoot ? null : frame.id;
    for (let index = 0; index < (doc.nodes?.length ?? 0); index++) {
      const node = doc.nodes[index];
      if (hiddenNodeId && node.id === hiddenNodeId) continue;
      const x = (node.x ?? 0) + offsetX;
      const y = (node.y ?? 0) + offsetY;
      if (visibleRect && (x + node.width < visibleRect.minX || y + node.height < visibleRect.minY || x > visibleRect.maxX || y > visibleRect.maxY)) continue;
      if (belowPixelDuringMotion(node, zoom, cameraMoving)) continue;
      elements.push(elementFor(node, index, offsetX, offsetY, resolveImageUrl, doc, parentId));
    }
    return elements;
  }
  if (vectorSlots || (doc.nodes && vectorPaintOrder(doc.nodes))) {
    const elements = doc.isCanvasRoot ? [] : [frame];
    const parentId = doc.isCanvasRoot ? null : frame.id;
    const count = vectorSlots?.length ?? doc.nodes.length;
    for (let slot = 0; slot < count; slot++) {
      const index = vectorSlots ? vectorSlots[slot] : slot;
      const node = doc.nodes[index];
      if (hiddenNodeId && node.id === hiddenNodeId) continue;
      if (visibleRect && isBoxOffscreen({
        x: (node.x ?? 0) + offsetX, y: (node.y ?? 0) + offsetY,
        width: node.width ?? 0, height: node.height ?? 0
      }, visibleRect)) continue;
      if (belowPixelDuringMotion(node, zoom, cameraMoving)) continue;
      const element = elementFor(node, index, offsetX, offsetY, resolveImageUrl, doc, parentId);
      if (Array.isArray(element)) {
        for (const part of element) elements.push(part);
      } else if (element) elements.push(element);
    }
    return elements;
  }
  const nodes = (doc.nodes || []
  // A folder is chrome — a row in the layers panel — not artwork, so it has
  // nothing to paint itself. What it does carry is state for everything
  // inside it: hiding a folder hides its contents, and that reaches them
  // through the folder rather than through their own `visible` flag. Both
  // rules are the ones drawNode applies, so the two renderers agree about
  // what is on screen.
  ).filter(node => (!hiddenNodeId || node.id !== hiddenNodeId) && (!isGroupNode(node) || isFrameSelectionBoundary(node)) && !isHiddenByGroup(doc, node) && !belowPixelDuringMotion(node, zoom, cameraMoving)).filter(node => {
    if (!visibleRect) return true;
    const nodeBox = {
      x: (node.x ?? 0) + offsetX,
      y: (node.y ?? 0) + offsetY,
      width: node.width ?? 0,
      height: node.height ?? 0
    };
    return !isBoxOffscreen(nodeBox, visibleRect);
  }).map((node, index) => elementFor(node, index, offsetX, offsetY, resolveImageUrl, doc)).filter(Boolean)
  // A stroke can unfold into many elements — one soft stamp each, plus
  // arrowheads — where every other node is a single element.
  .flat().map(el => {
    if (!el.parentId && !doc.isCanvasRoot) {
      return {
        ...el,
        parentId: frame.id
      };
    }
    return el;
  });
  return doc.isCanvasRoot ? nodes : [frame, ...nodes];
}

/**
 * Several documents laid out along one axis or by layout map, as a single scene.
 *
 * This is the whole reason for the move: pages are positions in one scene, so
 * opening another costs a few elements rather than a canvas, an engine and a
 * GPU context.
 */
export function documentsToScene(docs, {
  axis = "horizontal",
  resolveImageUrl,
  layouts,
  spatialIndex,
  visibleRect,
  hiddenNodeId = null,
  cameraMoving = false,
  zoom = 1
} = {}) {
  // Native paint-order array avoids a full document filter on camera frames.
  const only = docs.length === 1 ? docs[0] : null;
  if (only && !layouts && !only.layout && !only.bounds && spatialIndex?.drawList && visibleRect && isPlainRectList(only.nodes)) {
    const {
      ids
    } = spatialIndex.drawList(visibleRect);
    const nodes = Array.from(ids, slot => spatialIndex.items[slot]?.node).filter(Boolean);
    return documentToScene({
      ...only,
      nodes
    }, {
      resolveImageUrl,
      visibleRect,
      hiddenNodeId,
      cameraMoving,
      zoom
    });
  }
  const nativeIndex = spatialIndex?.drawList && spatialIndex.nodes === only?.nodes;
  const matchesNodes = !nativeIndex && spatialIndexMatchesNodes(spatialIndex, only?.nodes);
  if (only?.nodes && !isPlainRectList(only.nodes) && visibleRect &&
      (nativeIndex || matchesNodes)) {
    const layout = (layouts instanceof Map ? layouts.get(only.id || only.canvasId) : layouts?.[only.id || only.canvasId]) ?? only.layout ?? only.bounds;
    if (!layout?.x && !layout?.y) {
      const order = vectorPaintOrder(only.nodes);
      // The whole index in view needs no query: the node array is already in
      // paint order. Only a partial viewport pays for search + sorting hits.
      const allVisible = matchesNodes && indexCovers(spatialIndex, visibleRect);
      if (order) {
        const hits = allVisible ? null : spatialIndex.search(visibleRect);
        const vectorSlots = hits && hits.length !== only.nodes.length
          ? hits.map(({ id }) => order.get(String(id)))
          : null;
        if (vectorSlots && !nativeIndex) vectorSlots.sort((a, b) => a - b);
        return documentToScene(only, { resolveImageUrl, visibleRect, vectorSlots, hiddenNodeId, cameraMoving, zoom });
      }
      if (matchesNodes && !allVisible) {
        const hits = spatialIndex.search(visibleRect);
        if (hits.length === only.nodes.length) {
          return documentToScene(only, { resolveImageUrl, visibleRect, hiddenNodeId, cameraMoving, zoom });
        }
        // Every hit's slot is checked against the node it names, so a stale
        // slot after an edit cannot reorder paint.
        const nodes = orderedNodesFromHits(hits, only.nodes);
        if (nodes) {
          // Rebuild just the visible nodes in paint order and let the general
          // path apply its filters, index numbering and frame parenting. The
          // result is exactly the filtered document the old full scan made.
          return documentToScene({ ...only, nodes }, { resolveImageUrl, visibleRect, hiddenNodeId, cameraMoving, zoom });
        }
      }
    }
  }
  const elements = [];
  let offsetX = 0;
  let offsetY = 0;
  let visibleIds = null;
  if (spatialIndex && visibleRect) {
    const hits = spatialIndex.search(visibleRect);
    if (hits && hits.length > 0) {
      visibleIds = new Set(hits.map(h => h.id));
    }
  }
  for (const doc of docs) {
    if (!doc) continue;
    let docOffsetX = offsetX;
    let docOffsetY = offsetY;
    if (layouts) {
      const docId = doc.id || doc.canvasId;
      const layout = layouts instanceof Map ? layouts.get(docId) ?? (doc.id ? layouts.get(doc.id) : null) : layouts[docId] ?? (doc.id ? layouts[doc.id] : null);
      if (layout) {
        docOffsetX = layout.x ?? docOffsetX;
        docOffsetY = layout.y ?? docOffsetY;
      }
    } else if (doc.layout || doc.bounds) {
      const l = doc.layout || doc.bounds;
      docOffsetX = l.x ?? docOffsetX;
      docOffsetY = l.y ?? docOffsetY;
    }
    let docToRender = doc;
    if (visibleIds && doc.nodes) {
      docToRender = {
        ...doc,
        nodes: doc.nodes.filter(n => visibleIds.has(n.id))
      };
    }
    for (const element of documentToScene(docToRender, {
      offsetX: docOffsetX,
      offsetY: docOffsetY,
      resolveImageUrl,
      visibleRect,
      hiddenNodeId,
      cameraMoving,
      zoom
    })) elements.push(element);
    if (axis === "horizontal") offsetX += doc.width + PAGE_GAP;else offsetY += doc.height + PAGE_GAP;
  }
  return elements;
}
