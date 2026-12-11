import { fromNodeLocal, toNodeLocal, transformTerms } from "../editor/scene_geometry_transform.js";

const IDENTITY = [1, 0, 0, 1, 0, 0];
const number = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

export function figmaMatrix(raw) {
  return [number(raw?.m00, 1), number(raw?.m10), number(raw?.m01), number(raw?.m11, 1), number(raw?.m02), number(raw?.m12)];
}

function multiply(a, b) {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}

/** Express the layer's local coordinate basis in its nearest native frame's space. */
export function nativeLayerTransform(node, frame) {
  // No rotation, shear or flip: the mapping is a translation, so skip the six
  // point objects and the trig terms.
  if (!transformTerms(node) && (!frame || !transformTerms(frame))) {
    return { m00: 1, m01: 0, m02: node.x - (frame?.x ?? 0), m10: 0, m11: 1, m12: node.y - (frame?.y ?? 0) };
  }
  // The basis maps three points, but the node/frame terms (including trig)
  // are the same for all of them.
  const nodeTerms = transformTerms(node);
  const frameTerms = frame ? transformTerms(frame) : null;
  const map = (x, y) => {
    const world = fromNodeLocal(node, { x, y }, nodeTerms);
    return frame ? toNodeLocal(frame, world, frameTerms) : world;
  };
  const origin = map(0, 0);
  const u = map(1, 0);
  const v = map(0, 1);
  return {
    m00: u.x - origin.x, m10: u.y - origin.y,
    m01: v.x - origin.x, m11: v.y - origin.y,
    m02: origin.x, m12: origin.y,
  };
}

/** Compose native parent spaces once; descendants remain in document space. */
export function resolveFigmaTransforms(nodes) {
  const visiting = new Set();
  const resolve = node => {
    if (node.matrix) return node.matrix;
    if (visiting.has(node.key)) throw new Error("figma-parent-cycle");
    visiting.add(node.key);
    const parent = nodes.get(node.parentKey);
    if (parent && !["CANVAS", "DOCUMENT"].includes(parent.type)) resolve(parent);
    node.parentMatrix = parent?.coordinateOrigin ? parent.matrix : parent?.parentMatrix ?? IDENTITY;
    node.matrix = multiply(node.parentMatrix, figmaMatrix(node.raw.transform));
    node.x = node.matrix[4]; node.y = node.matrix[5];
    visiting.delete(node.key);
    return node.matrix;
  };
  for (const node of nodes.values()) resolve(node);
}

/** Convert an origin-based affine transform to the editor's centre pivot. */
export function applyFigmaGeometry(node, layer) {
  const [a, b, c, d, tx, ty] = node.matrix ?? figmaMatrix(node.raw.transform);
  if (a === 1 && b === 0 && c === 0 && d === 1) return layer;
  const offset = node.mappingOffset ?? { x: 0, y: 0 };
  const localX = layer.x - tx - offset.x;
  const localY = layer.y - ty - offset.y;
  const cx = localX + layer.width / 2, cy = localY + layer.height / 2;
  const scaleX = Math.hypot(a, b) || 1;
  const scaleY = (a * d - b * c) / scaleX;
  const width = layer.width * scaleX, height = layer.height * Math.abs(scaleY);
  // A negative determinant is a mirror: -1,0,0,1 is flipH, not a 180 turn.
  const mirror = a * d - b * c < 0;
  layer.x = a * cx + c * cy + tx + offset.x - width / 2;
  layer.y = b * cx + d * cy + ty + offset.y - height / 2;
  layer.width = width; layer.height = height;
  if (mirror) {
    // The same matrix as rotation+180 with flipH and the same shear: a
    // mirrored matrix is a flip, not a turned flipV.
    layer.flipH = true;
    const turned = Math.atan2(b, a) * 180 / Math.PI + 180;
    layer.rotation = turned > 180 ? turned - 360 : turned;
    layer.shear = scaleY ? Math.atan((a * c + b * d) / (scaleX * scaleY)) * 180 / Math.PI : 0;
  } else {
    layer.rotation = Math.atan2(b, a) * 180 / Math.PI;
    layer.shear = scaleY ? Math.atan((a * c + b * d) / (scaleX * scaleY)) * 180 / Math.PI : 0;
    if (scaleY < 0) layer.flipV = true;
  }
  return layer;
}

/**
 * Root bounds include rotated corners, keeping fit/labels in the same world.
 * Accumulated in a loop: spreading every point into Math.min overflows the
 * stack once a page has tens of thousands of top-level layers.
 */
export function figmaRootBounds(roots) {
  if (!roots.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const node of roots) {
    const [a, b, c, d, x, y] = node.matrix ?? figmaMatrix(node.raw.transform);
    include(x, y);
    include(a * node.w + x, b * node.w + y);
    include(a * node.w + c * node.h + x, b * node.w + d * node.h + y);
    include(c * node.h + x, d * node.h + y);
  }
  return { minX, minY, maxX, maxY };
}
