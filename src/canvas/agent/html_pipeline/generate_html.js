import { UI_RULES } from './rules.js';
import { designSystemToCssVars } from '../design_system/apply.js';
import { stripFences } from './json_call.js';
const voids = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
export function closeSnapshot(raw, { allowFragment = false } = {}) {
  let html = stripFences(raw).replace(/<!--[^]*?(?:-->|$)/g, '');
  // Never expose an unfinished tag or raw CSS rule to the layout engine.
  const lastOpen = html.lastIndexOf('<');
  if (lastOpen > html.lastIndexOf('>')) html = html.slice(0, lastOpen);
  const stack = [];
  const tags = /<\/?([a-z][\w:-]*)\b[^>]*>/gi;
  for (const match of html.matchAll(tags)) {
    const name = match[1].toLowerCase();
    if (match[0][1] === '/') { const i = stack.lastIndexOf(name); if (i >= 0) stack.splice(i); }
    else if (!voids.has(name) && !match[0].endsWith('/>')) stack.push(name);
  }
  if (stack.includes('style') || stack.includes('script')) return null;
  const closed = html + stack.reverse().map(name => `</${name}>`).join('');
  if (!/<body\b/i.test(closed)) {
    if (allowFragment && /<(?:div|main|section|article|header|footer|nav|aside|svg)\b/i.test(closed)) {
      return `<!DOCTYPE html><html><body style="margin:0">${closed}</body></html>`;
    }
    return null;
  }
  return closed;
}
export function createSnapshotEmitter(onSnapshot, now = Date.now) {
  let last = -Infinity, valid = null;
  return { push(raw, final = false) {
    if (!final && now() - last < 300) return;
    const snapshot = closeSnapshot(raw);
    if (snapshot) valid = snapshot;
    if (valid) { last = now(); onSnapshot(valid, { final }); }
  }, get lastValid() { return valid; } };
}
const FIXED_RATIO_BRIEF_RE = /\b(?:poster|flyer|slide|deck|keynote|ppt|banner|cover|thumbnail|card|badge|widget|modal)\b|(?:海报|展讯|幻灯片|演示文稿|横幅|通栏|封面|小红书|卡片|弹窗)/i;

export async function generateHtml({ brief, frame, direction, streamStep, config, signal, onSnapshot = () => {}, visualReferences = [] }) {
  const vars = designSystemToCssVars(direction.designSystem);
  const isFixedRatio = FIXED_RATIO_BRIEF_RE.test(String(brief || '')) && (frame?.height || 0) <= 1600;
  const sizingRule = isFixedRatio
    ? `Fixed print/frame viewport ${frame.width}x${frame.height}px. Body margin:0; keep every element inside the frame.`
    : `Target width ${frame.width}px with Auto Layout vertical flow (body: width:${frame.width}px; height:auto; margin:0; display:flex; flex-direction:column). NEVER lock body, content sections, cards, footers, or buttons to rigid fixed pixel heights, min-height:2400px, min-h-screen, h-screen, 100vh, or overflow:hidden — let vertical Auto Layout hug content and flow downward naturally with generous spacing! Use explicit height/aspect ONLY on full-bleed hero frames (e.g. min-h-[680px] max-h-[860px]) and photo slots; keep every button, pill, nav link, and badge hug-sized via inline-flex + padding (zero hardcoded button width/height so labels never clip).`;
  const system = `Reconstruct the visual references as ONE complete self-contained HTML design, then refine it to match the written brief. Output ONLY raw HTML starting with <!DOCTYPE html><html><head><style>...</style></head><body>...</body></html> — no prose or explanation before or after. Match ALL headings, navigation, body copy, specs, labels, buttons, and footer copy strictly to the user brief's language (if the brief is in Chinese, write natural Chinese copy; never switch the page into Japanese, Portuguese, or another language just because a place name is mentioned). Keep typography, layout, shapes, and controls editable. For photographs or complex illustrations that do not translate well to editable vectors, ALWAYS use empty <div data-image-prompt="..."> slots (NEVER use <img src="http...">, picsum.photos, unsplash, or CSS background-image:url(http...) — offline rendering blocks all external image URLs!) so they become independent PNG layers. ${sizingRule} Use Tailwind utility classes for layout, spacing, colors and typography. The offline utility stylesheet is provided by the renderer. Reserve style blocks for :root CSS variables and rare custom styles unsupported by utilities. No JavaScript, network, CDN, imports, external fonts or images. Use local fallback fonts. CSS variables: ${JSON.stringify(vars)}. Define these on :root and use them. Real polished copy, every brief section in top-down order. Give EVERY element a unique stable data-voo-id. For UI, build the page root, sections, navigation/toolbars, card content, forms, repeated lists and button groups from nested flex (flex-col / flex-row) containers with gap-* and p-* (prefer flex + gap over CSS margins mt-/mb- or 2D grid); these are imported as native editable Auto Layout frames. Use normal flow, gap and padding for content; reserve absolute positioning for intentional overlays. Use Auto Layout for interface structure but keep free-form poster/art composition unconstrained. ${UI_RULES} Direction: ${JSON.stringify(direction)}.`;
  const emitter = createSnapshotEmitter(onSnapshot);
  let buffer = '';
  const references = visualReferences.filter((image) => typeof image?.dataUrl === 'string' && image.dataUrl.startsWith('data:image/'));
  const userContent = references.length
    ? [
        { type: 'text', text: brief },
        ...references.map((image) => ({ type: 'image_url', image_url: { url: image.dataUrl } })),
      ]
    : brief;
  const result = await streamStep({ config, messages: [{ role: 'system', content: system }, { role: 'user', content: userContent }], tools: [], signal, onText: text => {
    // API transport emits accumulated text; CLI transport emits deltas.
    buffer = streamStep.textMode === 'delta' ? buffer + text : text.startsWith(buffer) ? text : buffer + text;
    emitter.push(buffer);
  } });
  signal?.throwIfAborted();
  const html = stripFences(result.text || buffer);
  const finalHtml = closeSnapshot(html, { allowFragment: true });
  if (!finalHtml) {
    const preview = html.slice(0, 120).replace(/\s+/g, ' ').trim();
    throw new Error(
      preview
        ? `Model did not return a complete HTML page (${preview})`
        : 'Model did not return a complete HTML page (empty response)',
    );
  }
  emitter.push(finalHtml, true);
  return { html: finalHtml, trace: [{ prompt: system, raw: finalHtml, errors: [] }] };
}
