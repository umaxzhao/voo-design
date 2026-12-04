/**
 * Figma-style Cmd/Ctrl + drag edge/corner crop for selected image nodes.
 *
 * Keeps image pixels pinned in world space while moving the dragged edges,
 * supporting both cropping inward and uncropping outward up to the full
 * source bitmap bounds (including rotated and sheared images).
 */

import { edgesOfHandle, MIN_NODE_SIZE } from "./scene_geometry_handles.js";
import { toNodeLocalDelta } from "./scene_geometry_transform.js";
import { normalizeImageCrop, normalizeStoredImageCrop } from "./image_layer_crop.js";

const FULL_SOURCE_EPSILON = 1e-3;

/**
 * Hit-test the four side edges (`w`, `e`, `n`, `s`) of an image node in local
 * coordinates. Corners are checked separately before calling this helper.
 */
export function imageEdgeHandleAtLocal(node, localPoint, tolerance) {
  if (!node || !localPoint || !(tolerance > 0)) return null;
  const width = Number(node.width) || 0;
  const height = Number(node.height) || 0;
  if (width <= 0 || height <= 0) return null;

  const nearX = localPoint.x >= -tolerance && localPoint.x <= width + tolerance;
  const nearY = localPoint.y >= -tolerance && localPoint.y <= height + tolerance;
  const candidates = [];
  if (nearY) {
    candidates.push({ handle: "w", distance: Math.abs(localPoint.x) });
    candidates.push({ handle: "e", distance: Math.abs(localPoint.x - width) });
  }
  if (nearX) {
    candidates.push({ handle: "n", distance: Math.abs(localPoint.y) });
    candidates.push({ handle: "s", distance: Math.abs(localPoint.y - height) });
  }
  const best = candidates
    .filter((entry) => entry.distance <= tolerance)
    .sort((a, b) => a.distance - b.distance)[0];
  return best?.handle ?? null;
}

/**
 * Capture the immutable start state of an image node before a resize/crop drag.
 */
export function captureImageCropOrigin(node, bitmap) {
  if (!node || node.kind !== "image" || !bitmap) return null;
  const sourceWidth = bitmap.naturalWidth ?? bitmap.width ?? 0;
  const sourceHeight = bitmap.naturalHeight ?? bitmap.height ?? 0;
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) return null;
  if (!(node.width > 0) || !(node.height > 0)) return null;
  const crop = normalizeImageCrop(node, sourceWidth, sourceHeight);
  if (!(crop.width > 0) || !(crop.height > 0)) return null;
  return {
    sourceWidth,
    sourceHeight,
    crop,
    originalCrop: normalizeStoredImageCrop(node.crop) ?? undefined,
    node: {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      rotation: node.rotation ?? 0,
      shear: node.shear ?? 0,
    },
  };
}

/**
 * Compute `{ x, y, width, height, crop }` for a Cmd/Ctrl edge or corner crop
 * drag while keeping every visible pixel stationary in document space.
 */
export function computeImageEdgeCropPatch({
  origin,
  handle,
  delta,
  fromCentre = false,
  minSize = MIN_NODE_SIZE,
}) {
  if (!origin || !handle) return null;
  const { node: initial, crop: initialCrop, sourceWidth, sourceHeight } = origin;
  const edges = edgesOfHandle(handle);
  if (!edges.left && !edges.right && !edges.top && !edges.bottom) return null;

  const scaleX = initial.width / initialCrop.width;
  const scaleY = initial.height / initialCrop.height;
  if (!(scaleX > 0) || !(scaleY > 0)) return null;

  const localDelta = toNodeLocalDelta(initial, delta ?? { x: 0, y: 0 });
  const fullMinX = -initialCrop.x * scaleX;
  const fullMaxX = (sourceWidth - initialCrop.x) * scaleX;
  const fullMinY = -initialCrop.y * scaleY;
  const fullMaxY = (sourceHeight - initialCrop.y) * scaleY;
  const minW = Math.min(minSize, initial.width, fullMaxX - fullMinX);
  const minH = Math.min(minSize, initial.height, fullMaxY - fullMinY);

  let left = 0;
  let right = initial.width;
  let top = 0;
  let bottom = initial.height;

  if (edges.left) {
    left = Math.max(fullMinX, Math.min(right - minW, localDelta.x));
    if (fromCentre) {
      const mirroredRight = initial.width - left;
      right = Math.min(fullMaxX, Math.max(left + minW, mirroredRight));
    }
  } else if (edges.right) {
    right = Math.min(fullMaxX, Math.max(left + minW, initial.width + localDelta.x));
    if (fromCentre) {
      const mirroredLeft = initial.width - right;
      left = Math.max(fullMinX, Math.min(right - minW, mirroredLeft));
    }
  }

  if (edges.top) {
    top = Math.max(fullMinY, Math.min(bottom - minH, localDelta.y));
    if (fromCentre) {
      const mirroredBottom = initial.height - top;
      bottom = Math.min(fullMaxY, Math.max(top + minH, mirroredBottom));
    }
  } else if (edges.bottom) {
    bottom = Math.min(fullMaxY, Math.max(top + minH, initial.height + localDelta.y));
    if (fromCentre) {
      const mirroredTop = initial.height - bottom;
      top = Math.max(fullMinY, Math.min(bottom - minH, mirroredTop));
    }
  }

  const nextWidth = Math.max(minW, right - left);
  const nextHeight = Math.max(minH, bottom - top);

  const cropX = Math.max(0, Math.min(sourceWidth, initialCrop.x + left / scaleX));
  const cropY = Math.max(0, Math.min(sourceHeight, initialCrop.y + top / scaleY));
  const cropW = Math.max(1e-3, Math.min(sourceWidth - cropX, nextWidth / scaleX));
  const cropH = Math.max(1e-3, Math.min(sourceHeight - cropY, nextHeight / scaleY));

  const isFullSource =
    cropX <= FULL_SOURCE_EPSILON &&
    cropY <= FULL_SOURCE_EPSILON &&
    Math.abs(cropW - sourceWidth) <= FULL_SOURCE_EPSILON &&
    Math.abs(cropH - sourceHeight) <= FULL_SOURCE_EPSILON;

  // Preserve world-space position of stationary pixels under rotation and shear.
  const localCenterDx = (left + right) / 2 - initial.width / 2;
  const localCenterDy = (top + bottom) / 2 - initial.height / 2;
  const rad = ((initial.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tan = Math.tan(((initial.shear ?? 0) * Math.PI) / 180);
  const shearedDx = localCenterDx + tan * localCenterDy;
  const worldCenterDx = shearedDx * cos - localCenterDy * sin;
  const worldCenterDy = shearedDx * sin + localCenterDy * cos;

  const nextX = initial.x + initial.width / 2 + worldCenterDx - nextWidth / 2;
  const nextY = initial.y + initial.height / 2 + worldCenterDy - nextHeight / 2;

  return {
    x: nextX,
    y: nextY,
    width: nextWidth,
    height: nextHeight,
    crop: isFullSource
      ? undefined
      : { x: cropX, y: cropY, width: cropW, height: cropH },
  };
}
