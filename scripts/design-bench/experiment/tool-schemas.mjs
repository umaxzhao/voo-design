/**
 * Frozen tool schemas and prompts for the separate path study.
 *
 * The path study compares three execution paths with the same exact target
 * model, the same briefs/assets/fonts/viewport and the same budget:
 *   free-html-css-svg | voo-native-current | voo-native-optimized
 *
 * Each path has its own experiment id. Tool schemas and prompts are frozen by
 * hash; a path may not borrow another path's tools.
 */
import { canonicalJson, sha256 } from './canon.mjs';
import { ALL_BRIEFS, BRIEFS, KEYBOARD_CONTROL_BRIEF, KEYBOARD_CONTROL_PROMPT_SHA256 } from './briefs.mjs';
import { BUDGET, EXPERIMENT_SEED, TARGET_MODEL, TRANSPORT } from './config.mjs';
import { baselinePrompt } from './prompts.mjs';

export const PATH_STUDY_ID = 'voo-design-bench-path-study-v1';
export const PATH_STUDY_VERSION = '1.0.0';
export const TOOL_SCHEMA_VERSION = 'voo-tools-v1';
export const PATH_PROMPT_VERSION = 'voo.design-bench.path-prompt.v1';
export const KEYBOARD_CONTROL_STUDY_ID = 'voo-design-bench-keyboard-control-v1';

const prop = (type, description) => ({ type, description });
const objectSchema = (properties, required) => ({ type: 'object', properties, required });

const tool = (name, description, input, output) => ({
  name,
  version: TOOL_SCHEMA_VERSION,
  description,
  input,
  output,
});

const CAPTURE = tool(
  'capture_canvas',
  'Capture the current canvas as a PNG for visual inspection.',
  objectSchema({ maxSize: prop('number', 'Maximum side in pixels.') }, []),
  objectSchema({ ok: prop('boolean', 'Whether capture succeeded.'), dataUrl: prop('string', 'PNG data URL.') }, ['ok']),
);

const INSPECT = tool(
  'inspect_layout',
  'Inspect node geometry, text wrapping and overlap on the current canvas.',
  objectSchema({ frameId: prop('string', 'Optional frame id to inspect.') }, []),
  objectSchema({ ok: prop('boolean', 'Whether inspection succeeded.'), issues: { type: 'array', description: 'Layout issues.' } }, ['ok']),
);

const EXPORT = tool(
  'export_frame',
  'Export one frame as an editable document plus a rendered artifact.',
  objectSchema({ frameId: prop('string', 'Frame to export.'), format: prop('string', 'png or json.') }, ['frameId', 'format']),
  objectSchema({ ok: prop('boolean', 'Whether export succeeded.'), path: prop('string', 'Written artifact path.'), sha256: prop('string', 'Artifact hash.') }, ['ok']),
);

const FREE_HTML_TOOLS = Object.freeze([
  tool('write_html', 'Write a complete self-contained HTML document.', objectSchema({ path: prop('string', 'Output path.'), html: prop('string', 'Full HTML source.') }, ['path', 'html']), objectSchema({ ok: prop('boolean', 'Whether the write succeeded.'), sha256: prop('string', 'Source hash.') }, ['ok'])),
  tool('edit_html', 'Replace one element or text region in the HTML document.', objectSchema({ path: prop('string', 'Document path.'), selector: prop('string', 'CSS selector.'), html: prop('string', 'Replacement HTML.') }, ['path', 'selector', 'html']), objectSchema({ ok: prop('boolean', 'Whether the edit succeeded.'), sha256: prop('string', 'New source hash.') }, ['ok'])),
  tool('render_preview', 'Render the HTML in the frozen viewport.', objectSchema({ viewport: prop('string', 'width x height.'), waitMs: prop('number', 'Font wait in ms.') }, ['viewport']), objectSchema({ ok: prop('boolean', 'Whether rendering succeeded.'), artifactSha256: prop('string', 'Preview hash.') }, ['ok'])),
  INSPECT,
  CAPTURE,
  EXPORT,
]);

const VOO_NATIVE_CURRENT_TOOLS = Object.freeze([
  tool('build_layout', 'Create frames, rectangles, ellipses and lines for one region.', objectSchema({ nodes: { type: 'array', description: 'Editable layout nodes.' } }, ['nodes']), objectSchema({ ok: prop('boolean', 'Whether the batch succeeded.'), created: { type: 'array', description: 'Created node ids.' } }, ['ok'])),
  tool('draw_vector', 'Draw one vector path or icon.', objectSchema({ path: prop('string', 'SVG path data.'), fill: prop('string', 'Fill color.'), frameId: prop('string', 'Parent frame.') }, ['path', 'frameId']), objectSchema({ ok: prop('boolean', 'Whether drawing succeeded.'), nodeId: prop('string', 'Created node id.') }, ['ok'])),
  tool('place_text', 'Place one editable text node.', objectSchema({ text: prop('string', 'Text content.'), x: prop('number', 'X.'), y: prop('number', 'Y.'), fontSize: prop('number', 'Size.') }, ['text', 'x', 'y']), objectSchema({ ok: prop('boolean', 'Whether placement succeeded.'), nodeId: prop('string', 'Created node id.') }, ['ok'])),
  tool('apply_style', 'Apply fill, stroke, radius, shadow or typography to one node.', objectSchema({ nodeId: prop('string', 'Target node.'), style: prop('object', 'Style fields.') }, ['nodeId', 'style']), objectSchema({ ok: prop('boolean', 'Whether styling succeeded.'), nodeId: prop('string', 'Styled node id.') }, ['ok'])),
  tool('undo', 'Undo the latest canvas transaction.', objectSchema({ steps: prop('number', 'Number of steps.') }, []), objectSchema({ ok: prop('boolean', 'Whether undo succeeded.'), restored: prop('boolean', 'Whether the document matched the pre-edit snapshot.') }, ['ok'])),
  INSPECT,
  CAPTURE,
  EXPORT,
]);

const VOO_NATIVE_OPTIMIZED_TOOLS = Object.freeze([
  tool('build_composition', 'Create a complete editable node tree in one undoable batch, with auto layout for containers.', objectSchema({ frame: prop('object', 'Top-level frame.'), nodes: { type: 'array', description: 'Nested editable nodes.' }, autoLayout: prop('boolean', 'Use auto layout for containers.') }, ['frame', 'nodes']), objectSchema({ ok: prop('boolean', 'Whether the batch succeeded.'), created: { type: 'array', description: 'Created node ids.' }, transactionId: prop('string', 'Undo transaction id.') }, ['ok'])),
  tool('apply_design_system', 'Apply a coherent type, spacing, radius and color system across a frame in one call.', objectSchema({ frameId: prop('string', 'Target frame.'), system: prop('object', 'Design-system tokens.') }, ['frameId', 'system']), objectSchema({ ok: prop('boolean', 'Whether the system was applied.'), changed: { type: 'array', description: 'Changed node ids.' } }, ['ok'])),
  tool('undo', 'Undo the latest canvas transaction.', objectSchema({ steps: prop('number', 'Number of steps.') }, []), objectSchema({ ok: prop('boolean', 'Whether undo succeeded.'), restored: prop('boolean', 'Whether the document matched the pre-edit snapshot.') }, ['ok'])),
  INSPECT,
  CAPTURE,
  EXPORT,
]);

export const PATHS = Object.freeze([
  Object.freeze({
    id: 'free-html-css-svg',
    experimentId: 'voo-design-bench-path-free-html-v1',
    name: '自由 HTML/CSS/SVG',
    model: TARGET_MODEL,
    transport: TRANSPORT,
    tools: FREE_HTML_TOOLS,
    guidance: '在单个 HTML 文件中完成，使用语义化 HTML、CSS 与内联 SVG；字体只用系统字体栈。',
  }),
  Object.freeze({
    id: 'voo-native-current',
    experimentId: 'voo-design-bench-path-voo-native-v1',
    name: '当前 VOO 原生工具',
    model: TARGET_MODEL,
    transport: TRANSPORT,
    tools: VOO_NATIVE_CURRENT_TOOLS,
    guidance: '使用当前 VOO 原生画布工具逐步搭建：布局、矢量、文字与样式分别调用。',
  }),
  Object.freeze({
    id: 'voo-native-optimized',
    experimentId: 'voo-design-bench-path-voo-optimized-v1',
    name: '优化后的 VOO 原生工具',
    model: TARGET_MODEL,
    transport: TRANSPORT,
    tools: VOO_NATIVE_OPTIMIZED_TOOLS,
    guidance: '使用优化后的 VOO 原生画布工具：优先一次批量构建完整构图，再套用设计系统与局部修正。',
  }),
]);

export const PATH_BY_ID = Object.freeze(Object.fromEntries(PATHS.map(path => [path.id, path])));

export const PATH_PROMPT_TEMPLATE = `执行路径（{{pathName}}，工具 schema 版本 {{toolSchemaVersion}}）：
{{guidance}}
只使用本路径冻结的工具集，不调用其他路径的工具。`;

const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
  if (!(key in values)) throw new Error(`Missing path prompt value: ${key}`);
  return values[key];
});

export function pathGuidancePrompt(path) {
  return fill(PATH_PROMPT_TEMPLATE, {
    pathName: path.name,
    toolSchemaVersion: TOOL_SCHEMA_VERSION,
    guidance: path.guidance,
  });
}

/** Same brief prompt on every path; only the frozen path block differs. */
export function pathPrompt(brief, path) {
  return `${baselinePrompt(brief)}\n\n${pathGuidancePrompt(path)}`;
}

export function toolSchemaHash(path) {
  return sha256(canonicalJson(path.tools));
}

/** Inputs that must be identical across the three paths for one brief. */
export function pathStudyInputs(brief) {
  return Object.freeze({
    briefId: brief.id,
    briefSha256: sha256(canonicalJson(brief)),
    assetsSha256: sha256(canonicalJson(brief.assets)),
    fontsSha256: sha256(canonicalJson(brief.brand.fixed.typography)),
    viewport: brief.deliverable.frame,
    viewportSha256: sha256(canonicalJson(brief.deliverable.frame)),
    budget: BUDGET,
    budgetSha256: sha256(canonicalJson(BUDGET)),
  });
}

export function pathStudyLock() {
  return {
    pathStudyId: PATH_STUDY_ID,
    version: PATH_STUDY_VERSION,
    model: TARGET_MODEL,
    transport: TRANSPORT,
    toolSchemaVersion: TOOL_SCHEMA_VERSION,
    promptVersion: PATH_PROMPT_VERSION,
    experimentIds: Object.fromEntries(PATHS.map(path => [path.id, path.experimentId])),
    toolSchemaSha256: Object.fromEntries(PATHS.map(path => [path.id, toolSchemaHash(path)])),
    pathPromptTemplateSha256: Object.fromEntries(PATHS.map(path => [path.id, sha256(pathGuidancePrompt(path))])),
    briefsSha256: sha256(canonicalJson(ALL_BRIEFS)),
    baseBriefPromptSha256: Object.fromEntries(ALL_BRIEFS.map(brief => [brief.id, sha256(baselinePrompt(brief))])),
  };
}

export function keyboardControlLock() {
  const brief = KEYBOARD_CONTROL_BRIEF;
  return {
    keyboardControlId: KEYBOARD_CONTROL_STUDY_ID,
    briefId: brief.id,
    promptSha256: sha256(brief.brief),
    pinnedPromptSha256: KEYBOARD_CONTROL_PROMPT_SHA256,
    briefSha256: sha256(canonicalJson(brief)),
    frame: brief.deliverable.frame,
    source: brief.source,
    model: TARGET_MODEL,
    transport: TRANSPORT,
    budget: BUDGET,
    toolSchemaSha256: Object.fromEntries(PATHS.map(path => [path.id, toolSchemaHash(path)])),
  };
}

export const PATH_STUDY_BRIEFS = ALL_BRIEFS;
export const MODEL_STUDY_BRIEFS = BRIEFS;
export const PATH_STUDY_SEED = EXPERIMENT_SEED;
