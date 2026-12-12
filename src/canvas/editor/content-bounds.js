/**
 * World bounds of the artwork actually shown on a page.
 *
 * Zoom-to-fit used to frame the page rectangle (`doc.width`/`doc.height`).
 * On an unbounded canvas that rectangle is only the import's outer envelope:
 * it keeps growing as layers move, it counts hidden and empty leftovers, and
 * it says nothing about where the visible drawing sits. Fitting this box
 * instead makes Shift+1 frame the artwork the way Figma does.
 */

import { isHiddenByGroup } from "./scene_model_groups.js";
import { combinedBounds, nodeAABB } from "./scene_geometry_bounds.js";
import { effectivePage } from "./scene_model_geometry.js";

/**
 * Union of the AABBs of every visible, non-empty node.
 *
 * Nodes outside the page rectangle still count: the canvas is unbounded, and
 * artwork parked beside the page is still artwork the user expects to see.
 * Hidden nodes (own flag or a hidden ancestor group) and zero-area nodes do
 * not: they paint nothing, so letting them stretch the box would shrink the
 * drawing for no reason.
 *
 * @returns {{x:number,y:number,width:number,height:number}|null} null when
 *   nothing visible is on the page.
 */
export function documentContentBounds(doc) {
  const nodes = doc?.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) return null;

  const boxes = [];
  for (const node of nodes) {
    if (!node || node.visible === false) continue;
    if (isHiddenByGroup(doc, node)) continue;

    const box = nodeAABB(node);
    if (!(box.width > 0 || box.height > 0)) continue;
    if (
      !Number.isFinite(box.x) ||
      !Number.isFinite(box.y) ||
      !Number.isFinite(box.width) ||
      !Number.isFinite(box.height)
    ) {
      continue;
    }
    boxes.push(box);
  }
  return combinedBounds(boxes);
}

/**
 * The box a fit should frame for one document.
 *
 * A cropped document frames its crop rect (that is the visible sheet), and a
 * bounded page keeps its page edge. An uncropped canvas root frames its
 * artwork, falling back to the page while the canvas is still empty.
 */
export function documentFitBounds(doc) {
  if (!doc) return null;
  const page = effectivePage(doc);
  const content = doc.isCanvasRoot && !doc.crop ? documentContentBounds(doc) : null;
  return content ?? page;
}

/**
 * World box covering a row of artboards, measured by what each one shows.
 *
 * Layouts place each page's origin on the shared canvas, so a document's
 * content box is offset by its layout. Pages whose engine is not ready yet
 * fall back to their layout box.
 */
export function artboardContentBounds(layouts, getDoc) {
  let box = null;
  for (const layout of layouts) {
    const bounds = documentFitBounds(getDoc?.(layout.nodeId));
    const rect = bounds
      ? { x: layout.x + bounds.x, y: layout.y + bounds.y, width: bounds.width, height: bounds.height }
      : { x: layout.x, y: layout.y, width: layout.width, height: layout.height };
    box = box ? combinedBounds([box, rect]) : rect;
  }
  return box;
}
