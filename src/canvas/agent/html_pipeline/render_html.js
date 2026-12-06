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

/** Offline JIT compiler for Tailwind arbitrary values, gradients, opacities, blurs and named palettes. */
export function compileArbitraryTailwind(html) {
  const rules = [];
  const seen = new Set();
  for (const match of String(html ?? '').matchAll(/\bclass\s*=\s*["']([^"']+)["']/gi)) {
    for (const rawToken of match[1].split(/\s+/)) {
      if (!rawToken || seen.has(rawToken)) continue;
      seen.add(rawToken);
      const token = rawToken.replace(/^[a-z0-9-]+:/, '');
      const sel = `.${escapeCssIdent(rawToken)}`;

      // 0a. Opacity utility: opacity-10, opacity-25, opacity-80
      const opMatch = token.match(/^opacity-(\d{1,3})$/);
      if (opMatch) {
        const alpha = Math.max(0, Math.min(100, Number(opMatch[1]))) / 100;
        rules.push(`${sel}{opacity:${alpha}}`);
        continue;
      }

      // 0b. Blur utility: blur-sm, blur-3xl, blur-[64px]
      const blurMatch = token.match(/^blur(?:-([a-z0-9]+|\[[^\]]+\]))?$/);
      if (blurMatch) {
        const key = blurMatch[1] ?? '';
        const blurVal = key.startsWith('[') ? key.slice(1, -1) : BLUR_SCALE[key];
        if (blurVal) {
          rules.push(`${sel}{filter:blur(${blurVal})}`);
          continue;
        }
      }

      // 0c. Gradient direction & stops: bg-gradient-to-r, from-[#00F0FF], via-purple-500/40, to-[#FF00AA]
      const gDirMatch = token.match(/^bg-gradient-to-(r|l|t|b|tr|tl|br|bl)$/);
      if (gDirMatch) {
        const dir = GRADIENT_DIRS[gDirMatch[1]];
        rules.push(`${sel}{background-image:linear-gradient(${dir},var(--tw-gradient-from,transparent),var(--tw-gradient-via,var(--tw-gradient-to,transparent)),var(--tw-gradient-to,transparent))}`);
        continue;
      }
      const gStopMatch = token.match(/^(from|via|to)-(\[[^\]]+\]|transparent|white|black|[a-z]+-\d{2,3})(?:\/(\d{1,3}))?$/);
      if (gStopMatch) {
        const [, stop, colorRaw, pct] = gStopMatch;
        const resolved = resolveColorToken(colorRaw, pct);
        if (resolved) {
          rules.push(`${sel}{--tw-gradient-${stop}:${resolved}}`);
          continue;
        }
      }
      if (token === 'bg-clip-text') {
        rules.push(`${sel}{-webkit-background-clip:text;background-clip:text}`);
        continue;
      }
      if (token === 'text-transparent') {
        rules.push(`${sel}{color:transparent}`);
        continue;
      }

      // 0d. Aspect ratio: aspect-square, aspect-video, aspect-[4/3], aspect-[16/9]
      if (token === 'aspect-square') { rules.push(`${sel}{aspect-ratio:1/1}`); continue; }
      if (token === 'aspect-video') { rules.push(`${sel}{aspect-ratio:16/9}`); continue; }
      const aspectMatch = token.match(/^aspect-\[([^\]]+)\]$/);
      if (aspectMatch) { rules.push(`${sel}{aspect-ratio:${aspectMatch[1].replace(/_/g, ' ')}}`); continue; }

      // 0e. Space between children: space-y-4, space-x-3, space-y-[20px]
      const spaceMatch = token.match(/^space-(x|y)-(\d+(?:\.\d+)?|\[[^\]]+\])$/);
      if (spaceMatch) {
        const [, axis, rawAmt] = spaceMatch;
        const val = rawAmt.startsWith('[') ? rawAmt.slice(1, -1) : `${Number(rawAmt) * 0.25}rem`;
        const prop = axis === 'y' ? 'margin-top' : 'margin-left';
        rules.push(`${sel}>:not([hidden])~:not([hidden]){${prop}:${val}}`);
        continue;
      }

      // 0f. Divide borders: divide-y, divide-x, divide-white/10, divide-[#...]/N
      if (token === 'divide-y') { rules.push(`${sel}>:not([hidden])~:not([hidden]){border-top-width:1px;border-top-style:solid}`); continue; }
      if (token === 'divide-x') { rules.push(`${sel}>:not([hidden])~:not([hidden]){border-left-width:1px;border-left-style:solid}`); continue; }
      const divColor = token.match(/^divide-(\[[^\]]+\]|white|black|[a-z]+-\d{2,3})(?:\/(\d{1,3}))?$/);
      if (divColor) {
        const resolved = resolveColorToken(divColor[1], divColor[2]);
        if (resolved) { rules.push(`${sel}>:not([hidden])~:not([hidden]){border-color:${resolved}}`); continue; }
      }

      // 0g. Ring outlines (mapped to crisp 1px/2px inset box-shadow or border): ring-1, ring-white/10, ring-[#...]/N
      if (token === 'ring' || token === 'ring-1') { rules.push(`${sel}{border-width:1px;border-style:solid}`); continue; }
      if (token === 'ring-2') { rules.push(`${sel}{border-width:2px;border-style:solid}`); continue; }
      const ringColor = token.match(/^ring-(\[[^\]]+\]|white|black|[a-z]+-\d{2,3})(?:\/(\d{1,3}))?$/);
      if (ringColor) {
        const resolved = resolveColorToken(ringColor[1], ringColor[2]);
        if (resolved) { rules.push(`${sel}{border-color:${resolved}}`); continue; }
      }

      // 0h. Bundled editorial font families & neo-brutalist arbitrary box shadows
      if (token === 'font-serif') { rules.push(`${sel}{font-family:"Playfair Display","Bitter",Georgia,serif}`); continue; }
      if (token === 'font-display') { rules.push(`${sel}{font-family:"Archivo Black",system-ui,sans-serif}`); continue; }
      if (token === 'font-hand') { rules.push(`${sel}{font-family:"Caveat",cursive}`); continue; }
      if (token === 'border-black') { rules.push(`${sel}{border-color:#000000}`); continue; }
      if (token === 'border-white') { rules.push(`${sel}{border-color:#ffffff}`); continue; }
      const shadowArb = token.match(/^shadow-\[([^\]]+)\]$/);
      if (shadowArb) { rules.push(`${sel}{box-shadow:${shadowArb[1].replace(/_/g, ' ')}}`); continue; }

      // 1. White/black with opacity slash: bg-white/5, border-white/10, text-white/70
      const wbMatch = token.match(/^(bg|text|border)-(white|black)\/(\d{1,3})$/);
      if (wbMatch) {
        const [, prefix, base, pct] = wbMatch;
        const alpha = Math.max(0, Math.min(100, Number(pct))) / 100;
        const rgb = base === 'white' ? '255,255,255' : '0,0,0';
        rules.push(`${sel}{${COLOR_PROP[prefix]}:rgba(${rgb},${alpha})}`);
        continue;
      }

      // 1b. Named palette with optional /opacity: bg-emerald-400/10, text-cyan-400, border-neutral-800/60
      const palMatch = token.match(/^(bg|text|border)-([a-z]+)-(\d{2,3})(?:\/(\d{1,3}))?$/);
      if (palMatch) {
        const [, prefix, hue, shade, pct] = palMatch;
        const hex = NAMED_PALETTE[hue]?.[Number(shade)];
        if (hex) {
          const cssVal = pct ? hexToRgba(hex, Math.max(0, Math.min(100, Number(pct))) / 100) || hex : hex;
          rules.push(`${sel}{${COLOR_PROP[prefix]}:${cssVal}}`);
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
          rules.push(`${sel}{${COLOR_PROP[prefix]}:${cssVal}}`);
          continue;
        }
        if (prefix === 'text') {
          rules.push(`${sel}{font-size:${val}}`);
          continue;
        }
        if (prefix === 'border') {
          rules.push(`${sel}{border-width:${val}}`);
          continue;
        }
      }
      if (prefix === 'px') { rules.push(`${sel}{padding-left:${val};padding-right:${val}}`); continue; }
      if (prefix === 'py') { rules.push(`${sel}{padding-top:${val};padding-bottom:${val}}`); continue; }
      if (prefix === 'mx') { rules.push(`${sel}{margin-left:${val};margin-right:${val}}`); continue; }
      if (prefix === 'my') { rules.push(`${sel}{margin-top:${val};margin-bottom:${val}}`); continue; }
      if (prefix === 'grid-cols') { rules.push(`${sel}{grid-template-columns:${val}}`); continue; }
      if (prefix === 'grid-rows') { rules.push(`${sel}{grid-template-rows:${val}}`); continue; }
      if (SIZE_PROP[prefix]) {
        rules.push(`${sel}{${SIZE_PROP[prefix]}:${val}}`);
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
    const utilities = `<style data-voo-tailwind-lite>${tailwindLite}\n[data-image-prompt]{min-height:120px;min-width:120px;}</style>${jitCss ? `<style data-voo-tailwind-jit>${jitCss}</style>` : ''}`;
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
    iframe.style.width = `${frame.width}px`; iframe.style.height = `${frame.height}px`;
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
