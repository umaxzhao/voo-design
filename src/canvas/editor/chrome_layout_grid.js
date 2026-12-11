/**
 * Stage chrome: draws every frame's enabled layout grid.
 *
 * Like rulers and guides this is view-only chrome — exports and raster
 * previews never receive it, and it is clipped to the frame that owns it.
 */

import { gridColour, layoutGridGeometry } from "./layout_grid.js";
import { isHiddenByGroup } from "./scene_model.js";

function nodeGridBox(node) {
  const width = Number(node?.width);
  const height = Number(node?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return {
    x: Number(node.x) || 0,
    y: Number(node.y) || 0,
    width,
    height,
  };
}

// A document can hold tens of thousands of layers while only a handful carry
// a layout grid. Cache the candidates per immutable node array and the
// geometry per node, so pan/zoom frames do not rescan or rebuild them.
const gridCandidates = new WeakMap();
const gridGeometry = new WeakMap();

function candidatesOf(nodes) {
  let cached = gridCandidates.get(nodes);
  if (!cached) {
    cached = nodes.filter((node) => node?.layoutGrid && node.layoutGrid.enabled !== false);
    gridCandidates.set(nodes, cached);
  }
  return cached;
}

function geometryOf(node, box) {
  const cached = gridGeometry.get(node);
  if (cached && cached.x === box.x && cached.y === box.y &&
      cached.width === box.width && cached.height === box.height &&
      cached.grid === node.layoutGrid) return cached.geometry;
  const geometry = layoutGridGeometry(box, node.layoutGrid);
  gridGeometry.set(node, { ...box, grid: node.layoutGrid, geometry });
  return geometry;
}

export function drawLayoutGrids(ctx, doc, viewport, { hiddenNodeId = null } = {}) {
  const nodes = doc?.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) return;
  const zoom = viewport?.zoom || 1;

  for (const node of candidatesOf(nodes)) {
    if (node.id === hiddenNodeId) continue;
    if (node.visible === false || isHiddenByGroup(doc, node)) continue;
    const box = nodeGridBox(node);
    if (!box) continue;
    const geometry = geometryOf(node, box);
    if (!geometry.bands.length && !geometry.lines.length) continue;

    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.width, box.height);
    ctx.clip();

    if (geometry.bands.length) {
      ctx.fillStyle = gridColour(geometry.colour, geometry.opacity);
      for (const band of geometry.bands) {
        ctx.fillRect(band.x, band.y, band.width, band.height);
      }
    }

    if (geometry.lines.length) {
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of geometry.lines) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.strokeStyle = gridColour(geometry.colour, 0.3);
      ctx.lineWidth = 1 / zoom;
      ctx.stroke();
    }
    ctx.restore();
  }
}
