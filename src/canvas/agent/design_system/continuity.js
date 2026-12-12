/**
 * Bounded, document-grounded continuity for the next agent turn.
 *
 * Reads only what the document and the current chat already own: document
 * variables, fonts actually used, component instance IDs, icon/photo cues, and
 * explicit user corrections or rejections. Pure and read-only: no cache, no
 * mutation, no prompt or schema change, so undo and stale revisions cannot
 * leak facts from another revision or project.
 */

export const CONTINUITY_LIMITS = Object.freeze({
  maxChars: 1000,
  maxVariables: 8,
  maxFonts: 6,
  maxComponents: 6,
  maxIcons: 8,
  maxImages: 4,
  maxCorrections: 6,
  maxCorrectionChars: 140,
  maxHistoryMessages: 12,
  maxNodes: 20000,
});

/** Explicit rejection of the current result. */
const REJECTION = /(?:\breject(?:ed)?\b|\bdiscard\b|\bscrap\b|\bhate\b|\bdon'?t like\b|\bnot (?:this|that)\b|\bwrong\b|\btry again\b|\bredo\b|\bstart over\b|不要|别用|不喜欢|不好看|换掉|重做|重新做|去掉|删掉|删除|撤销|不对|错了)/i;
/** An explicit change request ("instead", "too dark", "改成"). */
const CORRECTION = /(?:\binstead\b|\bchange [^.]{1,40} to\b|\bmake it\b|\brevert\b|\bundo\b|\btoo (?:big|small|dark|light|bold|busy|plain)\b|改成|换成|改为|调成|太(?:大|小|深|浅|粗|乱|满|挤)|保留|改回)/i;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The first family in a CSS stack is the font the renderer actually asks for. */
function primaryFamily(stack) {
  if (typeof stack !== 'string') return '';
  return cleanText(stack.split(',')[0].replace(/["']/g, ''), 80);
}

function documentNodes(doc, limits) {
  return Array.isArray(doc?.nodes) ? doc.nodes.slice(0, limits.maxNodes) : [];
}

/** User-named variables win; the v2 active mode is read before the v1 mirror. */
function collectVariables(doc, limits) {
  const seen = new Set();
  const result = [];
  const push = (name, value) => {
    const label = cleanText(name, 60);
    const raw = isObject(value) ? value.value : value;
    const resolved = typeof raw === 'string' || typeof raw === 'number' ? cleanText(String(raw), 60) : '';
    if (!label || !resolved) return;
    const key = label.toLowerCase();
    if (seen.has(key) || result.length >= limits.maxVariables) return;
    seen.add(key);
    result.push({ name: label, value: resolved });
  };
  const model = doc?.variablesV2;
  if (isObject(model) && Array.isArray(model.collections)) {
    for (const collection of model.collections) {
      const modeId = model.activeModeByCollection?.[collection?.id] ?? collection?.modes?.[0]?.id;
      for (const variable of Array.isArray(collection?.variables) ? collection.variables : []) {
        push(variable?.name, variable?.valuesByMode?.[modeId]);
      }
    }
  }
  for (const variable of Array.isArray(doc?.colorVariables) ? doc.colorVariables : []) {
    push(variable?.name, variable?.value);
  }
  return result;
}

function collectFonts(doc, nodes, limits) {
  const counts = new Map();
  for (const node of nodes) {
    if (node?.kind !== 'text') continue;
    const family = primaryFamily(node.fontFamily);
    if (!family) continue;
    counts.set(family, (counts.get(family) ?? 0) + 1);
  }
  const inUse = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limits.maxFonts)
    .map(([family, count]) => ({ family, count }));
  const typography = doc?.designSystem?.typography;
  const declared = isObject(typography)
    ? Object.fromEntries(['fontHeadline', 'fontBody', 'fontLabel']
        .filter((key) => typeof typography[key] === 'string' && typography[key].trim())
        .map((key) => [key, cleanText(typography[key], 60)]))
    : {};
  return { inUse, declared: Object.keys(declared).length ? declared : null };
}

function collectComponents(doc, nodes, limits) {
  const byId = new Map();
  for (const node of nodes) {
    if (node?.kind !== 'canvasInstance' || typeof node.sourceCanvasId !== 'string') continue;
    const id = node.sourceCanvasId.trim();
    if (!id) continue;
    const entry = byId.get(id) ?? { id, name: null, instances: 0 };
    entry.instances += 1;
    byId.set(id, entry);
  }
  for (const entry of byId.values()) {
    const name = doc?.components?.[entry.id]?.name;
    if (typeof name === 'string' && name.trim()) entry.name = cleanText(name, 60);
  }
  return [...byId.values()]
    .sort((a, b) => b.instances - a.instances || a.id.localeCompare(b.id))
    .slice(0, limits.maxComponents);
}

function collectCues(nodes, limits) {
  const iconCounts = new Map();
  const images = [];
  for (const node of nodes) {
    if (typeof node?.icon === 'string' && node.icon.trim()) {
      const icon = cleanText(node.icon, 40);
      iconCounts.set(icon, (iconCounts.get(icon) ?? 0) + 1);
    }
    if (node?.kind === 'image') {
      const name = cleanText(node.name, 40);
      if (name && images.length < limits.maxImages && !images.includes(name)) images.push(name);
    }
  }
  const icons = [...iconCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limits.maxIcons)
    .map(([name, count]) => ({ name, count }));
  return { icons, images };
}

function messageText(message) {
  if (typeof message?.content === 'string') return message.content;
  if (Array.isArray(message?.content)) {
    return message.content.filter((part) => part?.type === 'text' && typeof part.text === 'string').map((part) => part.text).join(' ');
  }
  return '';
}

/**
 * Explicit corrections/rejections from the recent user turns, newest first.
 * The current prompt is the newest turn; history is scoped to this chat.
 */
function collectCorrections(userText, history, limits) {
  const turns = [];
  for (const message of Array.isArray(history) ? history.slice(-limits.maxHistoryMessages) : []) {
    if (message?.role !== 'user') continue;
    const text = cleanText(messageText(message), limits.maxCorrectionChars);
    if (text) turns.push(text);
  }
  const current = cleanText(userText, limits.maxCorrectionChars);
  if (current) turns.push(current);
  const seen = new Set();
  const result = [];
  for (let index = turns.length - 1; index >= 0 && result.length < limits.maxCorrections; index -= 1) {
    const text = turns[index];
    const kind = REJECTION.test(text) ? 'reject' : CORRECTION.test(text) ? 'correct' : null;
    if (!kind) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ kind, text });
  }
  return result;
}

/**
 * Structured, bounded facts for one document revision. `revision` is echoed
 * only so callers/tests can prove which snapshot produced the facts.
 */
export function extractContinuityFacts(doc, { userText = '', history = [], revision = null, limits = CONTINUITY_LIMITS } = {}) {
  if (!isObject(doc)) return { variables: [], fonts: { inUse: [], declared: null }, components: [], icons: [], images: [], corrections: [], revision: null };
  const nodes = documentNodes(doc, limits);
  return {
    variables: collectVariables(doc, limits),
    fonts: collectFonts(doc, nodes, limits),
    components: collectComponents(doc, nodes, limits),
    ...collectCues(nodes, limits),
    corrections: collectCorrections(userText, history, limits),
    revision: typeof revision === 'string' && revision ? revision : null,
  };
}

function fontLine(fonts) {
  const parts = [];
  const declared = fonts?.declared;
  if (declared) {
    parts.push(`declared (user override) ${Object.entries(declared).map(([role, family]) => `${role} "${family}"`).join(', ')}`);
  }
  if (fonts?.inUse?.length) {
    parts.push(`in use ${fonts.inUse.map((font) => `"${font.family}" x${font.count}`).join(', ')}`);
  }
  return parts.length ? `- Fonts: ${parts.join('; ')}` : '';
}

function componentLine(components) {
  if (!components?.length) return '';
  return `- Components: ${components.map((item) => `${item.name ? `"${item.name}" ` : ''}id ${item.id} x${item.instances}`).join('; ')}`;
}

function cueLines(icons, images) {
  const lines = [];
  if (icons?.length) lines.push(`- Icon cues: ${icons.map((icon) => `${icon.name} x${icon.count}`).join(', ')}`);
  if (images?.length) lines.push(`- Photo/image cues: ${images.map((name) => `"${name}"`).join(', ')}`);
  return lines;
}

function correctionLine(corrections) {
  if (!corrections?.length) return '';
  return `- User corrections (newest first): ${corrections.map((item) => `[${item.kind}] "${item.text}"`).join(' · ')}`;
}

/**
 * Formats facts into the document-context block. The whole block, including
 * the header, never exceeds `limits.maxChars`.
 */
export function formatContinuityContext(facts, limits = CONTINUITY_LIMITS) {
  if (!facts) return '';
  const lines = [
    facts.variables?.length ? `- Variables: ${facts.variables.map((item) => `${item.name}=${item.value}`).join('; ')}` : '',
    fontLine(facts.fonts),
    componentLine(facts.components),
    ...cueLines(facts.icons, facts.images),
    correctionLine(facts.corrections),
  ].filter(Boolean);
  if (!lines.length) return '';
  const header = '\n\nDocument continuity (from this document and chat; user overrides win, keep scope):';
  const body = lines.join('\n');
  const budget = limits.maxChars - header.length - 1;
  if (budget <= 0) return '';
  return `${header}\n${body.length > budget ? `${body.slice(0, budget - 1)}…` : body}`;
}

/** Bounded continuity block for the existing document-context seam. */
export function buildContinuityContext(doc, options = {}) {
  return formatContinuityContext(extractContinuityFacts(doc, options), options.limits ?? CONTINUITY_LIMITS);
}
