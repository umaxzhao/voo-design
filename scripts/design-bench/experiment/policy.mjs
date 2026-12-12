/**
 * Creative composition policy for arm C.
 *
 * The policy holds three concise composition alternatives, selects exactly one
 * from a hash of the brief id and the frozen experiment seed, and returns that
 * one selection. It never returns a list of prompts to render: `renders` is
 * fixed at 1 and every engineering/brand constraint is carried through
 * unchanged. A style kit is allowed but never required.
 */
import { COMPOSITION_TEMPLATES } from './briefs.mjs';
import { seededIndex, sha256 } from './canon.mjs';
import { EXPERIMENT_SEED } from './config.mjs';

export const CREATIVE_POLICY_VERSION = 'voo.design-bench.creative-policy.v1';
export const COMPOSITION_LABELS = Object.freeze({
  ui: Object.freeze(['聚焦', '工作台', '单列']),
  image: Object.freeze(['特写', '网格', '海报']),
  video: Object.freeze(['慢推', '快切', '跟随']),
});

export function compositionCandidates(brief) {
  const templates = COMPOSITION_TEMPLATES[brief.category];
  if (!templates) throw new Error(`No composition templates for ${brief.category}`);
  if (!Array.isArray(brief.compositions) || brief.compositions.length !== 3) {
    throw new Error(`${brief.id}: expected exactly 3 composition briefs`);
  }
  return brief.compositions.map((text, index) => Object.freeze({
    index,
    id: `c${index + 1}`,
    label: COMPOSITION_LABELS[brief.category][index],
    brief: text,
  }));
}

export function selectComposition(brief, seed = EXPERIMENT_SEED) {
  const candidates = compositionCandidates(brief);
  const selectionSeed = `${seed}:${brief.id}:composition`;
  const selectedIndex = seededIndex(selectionSeed, candidates.length);
  return Object.freeze({
    selectionSeed,
    selectionHash: sha256(selectionSeed),
    selectedIndex,
    selected: candidates[selectedIndex],
  });
}

export function creativePolicy(brief, seed = EXPERIMENT_SEED) {
  const candidates = compositionCandidates(brief);
  const selection = selectComposition(brief, seed);
  return Object.freeze({
    version: CREATIVE_POLICY_VERSION,
    seed,
    method: 'sha256-modulo',
    candidates,
    selectedIndex: selection.selectedIndex,
    selected: selection.selected,
    selectionSeed: selection.selectionSeed,
    selectionHash: selection.selectionHash,
    renders: 1,
    styleKit: Object.freeze({
      mode: 'discretionary',
      required: false,
      guidance: '可选择现有风格套件，也可不用；不得改变品牌固定色值、字标与交付规格。',
    }),
    preservedConstraints: Object.freeze([...brief.constraints]),
    preservedBrandFixed: brief.brand.fixed,
  });
}

/** The policy is deterministic and must produce the same selection on replay. */
export function verifyPolicyDeterminism(brief, seed = EXPERIMENT_SEED) {
  const first = creativePolicy(brief, seed);
  const second = creativePolicy(brief, seed);
  return first.selectedIndex === second.selectedIndex
    && first.selected.brief === second.selected.brief
    && first.renders === 1;
}
