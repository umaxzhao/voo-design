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
function hexLuminance(hex) {
  if (typeof hex !== 'string' || !/^#[\da-f]{6}$/i.test(hex)) return null;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(l1, l2) {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function isDarkGradientScrim(fill) {
  if (typeof fill !== 'string' || !/^(linear|radial)-gradient\(/i.test(fill)) return false;
  const stops = fill.match(/#[\da-f]{6,8}/gi) || [];
  if (!stops.length) return false;
  let darkVisibleStops = 0;
  for (const stop of stops) {
    const hex6 = stop.slice(0, 7);
    const alpha = stop.length === 9 ? parseInt(stop.slice(7, 9), 16) / 255 : 1;
    const lum = hexLuminance(hex6);
    if (lum != null && lum < 0.12 && alpha >= 0.35) darkVisibleStops += 1;
  }
  return darkVisibleStops > 0;
}

function coversRect(container, target, minRatio = 0.7) {
  if (!isFiniteNum(container?.x) || !isFiniteNum(container?.y) || !isFiniteNum(container?.width) || !isFiniteNum(container?.height)) return false;
  if (!isFiniteNum(target?.x) || !isFiniteNum(target?.y) || !isFiniteNum(target?.width) || !isFiniteNum(target?.height)) return false;
  const ix = Math.max(0, Math.min(container.x + container.width, target.x + target.width) - Math.max(container.x, target.x));
  const iy = Math.max(0, Math.min(container.y + container.height, target.y + target.height) - Math.max(container.y, target.y));
  const targetArea = Math.max(1, target.width * target.height);
  return (ix * iy) / targetArea >= minRatio;
}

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
        // Single-line Canvas2D overhang/tracking slack: prevents last-letter clipping on tracked uppercase logos & bold labels
        if ((!isFiniteNum(node.boxWidth) || node.boxWidth === 0) && isFiniteNum(node.width) && node.text) {
          const tracking = Math.max(0, Number(node.letterSpacing) || 0);
          const extraW = Math.ceil(Math.max(4, fontSize * 0.08 + tracking * Math.max(1, String(node.text).length) * 0.25));
          if (!hasFrameBounds || (isFiniteNum(node.x) && node.width + extraW <= fw - 8)) {
            node.width += extraW;
          }
        }
        // Single-line text with explicit boxWidth (e.g. centered subtitles, footer links, pill button labels):
        // Canvas2D/Skia glyphs often render 5-8% wider than headless DOM measurements; pad boxWidth so text never clips.
        if (isFiniteNum(node.boxWidth) && node.boxWidth > 0 && isFiniteNum(node.height) && node.height < fontSize * 1.9) {
          const slackW = Math.ceil(Math.max(12, node.boxWidth * 0.08));
          const maxAllowedW = hasFrameBounds ? Math.max(node.boxWidth, fw - 16) : Infinity;
          const nextBoxW = Math.min(maxAllowedW, node.boxWidth + slackW);
          const delta = nextBoxW - node.boxWidth;
          if (delta > 0) {
            if (node.align === 'center' && isFiniteNum(node.x)) {
              node.x = Math.max(fx + 4, node.x - delta / 2);
            }
            if (hasFrameBounds && isFiniteNum(node.x) && node.x + nextBoxW > fRight - 4) {
              node.x = Math.max(fx + 4, fRight - nextBoxW - 4);
            }
            node.boxWidth = nextBoxW;
            if (isFiniteNum(node.width)) node.width = Math.max(node.width, nextBoxW);
          }
        }
        // Multiline Canvas2D safety margin: prevent last-line descender clipping and extra wrap lines
        if (isFiniteNum(node.boxWidth) && node.boxWidth > 0 && isFiniteNum(node.height) && node.height >= fontSize * 1.9) {
          const slackW = Math.ceil(Math.max(8, node.boxWidth * 0.04));
          const slackH = Math.ceil(fontSize * 0.35);
          if (!hasFrameBounds || (isFiniteNum(node.x) && node.x + node.boxWidth + slackW <= fRight)) {
            node.boxWidth += slackW;
            if (isFiniteNum(node.width)) node.width = Math.max(node.width, node.boxWidth);
          }
          if (!hasFrameBounds || (isFiniteNum(node.y) && node.y + node.height + slackH <= fBottom)) {
            node.height += slackH;
          }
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
        // Clamp right/bottom overflow — for single-line text, shift left before shrinking so right-edge labels never clip
        if (node.x + node.width > fRight) {
          if (node.type === 'text' && !node.boxWidth && node.width <= fw - 8) {
            node.x = Math.max(fx, fRight - node.width - 4);
          } else {
            const maxW = Math.max(1, fRight - node.x);
            node.width = maxW;
            if (node.type === 'text') node.boxWidth = Math.max(32, maxW);
          }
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

  // 8. Invisible same-color & dark-scrim text contrast rescue (e.g. dark text accidentally on dark container or dark photo scrim)
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const hasFullBleedDarkScrim = nodes.some((n) => isDarkGradientScrim(n.fill) && hasFrameBounds && n.width >= fw * 0.7 && n.height >= fh * 0.5);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.type !== 'text') continue;
    const textLum = hexLuminance(node.fill);
    if (textLum == null) continue;
    let cur = node.parentKey ? byKey.get(node.parentKey) : null;
    let bgLum = null;
    while (cur) {
      if ((cur.fillOpacity ?? 1) >= 0.75) {
        const lum = hexLuminance(cur.fill);
        if (lum != null) { bgLum = lum; break; }
      }
      if (isDarkGradientScrim(cur.fill)) { bgLum = 0.015; break; }
      cur = cur.parentKey ? byKey.get(cur.parentKey) : null;
    }
    // If ancestors were transparent, inspect the top-most painted surface directly behind this text node.
    if (bgLum == null) {
      for (let j = i - 1; j >= 0; j--) {
        const behind = nodes[j];
        if (behind.type === 'text' || !coversRect(behind, node)) continue;
        if ((behind.fillOpacity ?? 1) >= 0.75) {
          const lum = hexLuminance(behind.fill);
          if (lum != null) { bgLum = lum; break; }
        }
        if (isDarkGradientScrim(behind.fill)) { bgLum = 0.015; break; }
        if ((behind.imagePrompt || behind.type === 'image') && hasFullBleedDarkScrim && textLum < 0.04) {
          bgLum = 0.015;
          break;
        }
      }
    }
    if (bgLum != null && contrastRatio(textLum, bgLum) < 1.8) {
      node.fill = bgLum < 0.35 ? '#F5F5F5' : '#111111';
      node.fillOpacity = 1;
      stats.repaired += 1;
    }
  }

  return { nodes, stats };
}
