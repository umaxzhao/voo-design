import { UI_RULES } from './rules.js';
import { callJson } from './json_call.js';
import { validateDesignSystem } from '../design_system/schema.js';
import { DESIGN_SYSTEM_PRESETS } from '../design_system/from_style_kit.js';
export function validateDirections(value, { minCount = 2 } = {}) {
  const errors = [];
  if (!Array.isArray(value) || value.length < minCount || value.length > 3) {
    return { ok: false, errors: [minCount === 1 ? 'Expected 1–3 directions' : 'Expected 2–3 directions'] };
  }
  const ids = new Set();
  const directions = value.map((d, i) => {
    for (const k of ['id', 'name', 'mood', 'layoutIdea']) if (typeof d?.[k] !== 'string' || !d[k].trim()) errors.push(`${i}.${k}: required string`);
    if (ids.has(d?.id)) errors.push('Direction IDs must be unique'); ids.add(d?.id);
    const ds = validateDesignSystem(d?.designSystem); errors.push(...ds.errors.map(e => `${i}.${e}`));
    return { ...d, designSystem: ds.value ? { ...ds.value, designMd: `${UI_RULES}\n${ds.value.designMd}`.slice(0, 4000) } : ds.value };
  });
  return { ok: !errors.length, value: directions, errors };
}
export async function createDirections(options) {
  const single = Boolean(options?.single);
  const countInstruction = single
    ? 'Return a JSON array with 1 decisive, cohesive direction tailored authentically to the brief\'s requested aesthetic (light, paper, brutalist, soft-pop, luxury, or dark — never force dark mode unless the brief asks for dark): [{id,name,mood,layoutIdea,designSystem}].'
    : 'Return an array of 2–3 visually distinct directions (varying color mode, typography voice, and layout rhythm): {id,name,mood,layoutIdea,designSystem}.';
  return callJson({
    ...options,
    system: `Art direct a finished page. ${UI_RULES} Nest flex/grid containers for auto-layout frames. ${countInstruction} Each designSystem must follow this complete v1 contract. Preset examples: ${JSON.stringify(Object.values(DESIGN_SYSTEM_PRESETS).slice(0, 4))}`,
    user: options.brief,
    validate: (value) => validateDirections(value, { minCount: single ? 1 : 2 }),
  });
}
export function pickDirection(directions, choice = 'auto') {
  if (!directions.length) throw new Error('No visual directions');
  if (choice === 'auto' || choice == null) return directions[0];
  const picked = directions.find(d => d.id === (choice.id ?? choice));
  if (!picked) throw new Error(`Unknown direction: ${choice}`);
  return picked;
}
