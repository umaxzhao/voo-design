import { rotateCursorForAngle } from "./cursor_assets.js";
import { transformTerms } from "./scene_geometry_transform.js";

const CORNER_ANGLE = { ne: 0, se: 90, sw: 180, nw: 270, n: -45, s: 135 };

/** Artwork flips exchange physical corners; the cursor itself stays unmirrored. */
export function visualHandle(handle, node) {
  if (!node?.flipH && !node?.flipV) return handle;
  const transform = transformTerms(node);
  let result = handle;
  if (transform?.sx === -1) result = result.replace(/[ew]/, side => side === "e" ? "w" : "e");
  if (transform?.sy === -1) result = result.replace(/[ns]/, side => side === "n" ? "s" : "n");
  return result;
}

export function rotationCursorForHandle(handle, rotation = 0) {
  return rotateCursorForAngle(CORNER_ANGLE[handle] + rotation);
}
