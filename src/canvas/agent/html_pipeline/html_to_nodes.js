import { parseSvgPath } from '../../editor/editor_svg_parse.js';
const number = (s, fallback = 0) => Number.parseFloat(s) || fallback;
// Canvas validates CSS Color 4 values in the rendering document. Two sentinels
// distinguish a rejected assignment from a valid colour equal to either sentinel.
function colorParser(doc) {
  let ctx;
  try { ctx = doc.createElement?.('canvas').getContext?.('2d'); } catch { /* fake DOM */ }
  return function parse(value) {
    if (!value || /^none$/i.test(value)) return null;
    if (/^transparent$/i.test(value)) return { color: '#000000', alpha: 0 };
    let s = value.trim();
    if (ctx) {
      ctx.fillStyle = '#010203'; ctx.fillStyle = s; const a = ctx.fillStyle;
      ctx.fillStyle = '#040506'; ctx.fillStyle = s;
      if (a !== ctx.fillStyle) return null;
      s = a;
    }
    let rgb, alpha = 1;
    if (/^#[\da-f]{3,4}$/i.test(s)) s = '#' + [...s.slice(1)].map(c => c + c).join('');
    if (/^#[\da-f]{6}([\da-f]{2})?$/i.test(s)) {
      rgb = [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
      if (s.length === 9) alpha = parseInt(s.slice(7), 16) / 255;
    } else {
      const m = s.match(/^rgba?\((.*)\)$/i);
      if (m) {
        const parts = m[1].trim().split(/[\s,/]+/);
        if (parts.length < 3 || parts.length > 4 || parts.some(p => !/^[+-]?(?:\d*\.)?\d+%?$/.test(p))) return null;
        rgb = parts.slice(0, 3).map(p => number(p) * (p.endsWith('%') ? 2.55 : 1));
        if (parts[3]) alpha = number(parts[3]) / (parts[3].endsWith('%') ? 100 : 1);
      } else if (/^hsla?\(/i.test(s)) {
        const parts = s.slice(s.indexOf('(') + 1, -1).trim().split(/[\s,/]+/);
        if (parts.length < 3 || parts.length > 4 || !/^[+-]?(?:\d*\.)?\d+(?:deg|rad|grad|turn)?$/.test(parts[0]) || !parts.slice(1, 3).every(p => /^[+-]?(?:\d*\.)?\d+%$/.test(p)) || (parts[3] && !/^[+-]?(?:\d*\.)?\d+%?$/.test(parts[3]))) return null;
        const hue = number(parts[0]) * (parts[0].endsWith('turn') ? 360 : parts[0].endsWith('grad') ? 0.9 : parts[0].endsWith('rad') ? 180 / Math.PI : 1);
        const h = ((hue % 360) + 360) % 360 / 60, sat = number(parts[1]) / 100, l = number(parts[2]) / 100;
        const c = (1 - Math.abs(2 * l - 1)) * sat, x = c * (1 - Math.abs(h % 2 - 1)), m = l - c / 2;
        rgb = [[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][Math.floor(h)].map(v => (v + m) * 255);
        if (parts[3]) alpha = number(parts[3]) / (parts[3].endsWith('%') ? 100 : 1);
      } else {
        if (ctx?.getImageData) {
          try {
            ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
            return parse(`rgba(${r},${g},${b},${a / 255})`);
          } catch { return null; }
        }
        const named = { black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000' };
        if (named[s.toLowerCase()]) return parse(named[s.toLowerCase()]);
        return null;
      }
    }
    if (!rgb.every(Number.isFinite) || !Number.isFinite(alpha) || alpha < 0) return null;
    return { color: '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join(''), alpha: Math.min(1, alpha) };
  };
}
function splitStops(s) {
  let depth = 0, start = 0; const parts = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    if (s[i] === ')') depth--;
    if (s[i] === ',' && !depth) { parts.push(s.slice(start, i).trim()); start = i + 1; }
  }
  return [...parts, s.slice(start).trim()];
}
function gradientPaint(value, parse) {
  if (!/^(linear|radial)-gradient\(/i.test(value || '') || !value.endsWith(')')) return null;
  const parts = splitStops(value.slice(value.indexOf('(') + 1, -1));
  let count = 0;
  const normalized = parts.map((part, i) => {
    const m = part.match(/^(.*?)(\s+-?[\d.]+%?(?:\s+-?[\d.]+%?)?)?$/);
    const color = parse(m[1]);
    if (color || m[1] === 'transparent') {
      count++;
      return `${color?.color || '#000000'}${Math.round((color?.alpha || 0) * 255).toString(16).padStart(2, '0')}${m[2] || ''}`;
    }
    return i === 0 && /^(to |[-\d.]+(?:deg|turn|rad)|circle|ellipse|at )/.test(part) ? part : null;
  });
  return count >= 2 && normalized.every(Boolean) ? value.slice(0, value.indexOf('(') + 1) + normalized.join(', ') + ')' : null;
}
export function parseCssRotation(transform) {
  const raw = String(transform || '').trim();
  if (!raw || raw === 'none') return 0;
  const mat = raw.match(/^matrix\(\s*([-\d.e+]+)\s*,\s*([-\d.e+]+)/i);
  if (mat) {
    const a = Number.parseFloat(mat[1]);
    const b = Number.parseFloat(mat[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      const deg = Math.round((Math.atan2(b, a) * 180 / Math.PI) * 100) / 100;
      return Math.abs(deg) >= 0.5 ? deg : 0;
    }
  }
  const rot = raw.match(/rotate\(\s*(-?[\d.]+)deg\s*\)/i);
  if (rot) {
    const deg = Number.parseFloat(rot[1]);
    return Number.isFinite(deg) && Math.abs(deg) >= 0.5 ? deg : 0;
  }
  return 0;
}

export function elementKey(el) {
  if (el.dataset?.vooSrc) return el.dataset.vooSrc;
  if (el.dataset?.vooId) return el.dataset.vooId;
  return el.parentElement ? `${elementKey(el.parentElement)}/${el.tagName.toLowerCase()}:${Array.from(el.parentElement.children).indexOf(el)}` : el.tagName.toLowerCase();
}
export function htmlToNodes(doc, frame = {}) {
  const nodes = [], view = doc.defaultView, parseColor = colorParser(doc);
  function walk(el, inheritedOpacity = 1, parentKey) {
    if (['SCRIPT', 'STYLE', 'META', 'LINK', 'HEAD'].includes(el.tagName)) return;
    const css = view.getComputedStyle(el), r = el.getBoundingClientRect();
    if (css.display === 'none' || css.visibility === 'hidden' || Number.parseFloat(css.opacity) === 0) return;
    const key = elementKey(el), base = { htmlSource: { id: el.dataset?.vooSrc || key, selector: `[data-voo-src=${JSON.stringify(el.dataset?.vooSrc || key)}]` }, name: el.getAttribute('aria-label') || el.dataset?.vooId || el.tagName.toLowerCase(), x: Math.round(r.x + (frame.x || 0)), y: Math.round(r.y + (frame.y || 0)), width: Math.ceil(r.width), height: Math.ceil(r.height), opacity: inheritedOpacity * ( css.opacity === '' ? 1 : Math.max(0, Math.min(1, Number(css.opacity || 1)))) };
    const isFlexOrGrid = /^(inline-)?(flex|grid)$/.test(css.display);
    // Also promote stacked multi-child block containers (non-body) into native vertical Auto Layout frames.
    const elementChildren = Array.from(el.children || []).filter((c) => {
      if (['SCRIPT', 'STYLE', 'META', 'LINK', 'HEAD'].includes(c.tagName)) return false;
      const cCss = view.getComputedStyle(c);
      if (cCss.display === 'none' || cCss.visibility === 'hidden' || Number.parseFloat(cCss.opacity) === 0) return false;
      if (['absolute', 'fixed'].includes(cCss.position)) return false;
      const cr = c.getBoundingClientRect?.();
      return Boolean(cr && cr.width > 0 && cr.height > 0);
    });
    let inferredVerticalBlock = false;
    let inferredBlockGap = 0;
    let inferredAutoLayoutSafe = false;
    if (!isFlexOrGrid && css.display === 'block' && elementChildren.length >= 2) {
      const rects = elementChildren.map((c) => c.getBoundingClientRect());
      let stacked = true;
      const gaps = [];
      for (let i = 1; i < rects.length; i++) {
        const g = rects[i].y - (rects[i - 1].y + rects[i - 1].height);
        if (g < -2) { stacked = false; break; }
        gaps.push(Math.max(0, Math.round(g)));
      }
      if (stacked) {
        inferredVerticalBlock = el !== doc.body;
        inferredBlockGap = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0;
        const innerLeft = r.x + number(css.borderLeftWidth) + number(css.paddingLeft);
        const uniformGaps = gaps.length === 0 || (Math.max(...gaps) - Math.min(...gaps) <= 4);
        const leftAligned = rects.every((cr) => Math.abs(cr.x - innerLeft) <= 2);
        inferredAutoLayoutSafe = uniformGaps && leftAligned;
      }
    }
    const overlay = ['absolute', 'fixed'].includes(css.position);
    const hasAbsoluteChildren = Array.from(el.children || []).some((c) => {
      if (['SCRIPT', 'STYLE', 'META', 'LINK', 'HEAD'].includes(c.tagName)) return false;
      return ['absolute', 'fixed'].includes(view.getComputedStyle(c).position);
    });
    // Only pin height when an element anchors absolute overlays (e.g. full-bleed photo hero + scrim).
    // Regular Auto Layout <section>/<header>/<footer>/<main> blocks hug content naturally so vertical flow never clips!
    const isFixedHeightSection =
      el !== doc.body &&
      r.height > 0 &&
      hasAbsoluteChildren;
    const isActionEl = ['BUTTON', 'A'].includes(el.tagName);
    const classStr = typeof el.className === 'string' ? el.className : '';
    // w-full is a used width of 100% of the parent, even when the computed width is px.
    const hasFullWidthClass = el !== doc.body && /(?:^|\s)w-full(?:\s|$)/.test(classStr);
    const hasExplicitBoxWidth =
      !isActionEl &&
      el !== doc.body &&
      el.tagName !== 'SPAN' &&
      r.width > 0 &&
      (/(?:^|\s)(?:w-(?:\d+(?:\.\d+)?|\d+\/\d+|\[[^\]]+\])|basis-(?:\d+(?:\.\d+)?|\d+\/\d+|\[[^\]]+\]))(?:\s|$)/.test(classStr) ||
        Boolean(el.style?.width && !/^(?:auto|100%|fit-content|max-content|min-content)$/i.test(String(el.style.width).trim())));
    const hasExplicitBoxHeight =
      el !== doc.body &&
      r.height > 0 &&
      (/(?:^|\s)(?:h-(?:\d+(?:\.\d+)?|\d+\/\d+|\[[^\]]+\]|screen|full)|min-h-\[[^\]]+\]|aspect-\S+)(?:\s|$)/.test(classStr) ||
        Boolean(el.style?.height && !/^(?:auto|fit-content|max-content|min-content)$/i.test(String(el.style.height).trim())));
    Object.assign(base, { parentKey, layoutPosition: overlay ? 'absolute' : 'auto',
      layoutWidth: number(css.flexGrow) > 0 || css.alignSelf === 'stretch' || css.width === '100%' || hasFullWidthClass ? 'fill' : hasExplicitBoxWidth ? 'fixed' : 'hug',
      layoutHeight: css.height === '100%' ? 'fill' : (isFixedHeightSection || hasExplicitBoxHeight) ? 'fixed' : 'hug' });
    el.setAttribute?.('data-voo-src', key);
    const gradient = gradientPaint(css.backgroundImage, parseColor);
    const textClip = (css.backgroundClip || css.webkitBackgroundClip) === 'text';
    // Masks and blurred glows cannot be represented as a plain opaque rectangle.
    const decoration = (css.maskImage && css.maskImage !== 'none') || (css.webkitMaskImage && css.webkitMaskImage !== 'none') || /blur\(/.test(css.filter || '');
    const bg = parseColor(css.backgroundColor);
    const background = !textClip && !decoration ? gradient || (bg?.alpha > 0 ? bg.color : null) : null;
    const rawImagePrompt = typeof el.dataset?.imagePrompt === 'string' ? el.dataset.imagePrompt.trim() : '';
    const rawVectorPrompt = typeof el.dataset?.vectorPrompt === 'string' ? el.dataset.vectorPrompt.trim() : '';
    const isPlaceholderLabelOnly = (container) => {
      const stack = Array.from(container.children || []);
      if (stack.length === 0 || stack.length > 2) return false;
      let count = 0;
      let text = '';
      while (stack.length) {
        const node = stack.pop();
        count += 1;
        if (count > 3) return false;
        const tag = String(node.tagName || '').toUpperCase();
        if (!['DIV', 'SPAN', 'P', 'SMALL', 'EM'].includes(tag)) return false;
        if (node.dataset?.imagePrompt || node.getAttribute?.('data-image-prompt') || node.dataset?.vectorPrompt || node.getAttribute?.('data-vector-prompt')) return false;
        const nCss = view.getComputedStyle(node);
        const nBg = parseColor(nCss?.backgroundColor);
        if (nBg && nBg.alpha > 0.05) return false;
        if (number(nCss?.borderWidth) > 0 && nCss?.borderStyle !== 'none' && nCss?.borderStyle !== 'hidden') return false;
        for (const ch of Array.from(node.childNodes || [])) {
          if (ch.nodeType === 3) text += ch.textContent || '';
          else if (ch.nodeType === 1) stack.push(ch);
        }
      }
      const trimmed = text.replace(/\s+/g, ' ').trim();
      return trimmed.length > 0 && trimmed.length <= 24 && !/[。！？.!?].+/.test(trimmed);
    };
    const isPhotoPlaceholderSlot = elementChildren.length > 0 && isPlaceholderLabelOnly(el);
    const hasFallbackSvgOnly =
      elementChildren.length === 1 && String(elementChildren[0]?.tagName || '').toLowerCase() === 'svg';
    let rescuedExternalImgPrompt = '';
    if (!rawImagePrompt && !rawVectorPrompt && el.tagName === 'IMG') {
      const imgSrc = String(el.getAttribute?.('src') || '').trim();
      if (!imgSrc || /^https?:\/\//i.test(imgSrc)) {
        const altDesc = String(
          el.getAttribute?.('alt') ||
          el.getAttribute?.('aria-label') ||
          el.getAttribute?.('title') ||
          '',
        ).trim();
        const urlText = imgSrc.match(/[?&]text=([^&]+)/i)?.[1];
        const decodedText = urlText ? decodeURIComponent(urlText.replace(/\+/g, ' ')).trim() : '';
        const subject = altDesc.length >= 3 ? altDesc : decodedText.length >= 3 ? decodedText : 'minimalist editorial studio subject';
        rescuedExternalImgPrompt = `${subject}, high-resolution art-directed editorial photography, crisp balanced natural lighting, no text in image`;
      }
    }
    const imagePrompt =
      rawImagePrompt.length >= 4 &&
      !/^(?:none|null|undefined|false|n\/a|na|empty|placeholder|-)$/i.test(rawImagePrompt) &&
      el !== doc.body &&
      (elementChildren.length === 0 || isPhotoPlaceholderSlot)
        ? rawImagePrompt
        : rescuedExternalImgPrompt || undefined;
    const vectorPrompt =
      !imagePrompt &&
      rawVectorPrompt.length >= 4 &&
      !/^(?:none|null|undefined|false|n\/a|na|empty|placeholder|-)$/i.test(rawVectorPrompt) &&
      el !== doc.body &&
      (elementChildren.length === 0 || isPhotoPlaceholderSlot || hasFallbackSvgOnly)
        ? rawVectorPrompt
        : undefined;
    // In CSS, `height: 100%` (`h-full`) inside a parent that only has `min-h-[680px]` (without explicit `height`)
    // collapses to `auto` -> 120px placeholder sliver. When a sole image/vector slot asks to fill its parent,
    // inherit the parent's exact inner content box so full-height hero photos never clip to a 120px strip!
    if ((imagePrompt || vectorPrompt) && el.parentElement && el.parentElement !== doc.body) {
      const parentKids = Array.from(el.parentElement.children || []).filter(
        (c) => !['SCRIPT', 'STYLE', 'META', 'LINK', 'HEAD'].includes(c.tagName),
      );
      const wantsFillParent =
        css.height === '100%' ||
        /(?:^|\s)(?:h-full|inset-0)(?:\s|$)/.test(classStr);
      if (parentKids.length === 1 && wantsFillParent) {
        const pRect = el.parentElement.getBoundingClientRect?.();
        const pCss = view.getComputedStyle(el.parentElement);
        if (pRect && pCss) {
          const pLeft = number(pCss.borderLeftWidth) + number(pCss.paddingLeft);
          const pRight = number(pCss.borderRightWidth) + number(pCss.paddingRight);
          const pTop = number(pCss.borderTopWidth) + number(pCss.paddingTop);
          const pBottom = number(pCss.borderBottomWidth) + number(pCss.paddingBottom);
          const innerW = Math.ceil(Math.max(0, pRect.width - pLeft - pRight));
          const innerH = Math.ceil(Math.max(0, pRect.height - pTop - pBottom));
          if (innerW > 0 && innerH > 0 && (innerH > base.height + 4 || innerW > base.width + 4)) {
            base.x = Math.round(pRect.x + pLeft + (frame.x || 0));
            base.y = Math.round(pRect.y + pTop + (frame.y || 0));
            base.width = Math.max(base.width, innerW);
            base.height = Math.max(base.height, innerH);
          }
        }
      }
    }
    const isSvg = el.tagName.toLowerCase() === 'svg';
    if (isSvg) { emitSvg(el, base, key, view, parseColor, nodes); return; }
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map(side => {
      const width = number(css[`border${side}Width`] ?? css.borderWidth);
      const style = css[`border${side}Style`] ?? css.borderStyle;
      return { width: style === 'none' || style === 'hidden' ? 0 : width, paint: parseColor(css[`border${side}Color`] || css.borderColor) };
    });
    const hasVisibleBox = Boolean(background || sides.some((s) => s.width && s.paint));
    const hasDirectText = Array.from(el.childNodes || []).some(
      (child) => child.nodeType === 3 && Boolean(child.textContent?.trim()),
    );
    const isTextBadge =
      !isFlexOrGrid &&
      !inferredVerticalBlock &&
      el !== doc.body &&
      !imagePrompt &&
      hasVisibleBox &&
      hasDirectText &&
      r.width > 0 && r.height > 0;
    const isBoxedContainer =
      !isFlexOrGrid &&
      !inferredVerticalBlock &&
      !isTextBadge &&
      el !== doc.body &&
      !imagePrompt &&
      hasVisibleBox &&
      elementChildren.length > 0 &&
      r.width > 0 && r.height > 0;
    const hasHorizontalChildMargins = elementChildren.some((c) => {
      const cCss = view.getComputedStyle(c);
      return number(cCss.marginLeft) !== 0 || number(cCss.marginRight) !== 0;
    });
    const hasChildMargins = hasHorizontalChildMargins || elementChildren.some((c) => {
      const cCss = view.getComputedStyle(c);
      return number(cCss.marginTop) !== 0 || number(cCss.marginBottom) !== 0;
    });
    const isBodySectionStack =
      el === doc.body &&
      elementChildren.length >= 2 &&
      elementChildren.every((c) => ['HEADER', 'NAV', 'MAIN', 'SECTION', 'ARTICLE', 'FOOTER', 'DIV'].includes(c.tagName));
    // Vertical block margins (e.g. h3.mb-2 + p) are already captured in inferredBlockGap,
    // so only horizontal child margins disqualify a uniform left-aligned vertical stack.
    const isAutoLayoutBlock =
      inferredAutoLayoutSafe &&
      (inferredVerticalBlock || isBodySectionStack) &&
      !hasAbsoluteChildren &&
      !hasHorizontalChildMargins;
    const isGrid = Boolean(css.display?.includes('grid'));
    const isSemanticFrame =
      el !== doc.body &&
      !imagePrompt &&
      r.width > 0 && r.height > 0 &&
      (hasAbsoluteChildren ||
        (['SECTION', 'HEADER', 'FOOTER', 'MAIN', 'NAV', 'ARTICLE', 'ASIDE', 'TR', 'THEAD', 'TBODY'].includes(el.tagName) &&
          (elementChildren.length > 0 || hasDirectText)));
    const isSizedColumnCell =
      !isFlexOrGrid &&
      !inferredVerticalBlock &&
      hasExplicitBoxWidth &&
      !imagePrompt &&
      (hasDirectText || elementChildren.length > 0) &&
      r.width > 0 && r.height > 0;
    const isContainerFrame = Boolean(vectorPrompt) || (!imagePrompt && (isFlexOrGrid || inferredVerticalBlock || isAutoLayoutBlock || isTextBadge || isBoxedContainer || isSizedColumnCell || isSemanticFrame));
    // Only enable native Auto Layout when VOO's flex-only reflow matches DOM geometry 100%:
    // multi-child CSS Grid, mixed-absolute Hero overlays, vector slots, and containers with CSS margins (mt/mb/mx-auto)
    // stay as clean nested Frames preserving exact Chromium pixel coordinates (zero overlap / jumble).
    const gridColsRaw = isGrid && typeof css.gridTemplateColumns === 'string' ? css.gridTemplateColumns.trim() : '';
    const gridColTracks = gridColsRaw && gridColsRaw !== 'none' ? gridColsRaw.split(/\s+/).length : 0;
    const isMultiColGrid = isGrid && (elementChildren.length >= 2 || gridColTracks >= 2 || /\bgrid-cols-(?:[2-9]|1[0-2]|\[)/.test(classStr));
    const useAutoLayout =
      !imagePrompt && !vectorPrompt && (
      isTextBadge ||
      isAutoLayoutBlock ||
      (isSizedColumnCell && hasDirectText && elementChildren.length === 0) ||
      (isFlexOrGrid && !hasAbsoluteChildren && !hasChildMargins && !isMultiColGrid));
    const uniform = sides.every(s => s.width === sides[0].width && s.paint?.color === sides[0].paint?.color && s.paint?.alpha === sides[0].paint?.alpha);
    if (base.width > 0 && base.height > 0 && (isContainerFrame || background || sides.some(s => s.width && s.paint) || imagePrompt || vectorPrompt)) {
      const border = uniform ? sides[0] : { width: 0 };
      const node = {
        ...base,
        // Plain non-AutoLayout frames (CSS grid, overlay wrappers, vector slots) must stay fixed-size so parent
        // Auto Layout reflow never collapses them to 0 or clips child text/photos/vectors.
        ...(isContainerFrame && !useAutoLayout
          ? {
              layoutWidth: base.layoutWidth === 'fill' ? 'fill' : 'fixed',
              layoutHeight: base.layoutHeight === 'fill' ? 'fill' : 'fixed',
            }
          : {}),
        key, htmlKey: key, type: isContainerFrame ? 'frame' : css.borderRadius === '50%' ? 'ellipse' : 'rect', fill: background || (imagePrompt ? '#E5E7EB' : 'transparent'), fillOpacity: gradient ? 1 : background ? (bg?.alpha ?? 1) : imagePrompt ? 1 : 0, stroke: border.paint?.color || 'transparent', strokeOpacity: border.paint?.alpha ?? 1, strokeWidth: border.width, cornerRadius: number(css.borderRadius), shadow: { enabled: false },
      };
      if (useAutoLayout) {
        const isSingleTextBox = isTextBadge || (isSizedColumnCell && hasDirectText && elementChildren.length === 0);
        const vertical = !isSingleTextBox && (isAutoLayoutBlock || css.flexDirection?.startsWith('column') || isGrid && css.gridAutoFlow?.startsWith('column'));
        const alignItemsMap = value => ({ 'flex-start': 'start', 'flex-end': 'end', normal: 'start', baseline: 'center', start: 'start', center: 'center', end: 'end', stretch: 'stretch' }[value] || 'start');
        const justifyMap = value => ({ 'flex-start': 'start', 'flex-end': 'end', normal: 'start', start: 'start', center: 'center', end: 'end', 'space-between': 'space-between', 'space-around': 'space-around', 'space-evenly': 'space-evenly' }[value] || 'start');
        const badgeJustify = css.textAlign === 'left' ? 'start' : css.textAlign === 'right' ? 'end' : 'center';
        const hasFlowContent = elementChildren.length > 0 || hasDirectText;
        const parentCss = el.parentElement ? view.getComputedStyle(el.parentElement) : null;
        const parentIsFlexRow = Boolean(
          parentCss &&
          /^(inline-)?flex$/.test(parentCss.display || '') &&
          !(parentCss.flexDirection || '').startsWith('column'),
        );
        const isJustifySpread = /^(?:space-between|space-around|space-evenly)$/.test(css.justifyContent || '');
        const isSectionTag = ['SECTION', 'HEADER', 'FOOTER', 'MAIN', 'NAV'].includes(el.tagName);
        const hugAutoWidth =
          hasFlowContent &&
          !hasExplicitBoxWidth &&
          base.layoutWidth !== 'fill' &&
          !isJustifySpread &&
          !isSectionTag &&
          (isTextBadge || isActionEl || css.display === 'inline-flex' || parentIsFlexRow);
        const hugAutoHeight =
          hasFlowContent &&
          !isFixedHeightSection &&
          !hasExplicitBoxHeight &&
          base.layoutHeight !== 'fill';
        // CSS padding sits inside the border; Auto Layout padding is measured from
        // the frame edge, so the border width is added to keep content offsets equal.
        node.autoLayout = { direction: vertical ? 'vertical' : 'horizontal',
          gap: isSingleTextBox ? 6 : isAutoLayoutBlock ? inferredBlockGap : number(vertical ? css.rowGap : css.columnGap, number(css.gap)),
          crossGap: isSingleTextBox ? 0 : isAutoLayoutBlock ? 0 : number(vertical ? css.columnGap : css.rowGap, number(css.gap)),
          padding: Object.fromEntries(['Top', 'Right', 'Bottom', 'Left'].map((side, index) => [side.toLowerCase(), number(css[`padding${side}`]) + (sides[index]?.width || 0)])),
          alignItems: isSingleTextBox || isActionEl ? 'center' : alignItemsMap(css.alignItems),
          justifyContent: isSingleTextBox ? badgeJustify : justifyMap(css.justifyContent),
          widthMode: hugAutoWidth ? 'hug' : 'fixed',
          heightMode: hugAutoHeight ? 'hug' : 'fixed',
          wrap: !isSingleTextBox && !isAutoLayoutBlock && (isGrid || css.flexWrap === 'wrap' || css.flexWrap === 'wrap-reverse') };
      }
      if (imagePrompt) node.imagePrompt = imagePrompt;
      if (vectorPrompt) node.vectorPrompt = vectorPrompt;
      if (css.boxShadow && css.boxShadow !== 'none') {
        const color = css.boxShadow.match(/rgba?\([^)]*\)|#[\da-f]+/i)?.[0] || '#000000';
        const lengths = css.boxShadow.replace(color, '').match(/-?[\d.]+px/g)?.map(Number.parseFloat) || [];
        const paint = parseColor(color);
        node.shadow = { enabled: !!paint, color: paint?.color, offsetX: lengths[0] || 0, offsetY: lengths[1] || 0, blur: lengths[2] || 0, opacity: paint?.alpha ?? 0 };
      }
      if (isContainerFrame || background || imagePrompt || vectorPrompt || border.width) nodes.push(node);
      if (!uniform) sides.forEach((side, i) => {
        if (!side.width || !side.paint) return;
        const horizontal = i % 2 === 0;
        const sideKey = `${key}/border:${i}`;
        nodes.push({
          ...base,
          key: sideKey,
          htmlKey: sideKey,
          type: 'rect',
          parentKey: isContainerFrame ? key : parentKey,
          layoutPosition: 'absolute',
          layoutWidth: 'fixed',
          layoutHeight: 'fixed',
          x: base.x + (i === 1 ? r.width - side.width : 0),
          y: base.y + (i === 2 ? r.height - side.width : 0),
          width: horizontal ? r.width : side.width,
          height: horizontal ? side.width : r.height,
          fill: side.paint.color,
          fillOpacity: side.paint.alpha,
          stroke: 'transparent',
          strokeWidth: 0,
        });
      });
    }
    // Strip dummy placeholder captions (e.g. "作品照片" / "品牌徽标") nested inside a data-image-prompt or data-vector-prompt slot.
    if (imagePrompt || (vectorPrompt && !hasFallbackSvgOnly)) return;
    const children = Array.from(el.childNodes || []);
    const runs = children.flatMap((child, index) => child.nodeType === 3 ? [{ child, index, text: child.textContent }] : []);
    for (const { child, index, text } of runs) {
      if (!text.trim()) continue;
      const range = doc.createRange(); range.selectNodeContents(child);
      const rects = Array.from(range.getClientRects?.() || []).filter(r => r.width && r.height);
      const rect = range.getBoundingClientRect?.() || rects[0];
      if (!rect || !rect.width || !rect.height) continue;
      const fontSize = number(css.fontSize, 16);
      const lineHeight = number(css.lineHeight, fontSize * 1.2);
      const lines = new Set(rects.map(r => Math.round(r.y))).size;
      const multiline = lines > 1 || css.whiteSpace?.startsWith('pre') && text.includes('\n') || (!lines && rect.height > lineHeight * 1.5);
      // Inline fragments wrap against their containing block, not their Range.
      let block = el;
      while (view.getComputedStyle(block).display === 'inline' && block.parentElement) block = block.parentElement;
      const blockCss = view.getComputedStyle(block), blockRect = block.getBoundingClientRect();
      const contentWidth = Math.max(0, blockRect.width - number(blockCss.paddingLeft) - number(blockCss.paddingRight) - number(blockCss.borderLeftWidth) - number(blockCss.borderRightWidth));
      const boxWidth = multiline ? contentWidth : 0;
      const first = rects[0] || rect;
      // Range rectangles cover font glyph metrics, not CSS leading. Removing
      // half the leading also preserves the browser's button/flex alignment.
      const top = first.y - (lineHeight - first.height) / 2;
      const height = (lines || Math.max(1, Math.round(rect.height / lineHeight))) * lineHeight;
      const normalizedText = css.whiteSpace?.startsWith('pre') ? text : text.replace(/\s+/g, ' ').trim();
      let resolvedFontFamily = css.fontFamily;
      if (/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(normalizedText) && typeof resolvedFontFamily === 'string' && resolvedFontFamily.trim()) {
        const hasCjkFace = /(?:Noto\s+(?:Sans|Serif)\s+SC|Source\s+Han|PingFang|Microsoft\s+YaHei|Songti|Heiti|Hiragino)/i.test(resolvedFontFamily);
        if (!hasCjkFace) {
          const isSerifStack = /\b(?:Playfair|Bitter|Instrument\s+Serif|Libre\s+Baskerville|Fraunces|Georgia|Times\s+New\s+Roman|serif)\b/i.test(resolvedFontFamily) && !/\bsans-serif\b/i.test(resolvedFontFamily);
          const isMonoStack = /\b(?:Mono|monospace|Consolas|Menlo|Courier)\b/i.test(resolvedFontFamily);
          resolvedFontFamily = isSerifStack
            ? `${resolvedFontFamily.replace(/,?\s*serif\s*$/i, '')}, "Noto Serif SC", "Source Han Serif SC", "Songti SC", serif`
            : isMonoStack
              ? `${resolvedFontFamily.replace(/,?\s*(?:ui-)?monospace\s*$/gi, '')}, "Source Han Sans CN", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", ui-monospace, monospace`
              : `${resolvedFontFamily.replace(/,?\s*sans-serif\s*$/i, '')}, "Source Han Sans CN", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;
        }
      }
      const textColor = parseColor(css.color);
      const textStrokeW = number(css.webkitTextStrokeWidth);
      const textStrokePaint = textStrokeW > 0 ? parseColor(css.webkitTextStrokeColor) : null;
      const hasVisibleTextStroke = Boolean(textStrokeW > 0 && textStrokePaint && textStrokePaint.alpha > 0);
      const elRotation = parseCssRotation(css.transform);
      let textX = (multiline ? blockRect.x + number(blockCss.borderLeftWidth) + number(blockCss.paddingLeft) : rect.x) + (frame.x || 0);
      let textY = top + (frame.y || 0);
      let textWidth = multiline ? boxWidth : fontSize >= 28 ? Math.ceil(rect.width + fontSize * 0.12) : rect.width;
      let textHeight = height;
      let textBoxWidth = boxWidth;
      if (elRotation) {
        const cx = rect.x + rect.width / 2;
        const cy = rect.y + rect.height / 2;
        const offW = Number(el.offsetWidth) || 0;
        const offH = Number(el.offsetHeight) || 0;
        const isQuarterTurn = Math.abs(Math.abs(elRotation) - 90) <= 15;
        const unrotW = offW > 0 ? offW : (isQuarterTurn ? rect.height : rect.width);
        const unrotH = offH > 0 ? offH : lineHeight;
        textWidth = fontSize >= 28 ? Math.ceil(unrotW + fontSize * 0.12) : Math.ceil(unrotW);
        textHeight = Math.ceil(Math.max(unrotH, lineHeight));
        textX = Math.round(cx - textWidth / 2 + (frame.x || 0));
        textY = Math.round(cy - textHeight / 2 + (frame.y || 0));
        textBoxWidth = 0;
      }
      nodes.push({ ...base, key: `${key}/text:${index}`, htmlKey: `${key}/text:${index}`, type: 'text', parentKey: isContainerFrame ? key : parentKey, layoutPosition: isContainerFrame ? 'auto' : base.layoutPosition,
        // Keep single-line text in true Auto Width (boxWidth: 0, layoutWidth: 'hug') so titles, labels,
        // nav links, and buttons never stretch to fill their parent container; preserve wrapping width for multiline paragraphs.
        layoutWidth: (!elRotation && multiline) ? (base.layoutWidth === 'fill' ? 'fill' : 'fixed') : 'hug',
        layoutHeight: 'hug',
        x: textX,
        y: textY,
        width: textWidth, height: textHeight, boxWidth: textBoxWidth,
        ...(elRotation ? { rotation: elRotation } : {}),
        text: normalizedText,
        fontFamily: resolvedFontFamily, fontSize, fontWeight: css.fontWeight || '400',
        fill: textClip && gradient ? gradient : textColor?.color || 'transparent',
        fillOpacity: textClip && gradient ? 1 : textColor?.alpha ?? 0,
        ...(hasVisibleTextStroke ? { stroke: textStrokePaint.color, strokeOpacity: textStrokePaint.alpha, strokeWidth: textStrokeW } : {}),
        letterSpacing: number(css.letterSpacing), lineHeight: lineHeight / fontSize,
        align: ['center', 'right'].includes(css.textAlign) ? css.textAlign : 'left' });
    }
    const elementChildrenToWalk = children
      .filter((child) => child.nodeType === 1)
      .map((child, domIndex) => {
        const cCss = view.getComputedStyle(child);
        const z = Number.parseInt(cCss.zIndex, 10);
        const positioned = cCss.position && cCss.position !== 'static';
        const outOfFlow = cCss.position === 'absolute' || cCss.position === 'fixed';
        return { child, domIndex, outOfFlow, zOrder: positioned && Number.isFinite(z) ? z : 0 };
      })
      .sort((a, b) => {
        // Inside an Auto Layout container, in-flow flex/block children MUST stay in strict DOM order;
        // CSS z-index on `position: relative` / `sticky` only affects paint stacking, never flex order.
        if (useAutoLayout && !a.outOfFlow && !b.outOfFlow) return a.domIndex - b.domIndex;
        if (useAutoLayout && a.outOfFlow !== b.outOfFlow) return a.outOfFlow ? 1 : -1;
        return (a.zOrder - b.zOrder) || (a.domIndex - b.domIndex);
      });
    for (const { child } of elementChildrenToWalk) walk(child, base.opacity, isContainerFrame ? key : parentKey);
  }
  walk(doc.body);
  return nodes;
}

// Serialize document-space points (in/out are handle deltas) back to path data.
function pathDataFromPoints(points, closed) {
  const n = value => Number(value.toFixed(3));
  let d = `M ${n(points[0].x)} ${n(points[0].y)}`;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    if (a.out || b.in) {
      const c1 = a.out ? { x: a.x + a.out[0], y: a.y + a.out[1] } : a;
      const c2 = b.in ? { x: b.x + b.in[0], y: b.y + b.in[1] } : b;
      d += ` C ${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(b.x)} ${n(b.y)}`;
    } else d += ` L ${n(b.x)} ${n(b.y)}`;
  }
  return closed ? `${d} Z` : d;
}

// Reuse create_path's parser, including its cubic approximation of SVG arcs.
function emitSvg(svg, base, key, view, parseColor, nodes) {
  const attr = (el, name) => el.getAttribute?.(name);
  const vb = (attr(svg, 'viewBox') || `0 0 ${base.width} ${base.height}`).trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) return;
  let sx = base.width / vb[2], sy = base.height / vb[3], ox = 0, oy = 0;
  const aspect = attr(svg, 'preserveAspectRatio') || 'xMidYMid meet';
  if (aspect !== 'none') {
    const scale = aspect.includes('slice') ? Math.max(sx, sy) : Math.min(sx, sy);
    sx = sy = scale;
    ox = (base.width - vb[2] * scale) * (aspect.includes('xMin') ? 0 : aspect.includes('xMax') ? 1 : 0.5);
    oy = (base.height - vb[3] * scale) * (aspect.includes('YMin') ? 0 : aspect.includes('YMax') ? 1 : 0.5);
  }
  const X = x => (x - vb[0]) * sx + ox, Y = y => (y - vb[1]) * sy + oy;
  const emitted = [];
  function visit(el, inherited, childKey, opacity) {
    const css = view.getComputedStyle(el);
    if (css.display === 'none' || css.visibility === 'hidden' || attr(el, 'transform')) return;
    const paint = {};
    for (const [prop, name] of [['fill', 'fill'], ['stroke', 'stroke'], ['strokeWidth', 'stroke-width'], ['color', 'color'], ['fillOpacity', 'fill-opacity'], ['strokeOpacity', 'stroke-opacity']]) {
      paint[prop] = css[prop] || attr(el, name) || inherited[prop];
    }
    const resolve = value => parseColor(value === 'currentColor' ? paint.color : value);
    const fill = resolve(paint.fill), stroke = resolve(paint.stroke);
    const style = { ...base, key: childKey, htmlKey: childKey, opacity: opacity * (css.opacity === undefined || css.opacity === '' ? 1 : Number(css.opacity)), fill: fill?.color || 'transparent', fillOpacity: (fill?.alpha ?? 0) * (Number.isFinite(parseFloat(paint.fillOpacity)) ? parseFloat(paint.fillOpacity) : 1), stroke: stroke?.color || 'transparent', strokeOpacity: (stroke?.alpha ?? 0) * (Number.isFinite(parseFloat(paint.strokeOpacity)) ? parseFloat(paint.strokeOpacity) : 1), strokeWidth: stroke ? (Number.isFinite(parseFloat(paint.strokeWidth)) ? parseFloat(paint.strokeWidth) : 1) * Math.sqrt(sx * sy) : 0 };
    const tag = el.tagName.toLowerCase(), n = name => number(attr(el, name));
    if (tag === 'svg' || tag === 'g') {
      Array.from(el.children || []).forEach((child, i) => visit(child, paint, `${childKey}/svg:${i}`, tag === 'svg' ? base.opacity : style.opacity));
      return;
    }
    if (!(fill?.alpha > 0) && !(stroke?.alpha > 0)) return;
    if (tag === 'circle' || tag === 'ellipse') {
      const rx = n(tag === 'circle' ? 'r' : 'rx'), ry = n(tag === 'circle' ? 'r' : 'ry');
      if (rx <= 0 || ry <= 0) return;
      emitted.push({ ...style, type: 'ellipse', x: base.x + X(n('cx') - rx), y: base.y + Y(n('cy') - ry), width: rx * 2 * sx, height: ry * 2 * sy });
      return;
    }
    let d;
    if (tag === 'path') d = attr(el, 'd');
    if (tag === 'rect') {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height');
      if (w <= 0 || h <= 0) return;
      d = `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
    }
    if (tag === 'line') d = `M ${n('x1')} ${n('y1')} L ${n('x2')} ${n('y2')}`;
    if (tag === 'polyline' || tag === 'polygon') {
      const values = (attr(el, 'points') || '').trim().split(/[\s,]+/).map(Number);
      if (values.length < 4 || values.length % 2 || !values.every(Number.isFinite)) return;
      d = `M ${values[0]} ${values[1]} ` + values.slice(2).reduce((s, v, i) => s + (i % 2 ? `${v} ` : `L ${v} `), '') + (tag === 'polygon' ? 'Z' : '');
    }
    // Reject unknown tokens instead of letting the permissive SVG tokenizer drop them.
    if (!d || !/^\s*[Mm]/.test(d) || d.replace(/[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[\s,]/g, '')) return;
    // Check command arities before the shared parser (a number after Z is invalid).
    const arities = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
    for (const group of d.matchAll(/([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g)) {
      const count = (group[2].match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || []).length;
      const arity = arities[group[1].toLowerCase()];
      if (arity ? !count || count % arity : count) return;
    }
    try {
      let previous = { x: 0, y: 0 };
      const contours = [];
      for (let contour of d.match(/[Mm][^Mm]*/g) || []) {
        if (contour[0] === 'm') {
          const m = contour.match(/^m\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/);
          if (!m) return;
          const rest = contour.slice(m[0].length).trim();
          contour = `M ${previous.x + Number(m[1])} ${previous.y + Number(m[2])} ` + (/^[+\-\d.]/.test(rest) ? 'l ' : '') + rest;
        }
        const raw = parseSvgPath(contour);
        if (!raw.length) return;
        previous = raw.at(-1).close ? raw[0] : raw.at(-1);
        contours.push(raw);
      }
      const grouped = [];
      for (const raw of contours) {
        if (raw.at(-1).close && grouped.at(-1)?.at(-1).close) grouped[grouped.length - 1].push(...raw);
        else grouped.push(raw);
      }
      // SVG user units are relative to the svg element: translate into document
      // space like the ellipse branch, otherwise createPathNode derives its
      // bounds from viewBox coordinates and the shape lands at the wrong place.
      const converted = grouped.map(raw => raw.map(p => ({ x: base.x + X(p.x), y: base.y + Y(p.y), in: p.in ? [p.in[0] * sx, p.in[1] * sy] : null, out: p.out ? [p.out[0] * sx, p.out[1] * sy] : null, close: !!p.close })));
      if (converted.flat().some(p => ![p.x, p.y, ...(p.in || []), ...(p.out || [])].every(Number.isFinite))) return;
      converted.forEach((points, i) => {
      if (points.length < 2 || points.some(p => ![p.x, p.y, ...(p.in || []), ...(p.out || [])].every(Number.isFinite))) return;
      // create_path only reads `d`, and expects absolute canvas coordinates; a
      // contour must not carry its sibling subpaths either.
      emitted.push({ ...style, key: `${childKey}/contour:${i}`, htmlKey: `${childKey}/contour:${i}`, type: 'path', d: pathDataFromPoints(points, points.at(-1)?.close), points, baseWidth: base.width, baseHeight: base.height });
      });
    } catch { /* Malformed icons have no fallback box. */ }
  }
  visit(svg, { fill: 'black', stroke: 'none', color: 'black', strokeWidth: '1', fillOpacity: '1', strokeOpacity: '1' }, key, base.opacity);
  if (!base.parentKey) {
    for (const child of emitted) nodes.push(child);
  } else if (emitted.length) {
    // Wrap SVG icons (e.g. Lucide arrows with shaft + head, or a lone check mark) in a fixed-size non-autoLayout frame
    // so parent Auto Layout treats the entire icon as one atomic box: a bare path carries only its tight geometry
    // bounds, which would shrink centred icons to the drawn strokes instead of reserving the SVG viewport box.
    nodes.push({
      ...base,
      key,
      htmlKey: key,
      type: 'frame',
      fill: 'transparent',
      fillOpacity: 0,
      stroke: 'transparent',
      strokeOpacity: 0,
      strokeWidth: 0,
      cornerRadius: 0,
      shadow: { enabled: false },
      layoutWidth: 'fixed',
      layoutHeight: 'fixed',
    });
    for (const child of emitted) {
      nodes.push({ ...child, parentKey: key, layoutPosition: 'absolute' });
    }
  }
}
