/**
 * Frozen prompt text for the model study.
 *
 * The baseline prompt keeps the existing design-bench prompt shape: the brief,
 * then the frame sentence, then the no-external-assets rule and the medium
 * closing. B receives exactly the same string as A. C receives that same
 * baseline string plus one policy block containing only the selected
 * composition, never the other two.
 */
import { canonicalJson, sha256 } from './canon.mjs';
import { BASELINE_MODEL, EXPERIMENT_ID, TARGET_MODEL } from './config.mjs';
import { CREATIVE_POLICY_VERSION } from './policy.mjs';
import { BRIEFS } from './briefs.mjs';

export const PROMPT_VERSION = 'voo.design-bench.experiment.prompt.v1';
export const SECOND_EDIT_PROMPT_VERSION = 'voo.design-bench.experiment.second-edit.v1';

export const BASELINE_TEMPLATE = `{{brief}}

固定品牌约束：
{{brand}}

交付规格：{{delivery}}
界面语言：{{languages}}
可用资产（全部为程序生成、CC0-1.0、无外部资源）：
{{assets}}

工程约束：
{{constraints}}

Create the complete design within a {{width}}×{{height}}px canvas, with an outer frame named "{{id}}" at (0, 0). Use editable canvas elements and realistic finished content. Do not rely on external images or assets. {{mediumClosing}}`;

export const CREATIVE_POLICY_TEMPLATE = `创意构图策略（{{version}}，只执行一个方案，只渲染一次）：
已选定：{{selected}}
不要生成多个版本或并行渲染；工程约束与固定品牌约束全部保留，不得删减或改写。
风格套件（style kit）可自行决定是否使用；不得为使用套件而改变品牌固定色值、字标或交付规格。`;

export const SECOND_EDIT_TEMPLATE = `针对同一交付物做一次定向修改：
{{instruction}}

只修改目标内容，保持其他节点的位置、尺寸、颜色、层级与文案不变。
完成后记录 changed、added、removed 节点，并撤销回修改前以验证可逆性。`;

const MEDIUM_CLOSING = Object.freeze({
  ui: 'Create a complete UI page/screen.',
  image: 'Create one complete poster or key visual as a single editable composition.',
  video: 'Create a complete storyboard with one editable frame per shot; keep every shot inside its declared duration.',
});

const fill = (template, values) => {
  const out = template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!(key in values)) throw new Error(`Missing prompt value: ${key}`);
    return values[key];
  });
  if (/\{\{\w+\}\}/.test(out)) throw new Error('Unfilled prompt placeholder');
  return out;
};

export function deliveryText(brief) {
  const deliverable = brief.deliverable;
  if (deliverable.kind === 'ui') return `${deliverable.frame.w}×${deliverable.frame.h}px UI 画板`;
  if (deliverable.kind === 'image') return `${deliverable.frame.w}×${deliverable.frame.h}px（${deliverable.aspect}）单张主视觉`;
  if (deliverable.kind === 'video') {
    const shotTimes = brief.shots.map(shot => `${shot.index}. ${shot.durationSec}s`).join('，');
    return `${deliverable.durationSec} 秒，${deliverable.shotCount} 镜，${deliverable.frame.w}×${deliverable.frame.h}px 分镜板；每镜时长：${shotTimes}`;
  }
  throw new Error(`Unknown deliverable kind: ${deliverable.kind}`);
}

export function brandText(brief) {
  const fixed = brief.brand.fixed;
  return [
    `- 品牌名：${brief.brand.name}`,
    `- 固定色值：${fixed.palette.join('、')}`,
    `- 字体：${fixed.typography}`,
    `- 字标：${fixed.logo}`,
    `- 语气：${fixed.tone}`,
  ].join('\n');
}

export function assetsText(brief) {
  return brief.assets.map(item => `- ${item.id}（${item.kind}，${item.license}）：${item.description}`).join('\n');
}

export function constraintsText(brief) {
  return brief.constraints.map(item => `- ${item}`).join('\n');
}

/** The frozen baseline prompt, shared verbatim by A and B. */
export function baselinePrompt(brief) {
  return fill(BASELINE_TEMPLATE, {
    brief: brief.brief,
    brand: brandText(brief),
    delivery: deliveryText(brief),
    languages: brief.languages.join('、'),
    assets: assetsText(brief),
    constraints: constraintsText(brief),
    width: brief.deliverable.frame.w,
    height: brief.deliverable.frame.h,
    id: brief.id,
    mediumClosing: MEDIUM_CLOSING[brief.category],
  });
}

export function policyPrompt(policy) {
  if (!policy) throw new Error('Creative policy is required for arm C');
  if (policy.renders !== 1) throw new Error('Creative policy must plan exactly one render');
  return fill(CREATIVE_POLICY_TEMPLATE, {
    version: policy.version,
    selected: `${policy.selected.label}：${policy.selected.brief}`,
  });
}

export function buildPrompt(brief, arm) {
  const baseline = baselinePrompt(brief);
  if (!arm.creativePolicy) return baseline;
  return `${baseline}\n\n${policyPrompt(arm.policy)}`;
}

export function secondEditPrompt(brief) {
  return fill(SECOND_EDIT_TEMPLATE, { instruction: brief.secondEdit.instruction });
}

export function promptHash(text) {
  return sha256(text);
}

/** Frozen hashes for A's first-pass prompt and every brief's second edit. */
export function modelStudyLock() {
  return {
    baselineArm: 'A',
    baselineModel: BASELINE_MODEL,
    targetModel: TARGET_MODEL,
    promptVersion: PROMPT_VERSION,
    secondEditPromptVersion: SECOND_EDIT_PROMPT_VERSION,
    creativePolicyVersion: CREATIVE_POLICY_VERSION,
    baselineTemplateSha256: promptHash(BASELINE_TEMPLATE),
    creativePolicyTemplateSha256: promptHash(CREATIVE_POLICY_TEMPLATE),
    secondEditTemplateSha256: promptHash(SECOND_EDIT_TEMPLATE),
    briefsSha256: promptHash(canonicalJson(BRIEFS)),
    firstPassPromptSha256: Object.fromEntries(BRIEFS.map(brief => [brief.id, promptHash(baselinePrompt(brief))])),
    secondEditPromptSha256: Object.fromEntries(BRIEFS.map(brief => [brief.id, promptHash(secondEditPrompt(brief))])),
  };
}
