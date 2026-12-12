import { ASTRA_DIRECTION, isAstraDesign } from '../astra-design.js';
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
const FIXED_RATIO_BRIEF_RE = /\b(?:poster|flyer|slide|deck|keynote|ppt|banner|cover|thumbnail|card|badge|widget|modal|dashboard|console|admin|brand\s+(?:board|sheet|identity|guidelines|manual)|vi\s*(?:board|sheet|manual)|album cover|vinyl sleeve)\b|(?:海报|展讯|幻灯片|演示文稿|PPT|横幅|通栏|封面|唱片|专辑|小红书|卡片|弹窗|仪表盘|看板|控制台|大屏|品牌\s*VI|视觉识别|品牌规范|品牌手册|规范板|发布会.*页)/i;
const MOBILE_FORMAT_RE = /\b(?:mobile|ios|iphone|android|phone|app\s+(?:screen|home|ui|page|design))\b|(?:手机|移动端|小程序|App\s*(?:界面|首页|页面|端)|手机端)/i;
// Standalone small components keep the card craft instructions; an explicit
// mobile/phone brief still wins, and the width heuristic below stays for
// everything else (a 360px poster is still treated as a mobile layout).
const CARD_FORMAT_RE = /\b(?:card|widget|modal|dialog|popover|toast|tooltip|badge|button|form|login|sign\s*in|pricing|profile|player|component)\b|(?:卡片|卡面|小组件|小部件|弹窗|弹框|对话框|浮层|气泡|提示框|徽章|按钮|表单|登录|注册|定价|个人资料|播放器|组件)/i;
const DASHBOARD_FORMAT_RE = /\b(?:dashboard|console|admin|analytics|telemetry|workspace ui|control panel)\b|(?:仪表盘|看板|控制台|大屏|后台|中控|监测面板)/i;
const SLIDE_FORMAT_RE = /\b(?:slide|deck|presentation|pitch|keynote|ppt)\b|(?:幻灯片|演示文稿|PPT|汇报|发布会.*页|路演)/i;
const BRAND_BOARD_FORMAT_RE = /\b(?:brand\s+(?:board|sheet|identity|guidelines|manual|system)|vi\s*(?:board|sheet|manual|system))\b|(?:品牌\s*VI|视觉识别|品牌规范|品牌手册|规范板|设计规范板|VI\s*规范)/i;
const POSTER_FORMAT_RE = /\b(?:poster|flyer|cover|album cover|vinyl\s+(?:sleeve|cover)|invitation|social post|banner)\b|(?:海报|展讯|封面|唱片封面|专辑封面|黑胶封面|传单|邀请函|小红书)/i;

function compactCssVars(vars) {
  const out = {};
  for (const [k, v] of Object.entries(vars || {})) {
    if (
      k.startsWith('--ds-colors-') ||
      k.startsWith('--ds-typography-font-') ||
      k === '--ds-roundness-sm' ||
      k === '--ds-roundness-md' ||
      k === '--ds-roundness-lg'
    ) {
      out[k] = v;
    }
  }
  return out;
}

function compactDirectionForPrompt(direction) {
  if (!direction || typeof direction !== 'object') return direction;
  const ds = direction.designSystem;
  if (!ds || typeof ds !== 'object') return direction;
  const trimmedNotes = String(ds.designMd || '')
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('Style UI with Tailwind'))
    .join(' ')
    .slice(0, 320);
  return {
    id: direction.id,
    name: direction.name,
    mood: direction.mood,
    layoutIdea: direction.layoutIdea,
    designSystem: {
      id: ds.id,
      name: ds.name,
      colorMode: ds.colorMode,
      colors: ds.colors,
      typography: {
        fontHeadline: ds.typography?.fontHeadline,
        fontBody: ds.typography?.fontBody,
        fontLabel: ds.typography?.fontLabel,
      },
      roundness: ds.roundness,
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
    },
  };
}

const AWWWARDS_CRAFT_SIGNATURES =
  'Awwwards Craft Signatures (MAKE IT EXTRAORDINARY — NEVER ORDINARY OR BOOTSTRAP-LIKE): ' +
  '(1) BANNED DEFAULT TEMPLATE: NEVER output the boring generic pattern "timid 48px centered title + button -> 3 equal square cards -> 50/50 text+image -> 2 equal bordered cards -> plain black footer". ' +
  '(2) MONUMENTAL SCALE TENSION: On desktop heroes, set the main headline at commanding scale (text-[84px]..text-[124px], leading-[0.94], tracking-[-0.04em]) paired with sparse 12–13px tabular metadata labels (issue number, city, year, coordinates) so display-to-body ratio is 6:1–9:1. ' +
  '(3) ASYMMETRIC SECTION RHYTHM: Switch geometry every single band — combine asymmetric offset gallery plates (e.g. w-[58%] tall h-[520px] photo beside w-[36%] pt-24 shorter h-[340px] photo), 50/50 edge-to-edge split screens, 2:1 + 1:1 modular bento with 1 bold signal-accent color tile, 1px hairline-divided editorial index rows (01..06 with aligned specs/prices), and oversized tabular metric strips (text-[68px]..text-[84px] figures divided by crisp 1px vertical rules). Never repeat two equal-card rows! ' +
  '(4) DRAMATIC POLARITY INVERSION BAND: Build at least ONE full-bleed high-contrast rhythm-break band across the page (e.g. deep obsidian/espresso/cobalt/vermilion slab cutting across a light ground, or crisp light monograph band cutting across a dark page) holding an oversized editorial pull-quote (text-[42px]..text-[56px]) or a panoramic widescreen photo plate with bottom dark scrim and crisp white typography. ' +
  '(5) RICH EDITORIAL DEPTH (5–6 FULL BANDS): Deliver a complete, gallery-grade multi-section webpage with crisp 1px architectural rules, generous whitespace (py-24..py-28, px-14..px-16), authentic domain copy, 1–2 bespoke brand emblem/crest/editorial vector illustration slots using empty <div data-vector-prompt="minimalist flat geometric emblem of ..., bold clean lines, 2 colors, centered, no text" class="w-[64px] h-[64px] shrink-0"></div> (auto-vectorized by Unlimited-SVG into studio-grade editable vector paths; reserve small 16–24px UI icons for Lucide data-lucide or simple 1-color <svg>), and strictly 3–6 high-impact leaf <div data-image-prompt="..."> photo slots reserved for hero, feature, and gallery plates (never spam data-image-prompt onto 6–10 tiny repetitive catalog cards — style dense menu/spec strips with bold solid color blocks, crisp typography, or minimal dividers instead; zero empty placeholder boxes, zero <script> tags). ' +
  '(6) SIGNATURE MONUMENTAL FOOTER & PURE LANGUAGE: Crown the footer with an oversized brand display wordmark (text-[96px]..text-[148px] leading-none tracking-tight) above a clean hairline utility row (address, hours, links, email). Write copy purely in the user’s language — when writing Chinese, keep every sentence idiomatic Chinese without stray mid-sentence English words (e.g. write "灯光多亮" not "灯 powerful").';

const PURE_LANGUAGE_RULE =
  'Write copy purely in the user’s language — when writing Chinese, keep every sentence idiomatic Chinese without stray mid-sentence English words (e.g. write "灯光多亮" not "灯 powerful").';

const VECTOR_AND_IMAGE_SLOTS_RULE =
  'Use 1–2 bespoke brand emblem/crest/illustration slots via empty <div data-vector-prompt="minimalist flat geometric emblem of ..., bold crisp shapes, 2 solid colors, centered, no text" class="w-[64px] h-[64px] shrink-0"></div> (auto-vectorized by Unlimited-SVG into studio-grade editable vector paths; reserve small 16–24px UI icons for Lucide data-lucide or simple 1-color <svg>), and purposeful leaf <div data-image-prompt="..."> photo slots (zero empty placeholder boxes, zero <script> tags).';

const FORMAT_CRAFT_SIGNATURES = {
  poster:
    'Gallery-Grade Print Poster / Cover Craft Signatures (ZERO website navbar, ZERO website footer!): ' +
    '(1) FULL-BLEED GRAPHIC ARCHITECTURE: Compose ONE unforgettable framed print piece (Swiss International, Risograph, Bauhaus, or Art Monograph) with dramatic figure-ground tension, bold asymmetric grid lines or geometric color fields, and unmistakable gallery-wall presence. ' +
    '(2) MONUMENTAL TYPOGRAPHIC SCALE: Command the poster with oversized expressive display typography (text-[88px]..text-[156px], leading-[0.88], tracking-[-0.04em]) contrasted against razor-sharp 12–14px tabular metadata (edition number, dates, venue, coordinates, curators). ' +
    '(3) FOCAL ARTWORK: Feature 1 striking art-directed photograph (<div data-image-prompt="...">) or 1 prominent bespoke vector emblem/illustration (<div data-vector-prompt="...">, 180px–360px, vectorized by Unlimited-SVG) as the unmistakable visual anchor — never clutter a poster with website cards or signup buttons. ' +
    '(4) COLOPHON & EDGE DISCIPLINE: Anchor secondary details (dates, venue, sponsors, edition stamp) in crisp 1px rule-divided typographic strips near the top/bottom margins with generous breathing room. ' + PURE_LANGUAGE_RULE,
  mobile:
    'Apple Design Award Mobile App Craft Signatures (390px NATIVE APP — ZERO desktop navbar, ZERO website footer!): ' +
    '(1) AUTHENTIC MOBILE PROPORTIONS: Design strictly for a 390px handheld viewport (px-5 gutters, compact text-[26px]..text-[34px] screen title, 14–15px body, 11–12px tabular metadata — NEVER desktop 90px headlines or 6-band web footers). ' +
    '(2) CRISP APP CHROME: Start with a clean minimal top status/app header (time/greeting or screen title + 1–2 compact circular Lucide icon actions), and finish with a clean docked bottom tab bar (4–5 Lucide icons + concise 2-char labels) separated by a 1px hairline. ' +
    '(3) FOCAL INTERACTIVE HIERARCHY: Build 1 tactile hero card (e.g. featured item, balance/playback card, or quick-order visual with a bright <div data-image-prompt="..."> photo), a horizontal category/filter pill row, and 2–4 clean Auto Layout list/grid cards with aligned prices/stats and crisp touch targets. ' +
    '(4) BREATHABLE TACTILITY: Use subtle 1px borders, clean 16–20px rounded cards, generous inner padding (p-4..p-5), and clear visual polarity. ' + PURE_LANGUAGE_RULE,
  slide:
    'Pentagram / Apple Keynote Slide Craft Signatures (16:9 WIDESCREEN — ZERO website navbar, ZERO website footer!): ' +
    '(1) ONE UNFORGETTABLE IDEA PER SLIDE: Fill the 16:9 stage cleanly with a bold asymmetric layout (e.g. 48/52 editorial split, dramatic full-bleed dark-scrim stage, or monumental 3-metric architectural ledger) and generous negative space (>= 30% open breathing room). ' +
    '(2) SLIDE CHROME ONLY: Use a single crisp top metadata hairline (chapter tag on left, tabular slide number "01 / 12" on right) and optional subtle bottom footnote — NEVER website menus, login buttons, or footers. ' +
    '(3) EXECUTIVE SCALE: Pair one commanding thesis headline (text-[56px]..text-[84px], leading-[0.98], tracking-[-0.03em]) with at most 3 oversized tabular proof figures (text-[48px]..text-[64px]) or 3 ultra-concise architectural callouts, plus 1 dramatic high-craft visual (<div data-image-prompt="..."> or <div data-vector-prompt="...">). ' + PURE_LANGUAGE_RULE,
  dashboard:
    'Linear / Teenage Engineering Pro Dashboard Craft Signatures (SINGLE-VIEWPORT SOFTWARE UI — ZERO marketing hero, ZERO website footer!): ' +
    '(1) AUTHENTIC APPLICATION SHELL: Build a crisp desktop software viewport with a slim left navigation rail (64px icon rail or 216px structured nav with Lucide icons + active indicator) and a compact 52px top command/status bar (view title, date/filter pills, primary action). ' +
    '(2) MODULAR ASYMMETRIC BENTO GRID: Organize the workspace into 1px hairline-bordered operational panels of varied widths (e.g. 3–4 compact KPI metric tiles with tabular-nums + delta badges, 1 wide primary analytics panel with clean monochrome inline <svg> line/area/bar/waveform chart, 1 right-rail live feed/control panel, and 1 crisp structured status table). ' +
    '(3) HIGH-DENSITY CLARITY: Keep labels crisp (11–13px mono/sans), numbers strictly tabular-nums, status indicators restrained (1 primary signal accent + semantic green/amber/red dots), and zero decorative clutter or marketing fluff. ' + PURE_LANGUAGE_RULE,
  brandBoard:
    'Pentagram / Studio Dumbar Brand Identity Presentation Board Craft Signatures (SINGLE STUDIO BOARD — ZERO website navbar, ZERO website footer!): ' +
    '(1) ASYMMETRIC SPECIMEN BENTO GRID: Arrange a crisp 1px-ruled editorial presentation sheet showcasing a complete cohesive visual identity at a glance across 5–6 balanced tiles. ' +
    '(2) REAL UNLIMITED-SVG BRAND EMBLEM LOCKUPS: Feature the primary brand emblem as a prominent <div data-vector-prompt="minimalist flat geometric brand logo emblem of ..., bold crisp silhouette, 2 solid colors, centered, no text" class="w-[140px] h-[140px] shrink-0"></div> (auto-vectorized by Unlimited-SVG!) paired with the brand wordmark on both primary ground and inverted polarity lockup tiles. ' +
    '(3) COLOR + TYPE SYSTEM: Include crisp architectural color swatches labeled with real HEX / RGB / Pantone names, plus a bold typography specimen tile showing large "Aa / 永" glyphs and display/body/mono hierarchy. ' +
    '(4) REAL-WORLD APPLICATION PLATES: Include 1–2 tactile studio mockup photo tiles (<div data-image-prompt="..."> — e.g. embossed packaging, tote bag, architectural signage, or stationery in crisp studio daylight). ' + PURE_LANGUAGE_RULE,
  card:
    'Tactile Precision UI Card / Widget Craft Signatures (SELF-CONTAINED COMPONENT — ZERO page chrome!): ' +
    '(1) COMPLETE FOCAL COMPOSITION: Fill the compact card cleanly with clear surface depth, crisp 1px edge border, balanced padding (p-5..p-6), 1 unmistakable visual focal point (album art / product photo via <div data-image-prompt="..."> or clean vector mark), tight typography hierarchy, and crisp Lucide interactive controls. ' + PURE_LANGUAGE_RULE,
  website: AWWWARDS_CRAFT_SIGNATURES,
};

export function detectDesignFormat(brief, frame = {}) {
  const text = String(brief || '');
  const cut = text.search(/\n\s*(?:Active design skills\b|###\s*Skill:|Style notes:)/i);
  const head = (cut >= 0 ? text.slice(0, cut) : text).trim();
  const w = Number(frame?.width) || 1440;
  const h = Number(frame?.height) || 960;
  if (MOBILE_FORMAT_RE.test(head)) return 'mobile';
  if (CARD_FORMAT_RE.test(head) && w <= 640 && h <= 720) return 'card';
  if (w <= 460) return 'mobile';
  if (BRAND_BOARD_FORMAT_RE.test(head)) return 'brandBoard';
  if (DASHBOARD_FORMAT_RE.test(head)) return 'dashboard';
  if (SLIDE_FORMAT_RE.test(head)) return 'slide';
  if (POSTER_FORMAT_RE.test(head)) return 'poster';
  if (w <= 640 && h <= 720) return 'card';
  return 'website';
}

export async function generateHtml({ brief, frame, direction, streamStep, config, signal, onSnapshot = () => {}, visualReferences = [] }) {
  const vars = compactCssVars(designSystemToCssVars(direction.designSystem));
  const astra = isAstraDesign(config?.model);
  const ds = direction.designSystem;
  const slimDirection = compactDirectionForPrompt(astra && ds?.designMd
    ? { ...direction, designSystem: { ...ds, designMd: ds.designMd.replace(UI_RULES, '') } } : direction);
  const references = visualReferences.filter((image) => typeof image?.dataUrl === 'string' && image.dataUrl.startsWith('data:image/'));
  const format = detectDesignFormat(brief, frame);
  const isFixedRatio =
    format !== 'website' && format !== 'mobile'
      ? (frame?.height || 0) <= 1600
      : FIXED_RATIO_BRIEF_RE.test(String(brief || '')) && (frame?.height || 0) <= 1600;
  const craftSignatures = astra ? ASTRA_DIRECTION : FORMAT_CRAFT_SIGNATURES[format] || AWWWARDS_CRAFT_SIGNATURES;
  const lead = references.length
    ? 'Reconstruct the visual references as ONE complete self-contained HTML design, then refine it to match the written brief.'
    : 'You are an award-winning creative director and design engineer. Design and code ONE unforgettable, gallery-grade self-contained HTML design tailored strictly to the requested medium and written brief with unmistakable visual authority.';
  const sizingRule =
    format === 'mobile'
      ? `Mobile app viewport ${frame.width}x${frame.height}px (body: width:${frame.width}px; min-height:${frame.height}px; height:auto; margin:0; display:flex; flex-direction:column). Keep all UI strictly inside ${frame.width}px width with px-5 gutters; dock a clean bottom tab bar and NEVER add desktop navbars or website footers.`
      : isFixedRatio
        ? `Fixed print/frame viewport ${frame.width}x${frame.height}px (body: width:${frame.width}px; height:${frame.height}px; margin:0; overflow:hidden; display:flex; flex-direction:column). Keep every single element cleanly composed inside ${frame.width}x${frame.height}px with ZERO vertical overflow and ZERO website navbar/footer chrome.`
        : `Target width ${frame.width}px with Auto Layout vertical flow (body: width:${frame.width}px; height:auto; margin:0; display:flex; flex-direction:column). NEVER lock body, content sections, cards, footers, or buttons to rigid fixed pixel heights, min-height:2400px, min-h-screen, h-screen, 100vh, or overflow:hidden — let vertical Auto Layout hug content and flow downward naturally with generous spacing! Use explicit height/aspect ONLY on full-bleed hero frames (e.g. min-h-[680px] max-h-[860px]) and photo slots; keep every button, pill, nav link, and badge hug-sized via inline-flex + padding (zero hardcoded button width/height so labels never clip).`;
  const system = `${lead} Output ONLY raw HTML starting with <!DOCTYPE html><html><head><style>...</style></head><body>...</body></html> — no prose or explanation before or after. Match ALL headings, navigation, body copy, specs, labels, buttons, and captions strictly to the user brief's language (if the brief is in Chinese, write natural Chinese copy; never switch the page into Japanese, Portuguese, or another language just because a place name is mentioned). Keep typography, layout, shapes, and controls editable. For photographs or complex illustrations that do not translate well to editable vectors, ALWAYS use empty <div data-image-prompt="..."> slots (NEVER use <img src="http...">, picsum.photos, unsplash, or CSS background-image:url(http...) — offline rendering blocks all external image URLs!) so they become independent PNG layers. ${VECTOR_AND_IMAGE_SLOTS_RULE} ${sizingRule} ${craftSignatures} Use Tailwind utility classes for layout, spacing, colors and typography. The offline utility stylesheet is provided by the renderer. Reserve <style> strictly for the compact :root CSS variables below and rare gradients/borders. ZERO <script> tags, JavaScript, Firebase, MathJax, network, CDN, @import, external fonts or external images. Core CSS variables: ${JSON.stringify(vars)}. Write real polished copy matching the exact format. Give EVERY element a unique stable data-voo-id. For UI, build containers, bars, cards, lists and button groups from nested flex (flex-col / flex-row) containers with gap-* and p-* (prefer flex + gap over CSS margins mt-/mb- or 2D grid); these are imported as native editable Auto Layout frames. Use normal flow, gap and padding for content; reserve absolute positioning for intentional overlays. Use Auto Layout for interface structure while letting graphic posters/covers compose boldly. ${astra ? '' : UI_RULES} Direction: ${JSON.stringify(slimDirection)}.`;
  const emitter = createSnapshotEmitter(onSnapshot);
  let buffer = '';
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
