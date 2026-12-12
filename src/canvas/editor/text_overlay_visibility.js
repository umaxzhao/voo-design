/**
 * Geometry for keeping the text-editing overlay inside the visual viewport
 * while an on-screen keyboard is open.
 *
 * The layout viewport does not shrink on most mobile browsers when the
 * keyboard appears; only `window.visualViewport` does. The textarea is placed
 * at the text node's canvas position, which can sit behind the keyboard, so we
 * shift it up by the overlap (never past the top of the visible area).
 */

/**
 * @param {{ top: number, bottom: number, visibleTop: number, visibleBottom: number, margin?: number }} input
 *   The textarea box and the visual viewport, all in layout-viewport pixels.
 * @returns {number} Pixels to move the textarea up; 0 when it already fits.
 */
export function textOverlayShift({ top, bottom, visibleTop, visibleBottom, margin = 8 } = {}) {
  if (![top, bottom, visibleTop, visibleBottom].every(Number.isFinite)) return 0;
  const roomAbove = Math.max(0, top - visibleTop - margin);
  const hiddenBelow = Math.max(0, bottom + margin - visibleBottom);
  return Math.min(roomAbove, hiddenBelow);
}

/** The visible height left for the textarea, floored to one line. */
export function textOverlayMaxHeight({ visibleTop, visibleBottom, lineHeight, margin = 8 }) {
  const available = visibleBottom - visibleTop - margin * 2;
  if (!Number.isFinite(available) || available <= 0) return null;
  return Math.max(lineHeight, available);
}
