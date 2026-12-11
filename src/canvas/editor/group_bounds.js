import { nodeAABB } from "./scene_geometry.js";

/** Union of a selection's real geometry, never a stale stored box. */
export function groupBounds(nodes) {
  const boxes = (nodes ?? [])
    .map((node) => nodeAABB(node))
    .filter((box) => box && [box.x, box.y, box.width, box.height].every(Number.isFinite));
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
