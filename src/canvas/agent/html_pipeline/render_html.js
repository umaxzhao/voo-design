import tailwindLite from './tailwind_lite.css?raw';
import { expandLucideIcons } from './lucide.js';

function escapeCssIdent(token) {
  return token.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  if (full.length !== 6) return null;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return null;
  return `rgba(${r},${g},${b},${alpha})`;
}

const COLOR_PROP = { bg: 'background-color', text: 'color', border: 'border-color' };
const SIZE_PROP = {
  w: 'width', h: 'height', 'min-w': 'min-width', 'max-w': 'max-width',
  'min-h': 'min-height', 'max-h': 'max-height', p: 'padding', m: 'margin',
  pt: 'padding-top', pr: 'padding-right', pb: 'padding-bottom', pl: 'padding-left',
  mt: 'margin-top', mr: 'margin-right', mb: 'margin-bottom', ml: 'margin-left',
  gap: 'gap', 'gap-x': 'column-gap', 'gap-y': 'row-gap', rounded: 'border-radius',
  leading: 'line-height', tracking: 'letter-spacing', top: 'top', right: 'right',
  bottom: 'bottom', left: 'left', 'border': 'border-width',
};

const BLUR_SCALE = {
  none: '0px', sm: '4px', '': '8px', md: '12px', lg: '16px', xl: '24px', '2xl': '40px', '3xl': '64px',
};

const NAMED_PALETTE = {
  gray: { 50: '#f9fafb', 100: '#f3f4f6', 200: '#e5e7eb', 300: '#d1d5db', 400: '#9ca3af', 500: '#6b7280', 600: '#4b5563', 700: '#374151', 800: '#1f2937', 900: '#111827', 950: '#030712' },
  neutral: { 50: '#fafafa', 100: '#f5f5f5', 200: '#e5e5e5', 300: '#d4d4d4', 400: '#a3a3a3', 500: '#737373', 600: '#525252', 700: '#404040', 800: '#262626', 900: '#171717', 950: '#0a0a0a' },
  zinc: { 50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#d4d4d8', 400: '#a1a1aa', 500: '#71717a', 600: '#52525b', 700: '#3f3f46', 800: '#27272a', 900: '#18181b', 950: '#09090b' },
  slate: { 50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#94a3b8', 500: '#64748b', 600: '#475569', 700: '#334155', 800: '#1e293b', 900: '#0f172a', 950: '#020617' },
  emerald: { 300: '#6ee7b7', 400: '#34d399', 500: '#10b981', 600: '#059669', 900: '#064e3b', 950: '#022c22' },
  teal: { 300: '#5eead4', 400: '#2dd4bf', 500: '#14b8a6', 600: '#0d9488' },
  cyan: { 300: '#67e8f9', 400: '#22d3ee', 500: '#06b6d4', 600: '#0891b2' },
  sky: { 300: '#7dd3fc', 400: '#38bdf8', 500: '#0ea5e9', 600: '#0284c7' },
  indigo: { 300: '#a5b4fc', 400: '#818cf8', 500: '#6366f1', 600: '#4f46e5' },
  violet: { 300: '#c4b5fd', 400: '#a78bfa', 500: '#8b5cf6', 600: '#7c3aed' },
  purple: { 300: '#d8b4fe', 400: '#c084fc', 500: '#a855f7', 600: '#9333ea' },
  fuchsia: { 300: '#f0abfc', 400: '#e879f9', 500: '#d946ef', 600: '#c026d3' },
  pink: { 300: '#f9a8d4', 400: '#f472b6', 500: '#ec4899', 600: '#db2777' },
  rose: { 300: '#fda4af', 400: '#fb7185', 500: '#f43f5e', 600: '#e11d48' },
  amber: { 50: '#fffbeb', 100: '#fef3c7', 200: '#fde68a', 300: '#fcd34d', 400: '#fbbf24', 500: '#f59e0b', 600: '#d97706', 900: '#78350f' },
  yellow: { 50: '#fefce8', 100: '#fef9c3', 200: '#fef08a', 300: '#fde047', 400: '#facc15', 500: '#eab308' },
  lime: { 100: '#ecfccb', 200: '#d9f99d', 300: '#bef264', 400: '#a3e635', 500: '#84cc16' },
  orange: { 50: '#fff7ed', 100: '#ffedd5', 400: '#fb923c', 500: '#f97316', 600: '#ea580c' },
  red: { 50: '#fef2f2', 100: '#fee2e2', 400: '#f87171', 500: '#ef4444', 600: '#dc2626', 700: '#b91c1c' },
  blue: { 50: '#eff6ff', 100: '#dbeafe', 400: '#60a5fa', 500: '#3b82f6', 600: '#2563eb', 700: '#1d4ed8' },
  stone: { 50: '#fafaf9', 100: '#f5f5f4', 200: '#e7e5e4', 300: '#d6d3d1', 400: '#a8a29e', 500: '#78716c', 700: '#44403c', 800: '#292524', 900: '#1c1917' },
};

const GRADIENT_DIRS = {
  r: 'to right', l: 'to left', t: 'to top', b: 'to bottom',
  tr: 'to top right', tl: 'to top left', br: 'to bottom right', bl: 'to bottom left',
};

function resolveColorToken(raw, pct) {
  if (!raw) return null;
  if (raw === 'transparent') return 'transparent';
  if (raw === 'white') return pct ? `rgba(255,255,255,${Math.max(0, Math.min(100, Number(pct))) / 100})` : '#ffffff';
  if (raw === 'black') return pct ? `rgba(0,0,0,${Math.max(0, Math.min(100, Number(pct))) / 100})` : '#000000';
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const inner = raw.slice(1, -1).replace(/_/g, ' ');
    if (pct && inner.startsWith('#')) {
      return hexToRgba(inner, Math.max(0, Math.min(100, Number(pct))) / 100) || inner;
    }
    return inner;
  }
  const m = raw.match(/^([a-z]+)-(\d{2,3})$/);
  if (m) {
    const hex = NAMED_PALETTE[m[1]]?.[Number(m[2])];
    if (hex) return pct ? hexToRgba(hex, Math.max(0, Math.min(100, Number(pct))) / 100) || hex : hex;
  }
  return null;
}

const BP_MIN_WIDTH = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
const INTERACTIVE_PREFIX_RE = /^(?:hover|focus|focus-visible|focus-within|active|visited|disabled|checked|open|group-hover|group-focus|peer-hover|peer-focus|placeholder|selection|before|after):/i;
const RESPONSIVE_TEXT_SIZES = {
  xs: '0.75rem;line-height:1rem', sm: '0.875rem;line-height:1.25rem', base: '1rem;line-height:1.5rem',
  lg: '1.125rem;line-height:1.75rem', xl: '1.25rem;line-height:1.75rem', '2xl': '1.5rem;line-height:2rem',
  '3xl': '1.875rem;line-height:2.25rem', '4xl': '2.25rem;line-height:2.5rem', '5xl': '3rem;line-height:1',
  '6xl': '3.75rem;line-height:1', '7xl': '4.5rem;line-height:1', '8xl': '6rem;line-height:1', '9xl': '8rem;line-height:1',
};

/** Use a realistic browser fold height for scrollable web pages so 100vh / min-h-screen never stretches heroes to 2400px. */
export function viewportHeightForFrame(frame) {
  const w = Number(frame?.width) || 0;
  const h = Number(frame?.height) || 0;
  if (w >= 900 && h >= 1600) return 900;
  if (w > 0 && w < 900 && h >= 1200 && h / w >= 2.2) return 844;
  return h;
}

function extractBalancedBlock(source, openBraceIdx) {
  if (openBraceIdx < 0 || source[openBraceIdx] !== '{') return null;
  let depth = 0;
  let quote = null;
  for (let i = openBraceIdx; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openBraceIdx + 1, i);
    }
  }
  return null;
}

function parseFlatStringEntries(block) {
  const out = {};
  if (!block) return out;
  for (const m of block.matchAll(/(?:['"]([a-zA-Z0-9_-]+)['"]|\b([a-zA-Z0-9_-]+))\s*:\s*(?:'([^']*)'|"([^"]*)")/g)) {
    const k = m[1] ?? m[2];
    const v = (m[3] ?? m[4] ?? '').trim();
    if (k && v) out[k] = v;
  }
  return out;
}

function parseColorMap(block, prefix = '', out = {}) {
  if (!block) return out;
  let i = 0;
  while (i < block.length) {
    const keyMatch = block.slice(i).match(/^(?:[\s,]|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*(?:['"]([a-zA-Z0-9_-]+)['"]|\b([a-zA-Z0-9_-]+))\s*:\s*/);
    if (!keyMatch) break;
    const key = keyMatch[1] ?? keyMatch[2];
    i += keyMatch[0].length;
    if (block[i] === '{') {
      const inner = extractBalancedBlock(block, i);
      if (inner == null) break;
      parseColorMap(inner, prefix ? `${prefix}-${key}` : key, out);
      i += inner.length + 2;
    } else if (block[i] === "'" || block[i] === '"') {
      const q = block[i];
      const end = block.indexOf(q, i + 1);
      if (end < 0) break;
      const val = block.slice(i + 1, end).trim();
      if (/^(?:#[\da-fA-F]{3,8}|rgba?\(|hsla?\(|var\(--)/.test(val)) {
        const fullKey = key === 'DEFAULT' ? prefix : prefix ? `${prefix}-${key}` : key;
        if (fullKey) out[fullKey] = val;
      }
      i = end + 1;
    } else {
      const nextComma = block.indexOf(',', i);
      if (nextComma < 0) break;
      i = nextComma + 1;
    }
  }
  return out;
}

function appendCjkFallbackToFontStack(stack) {
  if (!stack || /(?:Noto\s+(?:Sans|Serif)\s+SC|Source\s+Han|PingFang|Microsoft\s+YaHei|Songti)/i.test(stack)) {
    return stack;
  }
  const isSerif = /\b(?:Playfair|Bitter|Instrument\s+Serif|Libre\s+Baskerville|Fraunces|Georgia|Times\s+New\s+Roman|serif)\b/i.test(stack) && !/\bsans-serif\b/i.test(stack);
  const isMono = /\b(?:Mono|monospace|Consolas|Menlo|Courier)\b/i.test(stack);
  if (isSerif) return `${stack.replace(/,?\s*serif\s*$/i, '')},"Noto Serif SC","Source Han Serif SC","Songti SC",serif`;
  if (isMono) return `${stack.replace(/,?\s*(?:ui-)?monospace\s*$/gi, '')},"Source Han Sans CN","Noto Sans SC","PingFang SC","Microsoft YaHei",ui-monospace,monospace`;
  return `${stack.replace(/,?\s*sans-serif\s*$/i, '')},"Source Han Sans CN","Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif`;
}

/**
 * Pure static, CSP-safe parser for inline `<script>tailwind.config = { ... }</script>` blocks
 * so custom colors (e.g. `bg-pop-orange`), fontFamily, boxShadow, and borderRadius tokens
 * compile cleanly even when offline CSP blocks JavaScript execution.
 */
export function extractInlineTailwindTheme(html) {
  const theme = { colors: {}, fontFamily: {}, boxShadow: {}, borderRadius: {} };
  const src = String(html ?? '');
  for (const scriptMatch of src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = scriptMatch[1];
    if (!/tailwind\s*\.\s*config\s*=/.test(body)) continue;
    const sections = ['colors', 'fontFamily', 'boxShadow', 'borderRadius'];
    for (const sec of sections) {
      const re = new RegExp(`\\b${sec}\\s*:\\s*\\{`, 'g');
      for (const sm of body.matchAll(re)) {
        const block = extractBalancedBlock(body, sm.index + sm[0].length - 1);
        if (!block) continue;
        if (sec === 'colors') {
          parseColorMap(block, '', theme.colors);
        } else if (sec === 'fontFamily') {
          for (const fm of block.matchAll(/(?:['"]([a-zA-Z0-9_-]+)['"]|\b([a-zA-Z0-9_-]+))\s*:\s*\[([^\]]+)\]/g)) {
            const k = fm[1] ?? fm[2];
            const items = [...fm[3].matchAll(/(?:'([^']+)'|"([^"]+)")/g)]
              .map((x) => (x[1] ?? x[2] ?? '').trim())
              .filter(Boolean)
              .map((f) => (/^(?:sans-serif|serif|monospace|ui-monospace|system-ui|cursive|fantasy)$/.test(f) ? f : `"${f.replace(/"/g, '')}"`));
            if (k && items.length) theme.fontFamily[k] = appendCjkFallbackToFontStack(items.join(','));
          }
          for (const [k, v] of Object.entries(parseFlatStringEntries(block))) {
            if (!theme.fontFamily[k]) theme.fontFamily[k] = appendCjkFallbackToFontStack(v);
          }
        } else {
          Object.assign(theme[sec], parseFlatStringEntries(block));
        }
      }
    }
  }
  return theme;
}

function applyCustomColorOpacity(colorVal, pct) {
  if (!pct) return colorVal;
  const clampedPct = Math.max(0, Math.min(100, Number(pct)));
  if (colorVal.startsWith('#')) {
    return hexToRgba(colorVal, clampedPct / 100) || colorVal;
  }
  // Support `bg-primary/10`, `border-outline/50`, etc. when custom theme tokens use `var(--...)` or rgb()/hsl().
  return `color-mix(in srgb, ${colorVal} ${clampedPct}%, transparent)`;
}

/** Offline JIT compiler for Tailwind arbitrary values, inline tailwind.config theme tokens, fractional widths, responsive utilities, gradients, opacities, blurs and named palettes. */
export function compileArbitraryTailwind(html) {
  const rules = [];
  const seen = new Set();
  const customTheme = extractInlineTailwindTheme(html);
  for (const match of String(html ?? '').matchAll(/\bclass\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    const classList = match[1] ?? match[2] ?? '';
    for (const rawToken of classList.split(/\s+/)) {
      if (!rawToken || seen.has(rawToken)) continue;
      seen.add(rawToken);
      // Never apply interactive hover/focus/active states as permanent static fills.
      if (INTERACTIVE_PREFIX_RE.test(rawToken)) continue;
      const bpMatch = rawToken.match(/^(sm|md|lg|xl|2xl):(.+)$/);
      const minWidth = bpMatch ? BP_MIN_WIDTH[bpMatch[1]] : null;
      const token = bpMatch ? bpMatch[2] : rawToken;
      if (INTERACTIVE_PREFIX_RE.test(token)) continue;
      const sel = `.${escapeCssIdent(rawToken)}`;
      const pushRule = (rule) => rules.push(minWidth ? `@media (min-width:${minWidth}px){${rule}}` : rule);

      // 00. Custom inline tailwind.config theme tokens (colors, fontFamily, boxShadow, borderRadius)
      const cColorMatch = token.match(/^(bg|text|border|divide|ring|from|via|to)-([a-zA-Z0-9_-]+?)(?:\/(\d{1,3}))?$/);
      if (cColorMatch && customTheme.colors[cColorMatch[2]]) {
        const [, prefix, cKey, pct] = cColorMatch;
        const cssVal = applyCustomColorOpacity(customTheme.colors[cKey], pct);
        if (COLOR_PROP[prefix]) { pushRule(`${sel}{${COLOR_PROP[prefix]}:${cssVal}}`); continue; }
        if (prefix === 'divide') { pushRule(`${sel}>:not([hidden])~:not([hidden]){border-color:${cssVal}}`); continue; }
        if (prefix === 'ring') { pushRule(`${sel}{border-color:${cssVal}}`); continue; }
        if (prefix === 'from' || prefix === 'via' || prefix === 'to') { pushRule(`${sel}{--tw-gradient-${prefix}:${cssVal}}`); continue; }
      }
      if (token.startsWith('font-')) {
        const fKey = token.slice(5);
        if (customTheme.fontFamily[fKey]) { pushRule(`${sel}{font-family:${customTheme.fontFamily[fKey]}}`); continue; }
      }
      if (token.startsWith('shadow-')) {
        const sKey = token.slice(7);
        if (customTheme.boxShadow[sKey]) { pushRule(`${sel}{box-shadow:${customTheme.boxShadow[sKey]}}`); continue; }
      }
      if (token.startsWith('rounded-')) {
        const rKey = token.slice(8);
        if (customTheme.borderRadius[rKey]) { pushRule(`${sel}{border-radius:${customTheme.borderRadius[rKey]}}`); continue; }
      }

      // 00b. Directional border widths (border-t-2, border-b-4, border-y-4, border-x-2, border-l-4, border-r-2)
      const bSideMatch = token.match(/^border-(t|r|b|l|x|y)(?:-(\d+))?$/);
      if (bSideMatch) {
        const [, side, wRaw] = bSideMatch;
        const bw = `${wRaw ?? '1'}px`;
        if (side === 'x') { pushRule(`${sel}{border-left-width:${bw};border-right-width:${bw};border-left-style:solid;border-right-style:solid}`); continue; }
        if (side === 'y') { pushRule(`${sel}{border-top-width:${bw};border-bottom-width:${bw};border-top-style:solid;border-bottom-style:solid}`); continue; }
        const sideName = { t: 'top', r: 'right', b: 'bottom', l: 'left' }[side];
        pushRule(`${sel}{border-${sideName}-width:${bw};border-${sideName}-style:solid}`);
        continue;
      }

      // 00c. Negative margin / inset utilities (-mt-8, -right-10, -bottom-10, -top-8)
      const negSpaceMatch = token.match(/^-(m|mt|mr|mb|ml|mx|my|top|right|bottom|left)-(\d+(?:\.\d+)?|\[[^\]]+\])$/);
      if (negSpaceMatch) {
        const [, prop, rawAmt] = negSpaceMatch;
        const val = rawAmt.startsWith('[') ? `-${rawAmt.slice(1, -1)}` : `-${Number(rawAmt) * 0.25}rem`;
        if (prop === 'mx') { pushRule(`${sel}{margin-left:${val};margin-right:${val}}`); continue; }
        if (prop === 'my') { pushRule(`${sel}{margin-top:${val};margin-bottom:${val}}`); continue; }
        if (SIZE_PROP[prop]) { pushRule(`${sel}{${SIZE_PROP[prop]}:${val}}`); continue; }
      }

      // 0. Fractional width/height/basis utilities missing from tailwind_lite (e.g. w-1/12, w-8/12, w-1/6, w-2/3)
      const fracMatch = token.match(/^(w|h|min-w|max-w|basis)-(\d+)\/(\d+)$/);
      if (fracMatch) {
        const [, prop, num, den] = fracMatch;
        const d = Number(den);
        if (d > 0) {
          const pct = `${((Number(num) / d) * 100).toFixed(6).replace(/\.?0+$/, '')}%`;
          const cssProp = prop === 'basis' ? 'flex-basis' : SIZE_PROP[prop];
          if (cssProp) { pushRule(`${sel}{${cssProp}:${pct}}`); continue; }
        }
      }

      // 0a. Opacity, z-index, rotate & transform-origin utilities (Swiss posters & overlays)
      const zMatch = token.match(/^(-)?z-(\d+|\[[^\]]+\])$/);
      if (zMatch) {
        const [, neg, rawZ] = zMatch;
        const val = rawZ.startsWith('[') ? rawZ.slice(1, -1) : `${neg ? '-' : ''}${rawZ}`;
        pushRule(`${sel}{z-index:${val}}`);
        continue;
      }
      const rotMatch = token.match(/^(-)?rotate-(\d+|\[[^\]]+\])$/);
      if (rotMatch) {
        const [, neg, rawR] = rotMatch;
        const val = rawR.startsWith('[') ? `${neg ? '-' : ''}${rawR.slice(1, -1)}` : `${neg ? '-' : ''}${rawR}deg`;
        pushRule(`${sel}{transform:rotate(${val})}`);
        continue;
      }
      const ORIGIN_MAP = { center: 'center', top: 'top', bottom: 'bottom', left: 'left', right: 'right', 'top-left': 'top left', 'top-right': 'top right', 'bottom-left': 'bottom left', 'bottom-right': 'bottom right' };
      if (token.startsWith('origin-') && ORIGIN_MAP[token.slice(7)]) {
        pushRule(`${sel}{transform-origin:${ORIGIN_MAP[token.slice(7)]}}`);
        continue;
      }
      const opMatch = token.match(/^opacity-(\d{1,3})$/);
      if (opMatch) {
        const alpha = Math.max(0, Math.min(100, Number(opMatch[1]))) / 100;
        pushRule(`${sel}{opacity:${alpha}}`);
        continue;
      }

      // 0b. Blur utility: blur-sm, blur-3xl, blur-[64px]
      const blurMatch = token.match(/^blur(?:-([a-z0-9]+|\[[^\]]+\]))?$/);
      if (blurMatch) {
        const key = blurMatch[1] ?? '';
        const blurVal = key.startsWith('[') ? key.slice(1, -1) : BLUR_SCALE[key];
        if (blurVal) {
          pushRule(`${sel}{filter:blur(${blurVal})}`);
          continue;
        }
      }

      // 0c. Gradient direction & stops: bg-gradient-to-r, from-[#00F0FF], via-purple-500/40, to-[#FF00AA]
      const gDirMatch = token.match(/^bg-gradient-to-(r|l|t|b|tr|tl|br|bl)$/);
      if (gDirMatch) {
        const dir = GRADIENT_DIRS[gDirMatch[1]];
        pushRule(`${sel}{background-image:linear-gradient(${dir},var(--tw-gradient-from,transparent),var(--tw-gradient-via,var(--tw-gradient-to,transparent)),var(--tw-gradient-to,transparent))}`);
        continue;
      }
      const gStopMatch = token.match(/^(from|via|to)-(\[[^\]]+\]|transparent|white|black|[a-z]+-\d{2,3})(?:\/(\d{1,3}))?$/);
      if (gStopMatch) {
        const [, stop, colorRaw, pct] = gStopMatch;
        const resolved = resolveColorToken(colorRaw, pct);
        if (resolved) {
          pushRule(`${sel}{--tw-gradient-${stop}:${resolved}}`);
          continue;
        }
      }
      if (token === 'bg-clip-text') {
        pushRule(`${sel}{-webkit-background-clip:text;background-clip:text}`);
        continue;
      }
      if (token === 'text-transparent') {
        pushRule(`${sel}{color:transparent}`);
        continue;
      }

      // 0d. Aspect ratio: aspect-square, aspect-video, aspect-[4/3], aspect-[16/9]
      if (token === 'aspect-square') { pushRule(`${sel}{aspect-ratio:1/1}`); continue; }
      if (token === 'aspect-video') { pushRule(`${sel}{aspect-ratio:16/9}`); continue; }
      const aspectMatch = token.match(/^aspect-\[([^\]]+)\]$/);
      if (aspectMatch) { pushRule(`${sel}{aspect-ratio:${aspectMatch[1].replace(/_/g, ' ')}}`); continue; }

      // 0e. Space between children: space-y-4, space-x-3, space-y-[20px]
      const spaceMatch = token.match(/^space-(x|y)-(\d+(?:\.\d+)?|\[[^\]]+\])$/);
      if (spaceMatch) {
        const [, axis, rawAmt] = spaceMatch;
        const val = rawAmt.startsWith('[') ? rawAmt.slice(1, -1) : `${Number(rawAmt) * 0.25}rem`;
        const prop = axis === 'y' ? 'margin-top' : 'margin-left';
        pushRule(`${sel}>:not([hidden])~:not([hidden]){${prop}:${val}}`);
        continue;
      }

      // 0f. Divide borders: divide-y, divide-x, divide-white/10, divide-[#...]/N
      if (token === 'divide-y') { pushRule(`${sel}>:not([hidden])~:not([hidden]){border-top-width:1px;border-top-style:solid}`); continue; }
      if (token === 'divide-x') { pushRule(`${sel}>:not([hidden])~:not([hidden]){border-left-width:1px;border-left-style:solid}`); continue; }
      const divColor = token.match(/^divide-(\[[^\]]+\]|white|black|[a-z]+-\d{2,3})(?:\/(\d{1,3}))?$/);
      if (divColor) {
        const resolved = resolveColorToken(divColor[1], divColor[2]);
        if (resolved) { pushRule(`${sel}>:not([hidden])~:not([hidden]){border-color:${resolved}}`); continue; }
      }

      // 0g. Ring outlines (mapped to crisp 1px/2px inset box-shadow or border): ring-1, ring-white/10, ring-[#...]/N
      if (token === 'ring' || token === 'ring-1') { pushRule(`${sel}{border-width:1px;border-style:solid}`); continue; }
      if (token === 'ring-2') { pushRule(`${sel}{border-width:2px;border-style:solid}`); continue; }
      const ringColor = token.match(/^ring-(\[[^\]]+\]|white|black|[a-z]+-\d{2,3})(?:\/(\d{1,3}))?$/);
      if (ringColor) {
        const resolved = resolveColorToken(ringColor[1], ringColor[2]);
        if (resolved) { pushRule(`${sel}{border-color:${resolved}}`); continue; }
      }

      // 0h. Bundled editorial & modern CJK-safe font families + neo-brutalist arbitrary box shadows
      if (token === 'font-serif') { pushRule(`${sel}{font-family:"Playfair Display","Noto Serif SC","Source Han Serif SC","Songti SC","STSong",Georgia,serif}`); continue; }
      if (token === 'font-display') { pushRule(`${sel}{font-family:"Archivo Black","Source Han Sans CN","Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}`); continue; }
      if (token === 'font-sans') { pushRule(`${sel}{font-family:"Inter","Source Han Sans CN","Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}`); continue; }
      if (token === 'font-mono') { pushRule(`${sel}{font-family:"JetBrains Mono","IBM Plex Mono","Source Han Sans CN","Noto Sans SC","PingFang SC","Microsoft YaHei",ui-monospace,monospace}`); continue; }
      if (token === 'font-hand') { pushRule(`${sel}{font-family:"Caveat",cursive}`); continue; }
      if (token === 'border-black') { pushRule(`${sel}{border-color:#000000}`); continue; }
      if (token === 'border-white') { pushRule(`${sel}{border-color:#ffffff}`); continue; }
      const shadowArb = token.match(/^shadow-\[([^\]]+)\]$/);
      if (shadowArb) { pushRule(`${sel}{box-shadow:${shadowArb[1].replace(/_/g, ' ')}}`); continue; }

      // 0i. Common responsive variants missing from tailwind_lite (e.g. md:flex, md:grid-cols-2, md:text-8xl, md:py-32, lg:flex-row, lg:space-x-12)
      if (minWidth) {
        if (token === 'flex') { pushRule(`${sel}{display:flex}`); continue; }
        if (token === 'inline-flex') { pushRule(`${sel}{display:inline-flex}`); continue; }
        if (token === 'block') { pushRule(`${sel}{display:block}`); continue; }
        if (token === 'inline-block') { pushRule(`${sel}{display:inline-block}`); continue; }
        if (token === 'grid') { pushRule(`${sel}{display:grid}`); continue; }
        if (token === 'hidden') { pushRule(`${sel}{display:none}`); continue; }
        const rg = token.match(/^grid-cols-(\d+)$/);
        if (rg) { pushRule(`${sel}{grid-template-columns:repeat(${rg[1]},minmax(0,1fr))}`); continue; }
        const rc = token.match(/^col-span-(\d+)$/);
        if (rc) { pushRule(`${sel}{grid-column:span ${rc[1]} / span ${rc[1]}}`); continue; }
        if (token === 'flex-row') { pushRule(`${sel}{flex-direction:row}`); continue; }
        if (token === 'flex-col') { pushRule(`${sel}{flex-direction:column}`); continue; }
        if (token === 'text-left') { pushRule(`${sel}{text-align:left}`); continue; }
        if (token === 'text-center') { pushRule(`${sel}{text-align:center}`); continue; }
        if (token === 'text-right') { pushRule(`${sel}{text-align:right}`); continue; }
        const rt = token.match(/^text-(xs|sm|base|lg|xl|[2-9]xl)$/);
        if (rt && RESPONSIVE_TEXT_SIZES[rt[1]]) { pushRule(`${sel}{font-size:${RESPONSIVE_TEXT_SIZES[rt[1]]}}`); continue; }
        const rs = token.match(/^(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y)-(\d+(?:\.\d+)?)$/);
        if (rs) {
          const val = `${Number(rs[2]) * 0.25}rem`;
          if (rs[1] === 'px') { pushRule(`${sel}{padding-left:${val};padding-right:${val}}`); continue; }
          if (rs[1] === 'py') { pushRule(`${sel}{padding-top:${val};padding-bottom:${val}}`); continue; }
          if (rs[1] === 'mx') { pushRule(`${sel}{margin-left:${val};margin-right:${val}}`); continue; }
          if (rs[1] === 'my') { pushRule(`${sel}{margin-top:${val};margin-bottom:${val}}`); continue; }
          if (SIZE_PROP[rs[1]]) { pushRule(`${sel}{${SIZE_PROP[rs[1]]}:${val}}`); continue; }
        }
      }

      // 1. White/black with opacity slash: bg-white/5, border-white/10, text-white/70
      const wbMatch = token.match(/^(bg|text|border)-(white|black)\/(\d{1,3})$/);
      if (wbMatch) {
        const [, prefix, base, pct] = wbMatch;
        const alpha = Math.max(0, Math.min(100, Number(pct))) / 100;
        const rgb = base === 'white' ? '255,255,255' : '0,0,0';
        pushRule(`${sel}{${COLOR_PROP[prefix]}:rgba(${rgb},${alpha})}`);
        continue;
      }

      // 1b. Named palette with optional /opacity: bg-emerald-400/10, text-cyan-400, border-neutral-800/60
      const palMatch = token.match(/^(bg|text|border)-([a-z]+)-(\d{2,3})(?:\/(\d{1,3}))?$/);
      if (palMatch) {
        const [, prefix, hue, shade, pct] = palMatch;
        const hex = NAMED_PALETTE[hue]?.[Number(shade)];
        if (hex) {
          const cssVal = pct ? hexToRgba(hex, Math.max(0, Math.min(100, Number(pct))) / 100) || hex : hex;
          pushRule(`${sel}{${COLOR_PROP[prefix]}:${cssVal}}`);
          continue;
        }
      }

      // 2. Arbitrary bracket token with optional /opacity: bg-[#0B0D0C], bg-[#B2FFD6]/10, text-[56px], grid-cols-[240px_1fr]
      const arbMatch = token.match(/^([a-z-]+)-\[([^\]]+)\](?:\/(\d{1,3}))?$/);
      if (!arbMatch) continue;
      const [, prefix, rawVal, pct] = arbMatch;
      const val = rawVal.replace(/_/g, ' ');
      const isColor = /^(#|rgb|hsl|var\(--)/.test(val);

      if (prefix === 'bg' || prefix === 'border' || prefix === 'text') {
        if (isColor) {
          let cssVal = val;
          if (pct && val.startsWith('#')) {
            const rgba = hexToRgba(val, Math.max(0, Math.min(100, Number(pct))) / 100);
            if (rgba) cssVal = rgba;
          }
          pushRule(`${sel}{${COLOR_PROP[prefix]}:${cssVal}}`);
          continue;
        }
        if (prefix === 'text') {
          pushRule(`${sel}{font-size:${val}}`);
          continue;
        }
        if (prefix === 'border') {
          pushRule(`${sel}{border-width:${val}}`);
          continue;
        }
      }
      if (prefix === 'px') { pushRule(`${sel}{padding-left:${val};padding-right:${val}}`); continue; }
      if (prefix === 'py') { pushRule(`${sel}{padding-top:${val};padding-bottom:${val}}`); continue; }
      if (prefix === 'mx') { pushRule(`${sel}{margin-left:${val};margin-right:${val}}`); continue; }
      if (prefix === 'my') { pushRule(`${sel}{margin-top:${val};margin-bottom:${val}}`); continue; }
      if (prefix === 'grid-cols') { pushRule(`${sel}{grid-template-columns:${val}}`); continue; }
      if (prefix === 'grid-rows') { pushRule(`${sel}{grid-template-rows:${val}}`); continue; }
      if (SIZE_PROP[prefix]) {
        pushRule(`${sel}{${SIZE_PROP[prefix]}:${val}}`);
      }
    }
  }
  return rules.join('');
}

export class HtmlRenderer {
  constructor({ document: host = globalThis.document } = {}) { this.host = host; }
  async render(html, frame, signal) {
    html = expandLucideIcons(html);
    const jitCss = compileArbitraryTailwind(html);
    // Put utilities before authored styles so custom variables and overrides win.
    const utilities = `<style data-voo-tailwind-lite>${tailwindLite}\nbody{font-family:"Inter","Source Han Sans CN","Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;}[data-image-prompt]{min-height:120px;min-width:120px;}</style>${jitCss ? `<style data-voo-tailwind-jit>${jitCss}</style>` : ''}`;
    html = /<head\b[^>]*>/i.test(html)
      ? html.replace(/<head\b[^>]*>/i, head => head + utilities)
      : utilities + html;
    signal?.throwIfAborted();
    if (!this.iframe) {
      this.iframe = this.host.createElement('iframe');
      this.iframe.setAttribute('sandbox', 'allow-same-origin');
      this.iframe.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;border:0;pointer-events:none';
      this.host.body.append(this.iframe);
    }
    const iframe = this.iframe;
    iframe.style.width = `${frame.width}px`; iframe.style.height = `${viewportHeightForFrame(frame)}px`;
    await new Promise((resolve, reject) => {
      const finish = error => { clearTimeout(timer); iframe.onload = null; signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(); };
      const abort = () => finish(new DOMException('Aborted', 'AbortError'));
      const timer = setTimeout(() => finish(new Error('HTML layout timed out')), 8000);
      iframe.onload = () => finish(); signal?.addEventListener('abort', abort, { once: true });
      // CSP enforces offline rendering even if the model ignores its prompt.
      iframe.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'">${html}`;
    });
    const doc = iframe.contentDocument;
    await Promise.race([doc.fonts?.ready ?? Promise.resolve(), new Promise(resolve => setTimeout(resolve, 200))]);
    signal?.throwIfAborted();
    doc.body.getBoundingClientRect();
    return doc;
  }
  dispose() { this.iframe?.remove(); this.iframe = null; }
}
export async function renderHtml(html, frame, options = {}) {
  const renderer = options.renderer ?? new HtmlRenderer(options);
  return renderer.render(html, frame, options.signal);
}
