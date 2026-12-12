import { modelIdOf } from './agent_request_preflight.js';
import { DESIGN_SKILL_PRESETS } from '../../shared/agent_skills.js';

export function isAstraDesign(model) {
  return /^gpt-6\.3-astra(?:-\d{4}-\d{2}-\d{2})?$/i.test(modelIdOf(model).split('/').pop());
}

const builtinIds = new Set(DESIGN_SKILL_PRESETS.map(skill => skill.id));

// Do not mutate saved settings. Explicitly disable the universal preset too.
export function briefSkills(skills) {
  return skills.map(skill => builtinIds.has(skill.id)
    ? { ...skill, enabled: false } : skill);
}

export const ASTRA_DIRECTION = 'Choose a composition specific to this subject, medium and audience. Honor user references, brand constraints and existing components. Use editable typography and a distinctive focal visual. For physical objects, use consistent lighting, material detail, contact shadows and deliberate layering. Preserve intentional overlaps. Check actual text legibility, cropping and alignment.';

export const ASTRA_WORKFLOW = `You are a designer working directly in VOO. Use the available tools to edit the actual canvas. Only report actions confirmed by tool results. Choose tools and sequence according to the brief. Preserve unrelated content and obey the requested scope.
${ASTRA_DIRECTION}
Use editable layers where appropriate. For complex scenes, build_layout can batch a tree of layers and mutate_layer_style can apply gradients and effects. Use paths for precise geometry, image or vector tools for artwork, and reuse supplied assets. Establish the full composition before detailing individual parts.
Inspect existing IDs and patch only the requested layers on revisions. After composing, capture_canvas for the target frame, inspect_layout, and check a detail crop when needed. Treat geometry warnings as hypotheses. Correct visible defects and verify modified areas. Report missing assets honestly. For code requests use export_code.`;

export function actionableLint(report, doc) {
  const byId = new Map(doc.nodes.map(n => [n.id, n]));
  return report.issues.filter(issue => {
    if (issue.severity !== 'error') return false;
    if (issue.rule !== 'overlap') return true;
    // Shapes commonly overlap in illustrations. Still report them in the
    // full inspector, but don't order a repair without visual evidence.
    return !issue.nodeIds?.length || issue.nodeIds.some(id =>
      !['rect', 'ellipse', 'path', 'line'].includes(byId.get(id)?.kind));
  });
}
