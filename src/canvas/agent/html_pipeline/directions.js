import { isAstraDesign, ASTRA_DIRECTION } from '../astra-design.js';
import { UI_RULES } from './rules.js';
import { callJson } from './json_call.js';
import { validateDesignSystem } from '../design_system/schema.js';
import { DESIGN_SYSTEM_PRESETS } from '../design_system/from_style_kit.js';
import { detectDesignFormat } from './generate_html.js';
export function validateDirections(value, { minCount = 2, includeRules = true } = {}) {
  const errors = [];
  if (!Array.isArray(value) || value.length < minCount || value.length > 3) {
    return { ok: false, errors: [minCount === 1 ? 'Expected 1–3 directions' : 'Expected 2–3 directions'] };
  }
  const ids = new Set();
  const directions = value.map((d, i) => {
    for (const k of ['id', 'name', 'mood', 'layoutIdea']) if (typeof d?.[k] !== 'string' || !d[k].trim()) errors.push(`${i}.${k}: required string`);
    if (ids.has(d?.id)) errors.push('Direction IDs must be unique'); ids.add(d?.id);
    const ds = validateDesignSystem(d?.designSystem); errors.push(...ds.errors.map(e => `${i}.${e}`));
    return { ...d, designSystem: ds.value && includeRules ? { ...ds.value, designMd: `${UI_RULES}\n${ds.value.designMd}`.slice(0, 4000) } : ds.value };
  });
  return { ok: !errors.length, value: directions, errors };
}
const DIVERSE_PRESET_IDS = ['swiss-grid', 'bento-showcase', 'playful-color', 'warm-artisan'];

function compactPresetSample(preset) {
  if (!preset || typeof preset !== 'object') return preset;
  // Never repeat the 4,000-char UI_RULES wall inside each preset example;
  // keeping samples lean prevents local 32K models from silently failing JSON validation.
  const firstNote = String(preset.designMd || '').replace(UI_RULES, '')
    .split('\n')
    .find((line) => line.trim() && !line.startsWith('Style UI with Tailwind')) || preset.name;
  return { ...preset, designMd: firstNote.slice(0, 140) };
}

const FORMAT_ARCHETYPE_INSTRUCTIONS = {
  poster: (w, h) =>
    `Commit layoutIdea to ONE gallery-grade single-canvas ${w}x${h} print poster / album sleeve composition (STRICTLY ZERO website navbar, ZERO scrolling sections, ZERO website footer!). Explicitly specify: 1) graphic composition archetype (Swiss International typographic grid, Bauhaus geometric color-block field, high-contrast Risograph print, or stark minimalist vinyl sleeve), 2) monumental display typography placement & scale (88–156px), 3) focal artwork anchor (1 art-directed photograph or 1 prominent Unlimited-SVG vector emblem/geometric motif), 4) crisp 1px rule-divided date/venue/edition colophon strip, and 5) bold print-ink palette derived from the theme (NO generic beige webpage templates; use bold grotesque sans / mono unless classical serif fits the subject).`,
  mobile: (w, h) =>
    `Commit layoutIdea to ONE authentic ${w}x${h} native mobile app screen (STRICTLY ZERO desktop navbar, ZERO website footer!). Explicitly specify: 1) compact mobile top header (status/title + 1–2 circular Lucide icon actions), 2) 1 tactile focal card with a bright studio photo, 3) horizontal filter/category pill bar, 4) clean Auto Layout list or 2-col card section with tabular prices/metrics, 5) docked bottom tab bar (4–5 icons + concise labels), and 6) cohesive daylight or dark app surface palette + crisp grotesque sans + mono typography.`,
  slide: (w, h) =>
    `Commit layoutIdea to ONE unforgettable single-canvas 16:9 (${w}x${h}) Apple/Pentagram Keynote presentation slide (STRICTLY ZERO website navbar, ZERO scrolling multi-band sections, ZERO website footer! EVERYTHING must fit inside ${w}x${h}px!). Explicitly specify: 1) minimal slide top hairline (chapter tag left + tabular "01 / 12" slide index right), 2) asymmetric single-screen stage composition with >=30% negative space (e.g. 46/54 headline+metrics vs macro product photo or dark architectural keynote split), 3) one commanding thesis headline (56–84px) + at most 3 oversized tabular proof metrics, and 4) crisp grotesque sans + mono palette matching the product material.`,
  dashboard: (w, h) =>
    `Commit layoutIdea to ONE crisp single-viewport ${w}x${h} Linear / Teenage Engineering pro software dashboard (STRICTLY ZERO marketing hero, ZERO website navbar, ZERO website footer!). Explicitly specify: 1) slim left navigation rail + compact 52px top command/status bar, 2) asymmetric modular bento grid of 1px hairline-bordered panels (3–4 compact KPI tiles with tabular-nums, 1 wide primary analytics/waveform SVG chart panel, 1 right-rail live telemetry/controls panel, and 1 crisp structured status table), and 3) restrained high-contrast studio palette + clean grotesque sans & tabular monospace typography.`,
  brandBoard: (w, h) =>
    `Commit layoutIdea to ONE single-canvas ${w}x${h} Pentagram-style Brand Identity VI specification board (STRICTLY ZERO website navbar, ZERO scrolling webpage bands, ZERO website footer!). Explicitly specify: 1) asymmetric 1px-ruled editorial specimen bento sheet (5–6 balanced tiles inside ${w}x${h}px), 2) primary & inverted polarity brand mark lockups featuring a prominent Unlimited-SVG vector emblem slot paired with the brand wordmark, 3) architectural HEX/RGB color swatch strips, 4) typography specimen ladder ("Aa / 永" + headline/body/mono hierarchy), and 5) 1–2 real-world packaging/signage studio photo tiles.`,
  card: (w, h) =>
    `Commit layoutIdea to ONE tactile, self-contained ${w}x${h} UI card/widget (ZERO page chrome, ZERO navbar/footer) with a crisp 1px border, clear visual focal point, sharp typographic hierarchy, and clean interactive controls.`,
  website: () =>
    'Commit layoutIdea to ONE bold, Awwwards Site-of-the-Day 6-band architectural choreography tailored to the subject (STRICTLY BAN generic Squarespace templates like centered-title -> 3-equal-square-cards -> text/img-split -> 2-equal-cards -> plain-footer!). Pick ONE distinct form: (A) 50/50 vertical split-screen atelier with full-bleed photo half, (B) monumental edge-to-edge Swiss broadsheet masthead with 1px rule grid and no photo hero, (C) airy asymmetric museum lookbook with staggered contrasting-ratio plates (60%/38% offset), (D) modular industrial hardware bento stage (2:1 wide + 1:1 signal-color metric + macro detail), (E) framed 1px/2px contact-sheet specimen matrix (01A–06A), (F) saturated graphic poster / neo-brutalist web with crisp 2px ink borders, (G) warm magazine spread with oversized dark pull-quote interlude, or (H) widescreen cinema chapter scrollytelling with 21:9 stills. Inside layoutIdea, explicitly name: 1) nav style, 2) hero geometry & monumental 96–132px display type treatment, 3) exact asymmetric section sequence with contrasting ratios (no two consecutive equal grids), 4) ONE full-bleed polarity-inverted contrast band (dark slab on light site or light monograph on dark site), 5) a giant footer wordmark band, and 6) cohesive daylight/studio or nocturnal color palette derived from real physical materials (NEVER default every site to #F6F4EF beige!). Typography Voice Variety (CRITICAL): NEVER default every project to serif/宋体! Use bold grotesque/geometric sans (Archivo, Sora, Bricolage Grotesque, Space Grotesk, Inter, Source Han Sans CN) or technical monospace (IBM Plex Mono, Space Mono) for hardware, tech, Swiss graphic, consumer food/beverage, sports, science, and contemporary brands; reserve modern serif (Fraunces, Instrument Serif, Playfair Display, Noto Serif SC) ONLY for literary, heritage tea/wine, fine craft, or print monograph subjects.',
};

export async function createDirections(options) {
  const single = Boolean(options?.single);
  const astra = isAstraDesign(options.config?.model);
  const format = detectDesignFormat(options?.brief, options?.frame);
  const fw = Number(options?.frame?.width) || 1440;
  const fh = Number(options?.frame?.height) || 960;
  const presetSamples = DIVERSE_PRESET_IDS
    .map(id => compactPresetSample(DESIGN_SYSTEM_PRESETS[id]))
    .filter(Boolean);
  const archetypeInstruction = (FORMAT_ARCHETYPE_INSTRUCTIONS[format] || FORMAT_ARCHETYPE_INSTRUCTIONS.website)(fw, fh);
  const formatNoun = {
    poster: `single-canvas ${fw}x${fh} poster/cover`,
    mobile: `native ${fw}x${fh} mobile app screen`,
    slide: `single-canvas 16:9 (${fw}x${fh}) keynote slide`,
    dashboard: `single-viewport ${fw}x${fh} software dashboard`,
    brandBoard: `single-canvas ${fw}x${fh} brand VI identity board`,
    card: `compact ${fw}x${fh} UI card`,
    website: '6-band editorial webpage',
  }[format] || 'design';
  const countInstruction = single
    ? `Return ONLY valid JSON — an array with 1 decisive, original, museum-grade direction tailored authentically to the requested ${formatNoun} (bold palette, crisp polarity, distinctive typography, concrete layoutIdea): [{id,name,mood,layoutIdea,designSystem}]. ${archetypeInstruction}`
    : `Return ONLY valid JSON — an array of 2–3 radically distinct directions for this ${formatNoun} (varying structural archetype, focal composition, color polarity, typography voice — mixing grotesque sans, display sans, mono, and serif — and visual density): [{id,name,mood,layoutIdea,designSystem}]. ${archetypeInstruction}`;
  return callJson({
    ...options,
    system: astra ? `${ASTRA_DIRECTION} Design a ${format} at ${fw}x${fh}. Return an array of ${single ? "one direction" : "2-3 directions with distinct compositions"} using {id,name,mood,layoutIdea,designSystem}. Match the brief language. The following example specifies the designSystem JSON schema only. Choose original values: ${JSON.stringify(presetSamples[0])}` : `You are an award-winning creative director (Pentagram / Apple / Awwwards). Art direct a finished ${formatNoun} with unmistakable originality, strong visual tension, and zero generic template feel. Match the user's language in name/mood/layoutIdea. ${countInstruction} Each designSystem must follow the exact v1 JSON schema below (keep designMd concise <= 200 chars summarizing key color/type/spacing notes). Compact preset schema examples: ${JSON.stringify(presetSamples.length ? presetSamples : Object.values(DESIGN_SYSTEM_PRESETS).slice(0, 4).map(compactPresetSample))}`,
    user: options.brief,
    validate: (value) => validateDirections(value, { minCount: single ? 1 : 2, includeRules: !astra }),
  });
}
export function pickDirection(directions, choice = 'auto') {
  if (!directions.length) throw new Error('No visual directions');
  if (choice === 'auto' || choice == null) return directions[0];
  const picked = directions.find(d => d.id === (choice.id ?? choice));
  if (!picked) throw new Error(`Unknown direction: ${choice}`);
  return picked;
}
