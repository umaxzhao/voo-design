import { runAntiAiChecks } from './anti_ai_checks.js';
import { configuredImageGenerator, generateDesignReference, resolveConfiguredImageGenerator } from './images.js';
import { createDirections, pickDirection } from './directions.js';
import { generateHtml } from './generate_html.js';
import { CanvasStreamer } from './incremental.js';
import { critiqueHtml, repairHtml } from './critique.js';
import { setActiveDesignSystem } from '../design_system/store.js';
import { fromStyleKit } from '../design_system/from_style_kit.js';
import { STYLE_KITS, pickStyleKit } from '../design_quality/style_kits.js';
import { supportsVision } from '../../../shared/providers.js';
import { setAgentFocusNode } from '../../editor/chrome-agent-feedback.js';
import { t } from '../../../shared/i18n.js';
export async function runHtmlPipeline({ brief, frame, styleKitId = null, designSystem = null, skipDirections = false, editor, streamStep, config, signal = new AbortController().signal, onProgress, chooseDirection, visualReferences = [] }) {
  const progress = (stage, status) => onProgress?.({ stage, status });
  const trace = [];
  let stage = 'directions', streamer;
  let imageAssetSlots = 0;
  let imageAssetsGenerated = 0;
  let imageAssetFailures = 0;
  try {
    // Immediately center the target artboard in the unobstructed viewport so the user watches the entire AI generation dead-center.
    if (frame?.width > 0 && frame?.height > 0) {
      editor?.zoomToSelection?.([{ x: frame.x || 0, y: frame.y || 0, width: frame.width, height: frame.height }]);
    }
    let references = visualReferences.filter((image) => typeof image?.dataUrl === 'string' && image.dataUrl.startsWith('data:image/'));
    let generatedReference = null;
    const isTextOnlyModel = Boolean(config?.model) && !supportsVision(config?.model);
    const needsReference = references.length === 0 && !isTextOnlyModel;
    const presetKit = !designSystem && styleKitId && STYLE_KITS[styleKitId] ? STYLE_KITS[styleKitId] : null;
    const canSkipDirections = Boolean(skipDirections) || (!chooseDirection && Boolean(designSystem || presetKit));

    const isLocalModel =
      config?.providerId === 'local' ||
      String(config?.model || '').startsWith('local::') ||
      String(config?.baseUrl || '').includes('127.0.0.1:1234') ||
      String(config?.baseUrl || '').includes('localhost:1234');

    const runReference = async () => {
      if (!needsReference) return;
      stage = 'reference';
      progress('reference', 'in_progress');
      try {
        const ref = await (config?.htmlReferenceGenerator ?? generateDesignReference)({ brief, frame, signal });
        if (ref?.dataUrl) {
          generatedReference = ref;
          references = [ref];
        }
        progress('reference', 'completed');
      } catch (error) {
        if (signal?.aborted) throw error;
        trace.push({ stage: 'reference', errors: [error?.message ?? String(error)] });
        progress('reference', 'failed');
      }
    };

    const buildFallbackDirection = () => {
      const autoKit = presetKit || pickStyleKit(brief);
      const ds = designSystem ?? fromStyleKit(autoKit);
      return [{
        id: ds.id || styleKitId || autoKit.id || 'preset-direction',
        name: designSystem ? designSystem.name : autoKit.name,
        mood: designSystem ? designSystem.colorMode : autoKit.mood,
        layoutIdea: brief,
        designSystem: ds,
      }];
    };

    const runDirections = async () => {
      if (canSkipDirections) {
        return { value: buildFallbackDirection(), trace: [] };
      }
      stage = 'directions';
      progress('directions', 'in_progress');
      try {
        const dirResult = await createDirections({ brief, streamStep, config, signal, single: !chooseDirection });
        progress('directions', 'completed');
        return dirResult;
      } catch (dirErr) {
        if (signal?.aborted) throw dirErr;
        // Never abort the whole design turn if a text/local model returns
        // non-conforming direction JSON — fall back to our deterministic kit.
        progress('directions', 'completed');
        return {
          value: buildFallbackDirection(),
          trace: [{ stage: 'directions', errors: [dirErr?.message ?? String(dirErr)] }],
        };
      }
    };

    // On cloud APIs, overlap reference generation and direction planning in parallel.
    // On local single-GPU runtimes, serialize them so sd-server never evicts llama-server mid-request.
    let result;
    if (isLocalModel) {
      await runReference();
      result = await runDirections();
    } else {
      [, result] = await Promise.all([runReference(), runDirections()]);
    }
    trace.push(...result.trace);
    stage = 'selection'; progress(stage, 'in_progress');
    const choice = !canSkipDirections && chooseDirection && result.value.length > 1
      ? await chooseDirection(result.value, { signal })
      : 'auto';
    signal?.throwIfAborted();
    let direction = pickDirection(result.value, choice);
    if (designSystem) {
      // The user picked a design system on the welcome screen: its contract is
      // the source of truth, the art-direction model only supplies layout copy.
      direction = { ...direction, name: designSystem.name, mood: designSystem.colorMode, designSystem };
    } else if (styleKitId && STYLE_KITS[styleKitId]) {
      // The user explicitly picked a style kit on the welcome screen: it wins
      // over the art-direction model's own palette so the preview matches the
      // choice. Layout/mood text from the direction is kept.
      const kit = STYLE_KITS[styleKitId];
      direction = { ...direction, name: kit.name, mood: kit.mood, designSystem: fromStyleKit(kit) };
    }
    progress(stage, 'completed');
    streamer = new CanvasStreamer({ editor, frame, signal }); streamer.start();
    setActiveDesignSystem(editor, direction.designSystem);
    stage = 'generation'; progress(stage, 'in_progress');
    const generated = await generateHtml({ brief, frame, direction, streamStep, config, signal, visualReferences: references, onSnapshot: html => { streamer.snapshot(html); } });
    trace.push(...generated.trace);
    await streamer.flush(); progress(stage, 'completed');
    stage = 'critique'; progress(stage, 'in_progress');
    let reviewed = { html: generated.html, repaired: false, trace: [] };
    // On local single-GPU models or text-only cloud models (e.g. DeepSeek),
    // skip the heavy multimodal critique round-trip and rely on fast deterministic checks + instant repair.
    if (!isLocalModel && !isTextOnlyModel) {
      try {
        reviewed = await critiqueHtml({ editor, frameId: streamer.frameId, frame, brief, html: generated.html, streamStep, config, signal });
      } catch (critiqueErr) {
        if (signal?.aborted) throw critiqueErr;
        trace.push({ stage: 'critique', errors: [critiqueErr?.message ?? String(critiqueErr)] });
      }
    }
    let checks = runAntiAiChecks({ html: reviewed.html, frame });
    trace.push(...reviewed.trace);
    if (checks.hardFail) {
      trace.push({ stage: 'anti_ai_checks', ...checks });
      progress(stage, 'completed');
      stage = 'repair'; progress(stage, 'in_progress');
      try {
        const repaired = await repairHtml({ brief, html: reviewed.html, issues: checks.issues, streamStep, config, signal });
        reviewed = { ...repaired, repaired: true };
        trace.push(...repaired.trace);
        checks = runAntiAiChecks({ html: reviewed.html, frame });
      } catch (repairErr) {
        if (signal?.aborted) throw repairErr;
        trace.push({ stage: 'repair', errors: [repairErr?.message ?? String(repairErr)] });
      }
    }
    trace.push({ stage: 'anti_ai_checks', ...checks });
    await globalThis.__vooBenchSourceHtml?.(reviewed.html);
    if (checks.hardFail) throw new Error('Design contains decorative icons: ' + checks.issues.filter(i => i.hard).map(i => i.problem).join('; '));
    if (stage === 'critique') progress(stage, 'completed');
    if (reviewed.repaired) {
      if (stage !== 'repair') { stage = 'repair'; progress(stage, 'in_progress'); }
      await streamer.snapshot(reviewed.html); await streamer.flush(); progress(stage, 'completed');
    }
    const imageSlots = [...streamer.previous.values()].filter(v => v.node.imagePrompt).slice(0, 6);
    imageAssetSlots = imageSlots.length;
    // Image slots become independent editable raster layers via cloud provider or local Qwen Image 2.1 / FLUX.2.
    const imageGenerator = (!globalThis.__VOO_DESIGN_BENCH__ || globalThis.__VOO_DESIGN_BENCH_IMAGES__)
      && (config?.htmlImageGenerator ?? configuredImageGenerator() ?? await resolveConfiguredImageGenerator());
    if (imageGenerator && imageSlots.length > 0) {
      stage = 'images'; progress(stage, 'in_progress');
      const controller = new AbortController();
      const abort = () => controller.abort(); signal?.throwIfAborted(); signal?.addEventListener('abort', abort, { once: true });
      const timeoutMs = imageGenerator.isLocal ? Math.max(180000, imageSlots.length * 150000) : 20000;
      const timeout = setTimeout(abort, timeoutMs);
      const fillSlot = async (slot) => {
        if (controller.signal.aborted) return;
        try {
          const fill = await imageGenerator({ prompt: slot.node.imagePrompt, frame: { width: slot.node.width, height: slot.node.height }, signal: controller.signal });
          if (!controller.signal.aborted && fill) {
            editor.updateNode(slot.id, fill);
            setAgentFocusNode({ id: slot.id, ...slot.node }, t("agent.canvas.placingImage"), { editor });
            imageAssetsGenerated += 1;
          }
        } catch (error) {
          imageAssetFailures += 1;
          trace.push({ stage: 'images', errors: [error.message] });
        }
      };
      try {
        const work = imageGenerator.isLocal
          ? (async () => { for (const slot of imageSlots) await fillSlot(slot); })()
          : Promise.all(imageSlots.map(fillSlot));
        await Promise.race([work, new Promise(resolve => controller.signal.addEventListener('abort', resolve, { once: true }))]);
      } finally { clearTimeout(timeout); controller.abort(); signal?.removeEventListener('abort', abort); }
      signal?.throwIfAborted(); progress(stage, 'completed');
    }
    editor.clearSelection?.();
    if (streamer?.frameId) {
      const finalDoc = editor?.getDocument?.() ?? editor?.getDoc?.();
      const rootNode = finalDoc?.nodes?.find((n) => n?.id === streamer.frameId);
      if (rootNode?.width > 0 && rootNode?.height > 0) {
        editor.zoomToSelection?.([rootNode]);
      }
    }
    const visualReferenceSource = generatedReference ? 'generated' : references.length ? 'provided' : 'none';
    return { html: reviewed.html, directionId: direction.id, frameId: streamer.frameId ?? null, nodeCount: streamer.previous.size, verbosityPenalty: checks.verbosityPenalty, visualReferenceGenerated: Boolean(generatedReference), visualReferenceSource, visualReferences: references, imageAssetSlots, imageAssetsGenerated, imageAssetFailures, trace };
  } catch (error) { progress(stage, signal?.aborted ? 'cancelled' : 'failed'); throw error; }
  finally {
    if (streamer) { try { await streamer.flush(); } finally { streamer.finish(); } }
    editor.clearSelection?.();
    editor.setSelection?.([]);
  }
}
const CREATION_VERB = /\b(?:create|build|design|generate|make|draw|sketch)\b|(?:生成|创建|设计|制作|搭建|构建|绘制|画|做|来一[张个套份])/i;
const CREATION_NOUN = /\b(?:canvas|ui|layout|form|card|screen|page|website|dashboard|landing|app|interface|poster|modal|home|hero)\b|(?:页面|界面|落地页|首页|官网|网站|看板|仪表盘|大屏|应用|app|海报|移动端|幻灯片|演示文稿|演示|详情页|卡片|表单|导航页|作品集)/i;
const EDIT_INTENT = /\b(?:edit|refine|fix|update|existing)\b|(?:修改|调整|修复|更新|编辑|修改一下|现有|已有)/i;
const CONTEXTUAL_REF = /\b(?:this|current|selected)\b|(?:这个|当前|上面|左边|选中)/i;

const INJECTED_CONTEXT_LINE =
  /^\s*(?:[\[{]|Selected\b|Target\b|Context\b|Reference\b|User-selected\s+targets\b|Use\s+these\s+IDs\s+to\s+call\s+the\s+mutation\s+tools\b|User-defined\s+canvas\s+work\s+area\b|User-dropped\s+canvas\s+anchor\s+point\b|当前选中|参考图)/i;

export function stripInjectedSelectionContext(userText) {
  const raw = String(userText ?? '');
  const stripped = raw
    .split(/\r?\n/)
    .filter((line) => !INJECTED_CONTEXT_LINE.test(line))
    .join('\n')
    .trim();
  return stripped || raw;
}

export function shouldUseHtmlPipeline({ editor, userText, enabled = true }) {
  if (!enabled || !editor || typeof globalThis.document?.createElement !== 'function') return false;
  const doc = editor.getDocument?.() ?? editor.getDoc?.();
  if (!doc || !Array.isArray(doc.nodes)) return false;
  const userOnly = stripInjectedSelectionContext(userText);
  if (!CREATION_VERB.test(userOnly) || !CREATION_NOUN.test(userOnly) || EDIT_INTENT.test(userOnly)) return false;
  if (doc.nodes.length === 0) return true;
  if (CONTEXTUAL_REF.test(userOnly)) return false;
  return true;
}
