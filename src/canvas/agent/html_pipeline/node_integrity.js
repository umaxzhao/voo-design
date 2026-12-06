// Live Figma/Figcraft-style geometry, bounds, vector & Auto Layout integrity
// validator run during CanvasStreamer placement before nodes hit the canvas.

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function isValidPathD(d) {
  if (typeof d !== 'string') return false;
  const trimmed = d.trim();
  if (!trimmed || trimmed.length < 3) return false;
  if (/NaN|Infinity|undefined/i.test(trimmed)) return false;
  return /^[Mm]/.test(trimmed);
}

/**
 * Validates and repairs every converted canvas node so elements stay cleanly
 * inside the artboard, have valid geometry/SVG paths, never clip text or
 * collide awkwardly with sibling image slots, and keep valid Auto Layout trees.
 */
export function validateAndRepairNodes(rawNodes, frame = {}) {
  const input = Array.isArray(rawNodes) ? rawNodes : [];
  const hasFrameBounds =
    isFiniteNum(frame?.width) && frame.width > 0 &&
    isFiniteNum(frame?.height) && frame.height > 0;
  const fx = isFiniteNum(frame?.x) ? frame.x : 0;
  const fy = isFiniteNum(frame?.y) ? frame.y : 0;
  const fw = hasFrameBounds ? frame.width : Infinity;
  const fh = hasFrameBounds ? frame.height : Infinity;
  const fRight = fx + fw;
  const fBottom = fy + fh;

  const stats = { total: input.length, repaired: 0, dropped: 0, autoLayoutFrames: 0 };
  const validKeys = new Set();
  const nodes = [];

  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || !raw.key) {
      stats.dropped += 1;
      continue;
    }
    const node = { ...raw };

    // 1. Finite geometry & non-degenerate dimensions (allow minimal test stubs that omit x/y/width/height)
    const hasCoords =
      node.x !== undefined || node.y !== undefined || node.width !== undefined || node.height !== undefined;
    if (hasCoords) {
      for (const prop of ['x', 'y', 'width', 'height']) {
        if (node[prop] !== undefined && !isFiniteNum(node[prop])) {
          stats.dropped += 1;
          node.__drop = true;
          break;
        }
      }
      if (node.__drop) continue;
      if (isFiniteNum(node.width) && isFiniteNum(node.height) && (node.width <= 0 || node.height <= 0)) {
        if (node.type === 'rect' && (node.width >= 1 || node.height >= 1)) {
          node.width = Math.max(1, node.width);
          node.height = Math.max(1, node.height);
          stats.repaired += 1;
        } else {
          stats.dropped += 1;
          continue;
        }
      }
    }

    // 2. Vector / SVG path integrity
    if (node.type === 'path' && !isValidPathD(node.d)) {
      stats.dropped += 1;
      continue;
    }

    // 3. Text integrity
    if (node.type === 'text') {
      if (node.text !== undefined) {
        const text = String(node.text).trim();
        if (!text) {
          stats.dropped += 1;
          continue;
        }
        node.text = text;
      }
      if (node.fontSize !== undefined) {
        const fontSize = isFiniteNum(node.fontSize) && node.fontSize >= 8 ? node.fontSize : 14;
        if (fontSize !== node.fontSize) {
          node.fontSize = fontSize;
          stats.repaired += 1;
        }
        const minHeight = Math.ceil(fontSize * 1.15);
        if (isFiniteNum(node.height) && node.height < minHeight) {
          node.height = minHeight;
          stats.repaired += 1;
        }
      }
    }

    // 4. Canvas bounds containment (pull/clamp overflowing elements cleanly inside artboard)
    if (hasFrameBounds && isFiniteNum(node.x) && isFiniteNum(node.y) && isFiniteNum(node.width) && isFiniteNum(node.height)) {
      let clamped = false;
      const isFullBleedBg = node.key === 'body' || (node.width >= fw - 2 && node.height >= fh - 2);
      if (isFullBleedBg) {
        if (node.x !== fx || node.y !== fy || node.width !== fw || node.height !== fh) {
          node.x = fx;
          node.y = fy;
          node.width = fw;
          node.height = fh;
          clamped = true;
        }
      } else {
        // Clamp negative origin back inside artboard
        if (node.x < fx) {
          const overflowLeft = fx - node.x;
          node.x = fx;
          if (node.type !== 'text') node.width = Math.max(1, node.width - overflowLeft);
          clamped = true;
        }
        if (node.y < fy) {
          const overflowTop = fy - node.y;
          node.y = fy;
          if (node.type !== 'text') node.height = Math.max(1, node.height - overflowTop);
          clamped = true;
        }
        // If element starts completely outside the right/bottom edge, pull it inside
        if (node.x >= fRight) {
          node.x = Math.max(fx, fRight - Math.min(node.width, fw));
          clamped = true;
        }
        if (node.y >= fBottom) {
          node.y = Math.max(fy, fBottom - Math.min(node.height, fh));
          clamped = true;
        }
        // Clamp right/bottom overflow
        if (node.x + node.width > fRight) {
          const maxW = Math.max(1, fRight - node.x);
          node.width = maxW;
          if (node.type === 'text') node.boxWidth = Math.max(32, maxW);
          clamped = true;
        }
        if (node.y + node.height > fBottom) {
          node.height = Math.max(1, fBottom - node.y);
          clamped = true;
        }
      }
      if (clamped) stats.repaired += 1;
    }

    // 5. Auto Layout sanitization
    if (node.autoLayout && typeof node.autoLayout === 'object') {
      stats.autoLayoutFrames += 1;
      const pad = node.autoLayout.padding || {};
      node.autoLayout = {
        ...node.autoLayout,
        direction: node.autoLayout.direction === 'horizontal' ? 'horizontal' : 'vertical',
        gap: Math.max(0, isFiniteNum(node.autoLayout.gap) ? node.autoLayout.gap : 0),
        crossGap: Math.max(0, isFiniteNum(node.autoLayout.crossGap) ? node.autoLayout.crossGap : 0),
        padding: {
          top: Math.max(0, isFiniteNum(pad.top) ? pad.top : 0),
          right: Math.max(0, isFiniteNum(pad.right) ? pad.right : 0),
          bottom: Math.max(0, isFiniteNum(pad.bottom) ? pad.bottom : 0),
          left: Math.max(0, isFiniteNum(pad.left) ? pad.left : 0),
        },
      };
    }

    validKeys.add(node.key);
    nodes.push(node);
  }

  // 6. Parent key integrity: re-attach orphaned children safely to root frame
  for (const node of nodes) {
    if (node.parentKey && !validKeys.has(node.parentKey)) {
      node.parentKey = undefined;
      stats.repaired += 1;
    }
  }

  // 7. Accidental vertical text-vs-image edge collision guard (e.g. headline clipped by top of hero photo)
  const imageSlots = nodes.filter((n) => n.imagePrompt || n.type === 'image');
  if (imageSlots.length > 0) {
    for (const node of nodes) {
      if (node.type !== 'text' || node.layoutPosition === 'absolute') continue;
      for (const img of imageSlots) {
        if (node.parentKey === img.key) continue;
        const horizOverlap = Math.min(node.x + node.width, img.x + img.width) - Math.max(node.x, img.x);
        if (horizOverlap <= 8) continue;
        const textBottom = node.y + node.height;
        const intrusion = textBottom - img.y;
        // Only nudge slight accidental top-edge collisions (2px .. 45% of text height)
        if (intrusion > 2 && intrusion < node.height * 0.45 && node.y < img.y) {
          const nextY = Math.max(fy, img.y - node.height - 6);
          if (nextY < node.y) {
            node.y = nextY;
            stats.repaired += 1;
          }
        }
      }
    }
  }

  return { nodes, stats };
}
