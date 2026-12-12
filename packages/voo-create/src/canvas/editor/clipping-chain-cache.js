import { isImagePaint } from "./render-paint-style.js";

const caches = new WeakMap();
const MAX_ENTRIES = 128;
const MAX_PIXELS = 16 * 1024 * 1024;

// The lookup list for one immutable node array: which bitmap/mask each layer
// needs, with the stand-in node objects built once instead of every frame.
// Resolved bitmaps are still read live, so loads, strokes and undo stay visible.
const requests = new WeakMap();

function requestsOf(nodes) {
  if (requests.has(nodes)) return requests.get(nodes);
  const list = [];
  for (const node of nodes) {
    if (node.kind === "video" || node.kind === "model3d") {
      requests.set(nodes, null);
      return null;
    }
    if (node.kind === "image" || node.imageId || node.src) list.push({ lookup: node, mask: false });
    if (isImagePaint(node.fill)) list.push({ lookup: { ...node, imageId: undefined, src: node.fill }, mask: false });
    for (const paint of node.fills ?? []) {
      if (isImagePaint(paint.fill)) list.push({ lookup: { ...node, imageId: undefined, src: paint.fill }, mask: false });
      else if (paint.imageId) list.push({ lookup: { ...node, imageId: paint.imageId }, mask: false });
    }
    if (node.maskId) list.push({ lookup: node, mask: true });
  }
  requests.set(nodes, list);
  return list;
}

export function clippingResources(nodes, bitmapOf, maskOf) {
  const list = requestsOf(nodes);
  if (!list) return null;
  const resources = [];
  const add = bitmap => resources.push(bitmap ?? null, bitmap?.__warpTextureVersion ?? 0);
  for (const request of list) add(request.mask ? maskOf?.(request.lookup) : bitmapOf?.(request.lookup));
  return resources;
}

export function sameClippingResources(left, right) {
  return left !== null && right !== null && left.length === right.length && left.every((value, index) => value === right[index]);
}

export function cachedClippingChain(doc, key) {
  const cache = caches.get(doc);
  const value = cache?.entries.get(key);
  if (!value) return null;
  cache.entries.delete(key);
  cache.entries.set(key, value);
  return value;
}

/** Bound retained bitmap memory, while allowing independent masks to coexist. */
export function rememberClippingChain(doc, key, value) {
  const pixels = value.canvas.width * value.canvas.height;
  if (pixels > MAX_PIXELS) return;
  let cache = caches.get(doc);
  if (!cache) { cache = { entries: new Map(), pixels: 0 }; caches.set(doc, cache); }
  const previous = cache.entries.get(key);
  if (previous) cache.pixels -= previous.pixels;
  cache.entries.delete(key);
  cache.entries.set(key, { ...value, pixels });
  cache.pixels += pixels;
  while (cache.entries.size > MAX_ENTRIES || cache.pixels > MAX_PIXELS) {
    const oldest = cache.entries.keys().next().value;
    cache.pixels -= cache.entries.get(oldest).pixels;
    cache.entries.delete(oldest);
  }
}
