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

/** Offline JIT compiler for Tailwind arbitrary values (bg-[#0B0D0C], text-[56px], border-white/10, etc.). */
export function compileArbitraryTailwind(html) {
  const rules = [];
  const seen = new Set();
  for (const match of String(html ?? '').matchAll(/\bclass\s*=\s*["']([^"']+)["']/gi)) {
    for (const rawToken of match[1].split(/\s+/)) {
      if (!rawToken || seen.has(rawToken)) continue;
      seen.add(rawToken);
      const token = rawToken.replace(/^[a-z0-9-]+:/, '');
      const sel = `.${escapeCssIdent(rawToken)}`;

      // 1. White/black with opacity slash: bg-white/5, border-white/10, text-white/70
      const wbMatch = token.match(/^(bg|text|border)-(white|black)\/(\d{1,3})$/);
      if (wbMatch) {
        const [, prefix, base, pct] = wbMatch;
        const alpha = Math.max(0, Math.min(100, Number(pct))) / 100;
        const rgb = base === 'white' ? '255,255,255' : '0,0,0';
        rules.push(`${sel}{${COLOR_PROP[prefix]}:rgba(${rgb},${alpha})}`);
        continue;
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
    const utilities = `<style data-voo-tailwind-lite>${tailwindLite}</style>${jitCss ? `<style data-voo-tailwind-jit>${jitCss}</style>` : ''}`;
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
