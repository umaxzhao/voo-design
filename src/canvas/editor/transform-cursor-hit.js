import { handlePoints, handleAtPoint, nodesBounds } from "./scene_geometry.js";
import { unrotatePointAroundCenterRad } from "./box_transform_math.js";
import { HANDLE_GRAB_RADIUS, ROTATION_CORNER_RADIUS } from "./render_canvas_base.js";

/** Return the nearest corner in the outer rotation band, including on narrow boxes. */
const CORNER_HANDLES = new Set(["nw", "ne", "se", "sw"]);

/** Return the nearest corner in the outer rotation band, including on narrow boxes. */
export function rotationCornerAt(corners, point, inner, outer) {
  let nearest = null, best = Infinity;
  for (const corner of corners) {
    if (!CORNER_HANDLES.has(corner.handle)) continue;
    const distance = Math.hypot(point.x - corner.x, point.y - corner.y);
    if (distance > inner && distance <= outer && distance < best) {
      nearest = corner.handle;
      best = distance;
    }
  }
  return nearest;
}

export function pixelTransformTarget({ rect, rotation = 0 }, point, zoom) {
  const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
  const local = unrotatePointAroundCenterRad(point, { x: cx, y: cy }, rotation);
  const tol = HANDLE_GRAB_RADIUS / zoom;
  const resize = handleAtPoint(rect, local, tol);
  if (resize) return { action: "resize", handle: resize };
  const grip = Math.abs(local.x - cx) <= tol * 3 && local.y <= rect.y && local.y >= rect.y - 50 / zoom;
  const rotate = grip ? "n" : rotationCornerAt(handlePoints(rect), local, tol, tol * 3.5);
  if (rotate) return { action: "rotate", handle: rotate };
  if (local.x >= rect.x - tol && local.x <= rect.x + rect.width + tol &&
      local.y >= rect.y - tol && local.y <= rect.y + rect.height + tol) return { action: "move" };
  return null;
}

export function multiTransformTarget(api, nodes, point, { routeToStage = false } = {}) {
  const rect = nodesBounds(nodes);
  if (!rect) return null;
  const zoom = api.getViewport?.()?.zoom || 1;
  const resize = handleAtPoint(rect, point, HANDLE_GRAB_RADIUS / zoom);
  if (resize) return { action: "resize", handle: resize, rect };
  const margin = 3 / zoom;
  if (point.x >= rect.x - margin && point.x <= rect.x + rect.width + margin &&
      point.y >= rect.y - margin && point.y <= rect.y + rect.height + margin) return null;
  const rotate = rotationCornerAt(handlePoints(rect), point, (HANDLE_GRAB_RADIUS + 2) / zoom, ROTATION_CORNER_RADIUS / zoom);
  if (!rotate) return null;
  const body = api.nodeAtPoint?.(point);
  // The stage routes presses over a backdrop to this editor, where an actual
  // rotation drag still requires empty space outside the combined bounds.
  if (body && !routeToStage) return null;
  if (body && !nodes.some(node => node.id === body.id || node.parentId === body.id)) {
    const order = api.getDocument?.()?.nodes ?? [];
    const bodyIndex = order.findIndex(node => node.id === body.id);
    if (nodes.every(node => order.findIndex(item => item.id === node.id) < bodyIndex)) return null;
  }
  return { action: "rotate", handle: rotate, rect };
}
