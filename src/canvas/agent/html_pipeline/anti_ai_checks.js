// Deterministic source checks run before approval and again after repair.
// A tiny source tree keeps these checks usable in workers and unit tests too.
function sourceTree(html) {
  const root = { tag: '', attrs: '', text: '', children: [] }, stack = [root];
  for (const token of html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi, '').match(/<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    if (token.startsWith('<')) {
      const m = token.match(/^<([\w-]+)\b([^>]*)>/); if (!m) continue;
      const node = { tag: m[1].toLowerCase(), attrs: m[2], text: '', children: [], parent: stack.at(-1) };
      node.parent.children.push(node);
      if (!/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(node.tag) && !token.endsWith('/>')) stack.push(node);
    } else for (const node of stack) node.text += token.replace(/&#(x[\da-f]+|\d+);/gi, (_, n) => String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n))).replace(/&\w+;/g, ' ');
  }
  return root;
}
function isBespokeSvgArtwork(node) {
  const attrs = String(node?.attrs || '');
  const attrW = Number.parseFloat(attrs.match(/\bwidth\s*=\s*["']?([\d.]+)/i)?.[1] || '0');
  const attrH = Number.parseFloat(attrs.match(/\bheight\s*=\s*["']?([\d.]+)/i)?.[1] || '0');
  if (attrW >= 44 && attrH >= 44) return true;
  const styleW = Number.parseFloat(attrs.match(/\bwidth\s*:\s*([\d.]+)\s*px/i)?.[1] || '0');
  const styleH = Number.parseFloat(attrs.match(/\bheight\s*:\s*([\d.]+)\s*px/i)?.[1] || '0');
  if (styleW >= 44 && styleH >= 44) return true;
  // Standard UI icons use 16/20/24/32/48 viewBoxes; larger viewBoxes indicate bespoke graphics,
  // Swiss poster compositions, data charts, waveforms, album covers, or brand emblems.
  const vbMatch = attrs.match(/\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i);
  if (vbMatch) {
    const vbW = Number.parseFloat(vbMatch[1]);
    const vbH = Number.parseFloat(vbMatch[2]);
    if (vbW >= 64 || vbH >= 64) return true;
  }
  const classMatch = attrs.match(/\bclass\s*=\s*["']([^"']+)["']/i)?.[1] || '';
  if (/(?:^|\s)(?:w-full|h-full|w-screen|w-\[(?:[4-9]\d|\d{3,})px\]|h-\[(?:[4-9]\d|\d{3,})px\])(?:\s|$)/.test(classMatch)) return true;
  const twScale = classMatch.match(/(?:^|\s)(?:w|h|size)-(\d+)(?:\s|$)/);
  if (twScale && Number(twScale[1]) * 4 >= 44) return true;
  return /\b(?:brand|logo|emblem|mark|crest|mascot|illustrat|badge-art|hero-decor|chart|graph|wave|waveform|spectrum|poster|artwork|graphic|motif|cover|vinyl|diagram|schematic|dial|gauge|meter|visual|pattern|swatch)\b/i.test(attrs);
}

function isNonNeutralColorValue(value) {
  const v = String(value || '').trim().toLowerCase();
  if (!v || /^(?:transparent|none|inherit|initial|unset|white|black|currentcolor)$/.test(v)) return false;
  const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (hex) {
    const h = hex[1];
    const r = h.length === 3 ? parseInt(h[0] + h[0], 16) : parseInt(h.slice(0, 2), 16);
    const g = h.length === 3 ? parseInt(h[1] + h[1], 16) : parseInt(h.slice(2, 4), 16);
    const b = h.length === 3 ? parseInt(h[2] + h[2], 16) : parseInt(h.slice(4, 6), 16);
    return Math.max(r, g, b) - Math.min(r, g, b) > 18;
  }
  return true;
}

function hasColoredIconTileBackground(attrs) {
  const s = String(attrs || '');
  if (/\bbg-(?!white\b|black\b|transparent\b|gray\b|slate\b|neutral\b|zinc\b|stone\b)[a-z]+-\d/i.test(s)) return true;
  const bgStyle = s.match(/\bbackground(?:-color)?\s*:\s*([^;"']+)/i);
  if (bgStyle && isNonNeutralColorValue(bgStyle[1].split(/\s+/)[0])) return true;
  return false;
}

export function runAntiAiChecks({ html, frame } = {}) {
  const root = sourceTree(html || ''), issues = [];
  const add = (node, problem, hard = false) => issues.push({ id: node.attrs?.match(/data-voo-id\s*=\s*["']([^"']+)/i)?.[1] || '', problem, fix: hard ? 'Remove decorative icons; retain functional monochrome Lucide icons only.' : 'Shorten copy and remove filler subtitles.', hard });
  if (/\p{Extended_Pictographic}|[\u2605\u2606\u2726\u2727]/u.test(root.text)) add(root, 'Decorative emoji or stars', true);
  function walk(node) {
    if (/data-lucide\s*=\s*["']?(?:sparkles|wand(?:-sparkles|-2)?|party-popper)\b/i.test(node.attrs)) add(node, 'Decorative Lucide icon', true);
    if (node.tag === 'svg') {
      const fills = new Set();
      const collect = n => { for (const m of n.attrs.matchAll(/(?:\bfill\s*=\s*["']|\bfill\s*:\s*)([^"';\s>]+)/gi)) if (!/^(none|transparent|currentColor|inherit)$/i.test(m[1])) fills.add(m[1].toLowerCase()); n.children.forEach(collect); };
      collect(node);
      if (fills.size > 1 && !isBespokeSvgArtwork(node)) add(node, 'Multi-fill colored SVG', true);
    }
    const heading = n => /^h[1-6]$/.test(n.tag);
    const hasSmallIcon = n =>
      (n.tag === 'i' && /data-lucide/i.test(n.attrs)) ||
      (n.tag === 'svg' && !isBespokeSvgArtwork(n)) ||
      n.children.some(hasSmallIcon);
    const isIconOnlyTile =
      (node.tag === 'div' || node.tag === 'span') &&
      node.text.trim().length === 0 &&
      hasSmallIcon(node);
    if (isIconOnlyTile && hasColoredIconTileBackground(node.attrs) && node.parent?.children.some(heading)) {
      add(node, 'Colored icon tile beside heading', true);
    }
    const words = node.text.trim().split(/\s+/).filter(Boolean).length;
    if (heading(node) && words > 5) add(node, 'Heading exceeds five words');
    if (node.tag === 'p' && words > 20) add(node, 'Paragraph exceeds twenty words');
    if (node.tag === 'p' && node.parent?.children.some(heading) && /\b(?:everything you need|all (?:your|the|of your)|stay (?:on top|organized|connected)|at a glance|seamlessly|effortlessly|unlock|take .* next level|manage .* (?:ease|place)|get started|discover|explore)\b/i.test(node.text)) add(node, 'Filler card subtitle');
    const isLeafText = node.children.length === 0 && node.text.trim().length > 0;
    if (isLeafText && /\S\s*·\s*\S/.test(node.text)) {
      issues.push({ id: node.attrs?.match(/data-voo-id\s*=\s*["']([^"']+)/i)?.[1] || '', problem: 'Middle-dot separator chain reads as AI template copy', fix: 'Replace middle dots (·) with clean layout spacing, commas, or compact slashes.', hard: false });
    }
    if (isLeafText && /\b(?:elara voss|elena vance|elena vasquez|alex mercer|julian sterling|aria vance|soren lindqvist|we did not (?:just )?design|we didn['’]t just|defy gravity|next-gen velocity)\b/i.test(node.text)) {
      issues.push({ id: node.attrs?.match(/data-voo-id\s*=\s*["']([^"']+)/i)?.[1] || '', problem: 'AI cliché persona or formulaic hype copy', fix: 'Replace with grounded, domain-authentic names and factual editorial copy.', hard: false });
    }
    if (
      (node.tag === 'img' && /\bsrc\s*=\s*["']https?:\/\//i.test(node.attrs)) ||
      /background(?:-image)?\s*:[^;"']*url\(\s*["']?https?:\/\//i.test(node.attrs)
    ) {
      issues.push({ id: node.attrs?.match(/data-voo-id\s*=\s*["']([^"']+)/i)?.[1] || '', problem: 'External image URL blocked by offline CSP', fix: 'Replace external http(s) image URLs with an empty <div data-image-prompt="..."> slot.', hard: false });
    }
    node.children.forEach(walk);
  }
  root.children.forEach(walk);
  return { hardFail: issues.some(i => i.hard), verbosityPenalty: issues.filter(i => !i.hard).length, issues, frame };
}
