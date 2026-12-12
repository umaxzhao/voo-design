import { runAntiAiChecks } from './anti_ai_checks.js';
import { configuredImageGenerator, generateDesignReference, resolveConfiguredImageGenerator } from './images.js';
import { createDirections, pickDirection } from './directions.js';
import { generateHtml, detectDesignFormat } from './generate_html.js';
import { CanvasStreamer } from './incremental.js';
import { isAstraDesign, ASTRA_DIRECTION } from '../astra-design.js';
import { critiqueHtml, repairHtml, reviewPlacedAssets } from './critique.js';
import { setActiveDesignSystem } from '../design_system/store.js';
import { classifyPrimitiveRequest } from '../design_prejudgment.js';
import { fromStyleKit } from '../design_system/from_style_kit.js';
import { STYLE_KITS, pickStyleKit } from '../design_quality/style_kits.js';
import { supportsVision } from '../../../shared/providers.js';
import { setAgentFocusNode, clearAgentFocusNode } from '../../editor/chrome-agent-feedback.js';
import { t } from '../../../shared/i18n.js';
import {
  buildVectorConceptPrompt,
  dataUrlToRgbaBitmap,
  isUnlimitedSvgReady,
  mountVectorArtworkIntoSlot,
  vectorizeConceptBitmap,
} from '../vector_generation.js';
const FALLBACK_LAYOUT_BLUEPRINTS = {
  'playful-color': 'Bold graphic poster web (NO serif! Use bold geometric grotesque sans + mono): chunky 2px ink-bordered top utility bar -> asymmetric 60/40 hero with giant 112px two-tone display title + vibrant sunlit full-bleed product photo -> full-bleed deep cobalt or vermilion contrast statement banner with oversized metric strip (3 giant tabular figures separated by vertical rules) -> staggered asymmetric flavor showcase (tall 56% photo plate paired with 38% offset stacked tasting notes + crisp 2px bordered menu table with prices, ZERO equal 3-card row!) -> bright story split band with studio craft photo -> monumental 132px brand wordmark footer over crisp utility bar.',
  'bento-showcase': 'Industrial hardware studio stage (100% modern grotesque sans + monospace specs, NO serif!): minimal 2-corner rule-divided header -> bright silver-gray studio 50/50 split hero with giant 104px bold headline, model code index, and crisp macro hardware photo -> asymmetric modular bento grid (row 1: 64% wide dark showcase with macro photo + 34% vivid signal-orange metric tile; row 2: 38% matte tile + 60% panoramic detail) -> full-bleed obsidian dark polarity-inversion band with crisp 1px horizontal hairline technical specification datasheet (01–06 tabular rows) -> acoustic studio scene band -> monumental oversized brand wordmark footer.',
  'swiss-grid': 'Monumental type-first Swiss International broadsheet (100% bold grotesque sans, stark #FFFFFF paper + signal red #E1251B + pure black #0A0A0A ink, NO photo hero!): rule-divided issue utility bar (No. / City / Dates / Contact) -> edge-to-edge 124px giant Swiss headline spanning full width above a 2px red architectural rule and 4-column metadata strip -> framed 1px hairline 3x2 specimen contact-sheet mixing bold oversized typographic plates (Aa, Rg, 01–06) with bright studio photographs -> full-bleed deep black panoramic exhibition photo interlude with white statement text -> clean 1px rule-divided index table (participants / dates / venues) -> monumental Swiss wordmark footer.',
  'warm-artisan': '50/50 vertical split-screen sunlit atelier (warm raw linen #F3EEE6 + kiln charcoal #181614 + terracotta accent #A85432, modern high-contrast serif display + clean sans body): centered slender masthead with flanking left/right links -> 50/50 full-height split hero (left: generous open linen paper with 96px display title, address coordinates, and quiet CTA; right: edge-to-edge bright sunlit studio photograph) -> asymmetric staggered monograph lookbook (w-[58%] tall h-[520px] craft photo beside w-[36%] pt-24 shorter h-[340px] detail photo — NO equal 3-card row!) -> full-bleed deep charcoal #181614 polarity-inversion pull-quote band with 48px centered statement -> 1px hairline-divided catalog / workshop index with tabular prices & times -> monumental brand wordmark footer.',
  'cinematic-dark': 'Widescreen cinema chapter scrollytelling (deep obsidian #080A0F + cool crisp accent + stark white type): ultra-minimal 2-corner floating header -> full-bleed 820px dramatic widescreen photograph with directional dark scrim and monumental 112px lower-left display title + chapter scrubber bar -> bright high-contrast raw-paper polarity-inversion field-notes section (asymmetric 40/60 editorial essay + tall portrait plate) -> 21:9 panoramic letterbox stills pair with timecode captions -> 1px hairline-divided screening / archive index table -> monumental dark footer wordmark.',
  'luxury-serif': 'Atmospheric nocturnal salon & monograph (smoked obsidian #110E0C + warm brass #D4A359 + warm ivory #F4EFE6): centered hairline masthead -> 55/45 asymmetric dark-room hero with monumental serif display type and warm atmospheric full-bleed photo -> warm ivory #F4EFE6 polarity-inversion editorial band with oversized quote and staggered 60/38 offset plates -> 1px brass-hairline numbered program / menu ledger (01–06) with tabular hours & notes -> intimate reservation split band -> monumental wordmark footer.',
  'monochrome-print': 'Utilitarian silver-gelatin contact sheet & framed specimen web (#F7F7F5 archival paper + pure #0D0D0D ink, crisp 1px borders): rule-divided lab utility bar -> oversized grotesque poster headline + technical coordinate matrix -> asymmetric contact-sheet plate spread (numbered 01A–05A with varied ratios, crisp borders, chemical/process specs) -> full-bleed inverted darkroom black manifesto band -> structured hairline pricing & turnaround service table -> monumental wordmark footer.',
};

export function extractUserBrief(brief) {
  const raw = String(brief ?? '');
  const cut = raw.search(/\n\s*(?:Active design skills\b|###\s*Skill:|Style notes:)/i);
  const head = (cut >= 0 ? raw.slice(0, cut) : raw).trim();
  return head || raw.trim();
}

export async function runHtmlPipeline({ brief, rawBrief = null, frame, styleKitId = null, designSystem = null, skipDirections = false, editor, streamStep, config, signal = new AbortController().signal, onProgress, chooseDirection, visualReferences = [] }) {
  const astra = isAstraDesign(config?.model);
  const userBrief = String(rawBrief || '').trim() || extractUserBrief(brief);
  const progress = (stage, status) => onProgress?.({ stage, status });
  const trace = [];
  let stage = 'directions', streamer;
  let completed = false;
  let imageAssetSlots = 0;
  let imageAssetsGenerated = 0;
  let imageAssetFailures = 0;
  let vectorAssetSlots = 0;
  let vectorAssetsGenerated = 0;
  let vectorAssetFailures = 0;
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
        const ref = await (config?.htmlReferenceGenerator ?? generateDesignReference)({ brief: userBrief, frame, signal });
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
      const autoKit = presetKit || pickStyleKit(userBrief);
      const ds = designSystem ?? fromStyleKit(autoKit);
      const format = detectDesignFormat(userBrief, frame);
      const formatBlueprint = {
        poster: `Single full-bleed framed ${frame?.width || 900}x${frame?.height || 1200} print poster/cover for "${userBrief}": ZERO website navbar or footer; monumental oversized display typography + focal art-directed photograph or Unlimited-SVG emblem + crisp 1px rule-divided date/venue/edition colophon.`,
        mobile: `Native ${frame?.width || 390}x${frame?.height || 844} mobile app interface for "${userBrief}": compact top app header -> focal hero card -> horizontal filter pills -> crisp Auto Layout item list -> docked bottom tab bar (ZERO website navbar or footer).`,
        slide: `Widescreen 16:9 (${frame?.width || 1440}x${frame?.height || 810}) keynote presentation slide for "${userBrief}": crisp top chapter & "01 / 12" header -> commanding asymmetric headline + 3 tabular proof metrics paired with 1 bold focal visual (ZERO website navbar or footer).`,
        dashboard: `Single-viewport ${frame?.width || 1440}x${frame?.height || 900} pro software dashboard for "${userBrief}": slim left nav rail + compact top command bar -> modular 1px-bordered bento KPI cards, clean SVG analytics chart, live telemetry panel & structured table (ZERO marketing hero or website footer).`,
        brandBoard: `Pentagram-style ${frame?.width || 1440}x${frame?.height || 1080} brand identity VI board for "${userBrief}": asymmetric bento specimen sheet featuring Unlimited-SVG primary & inverted brand emblem lockups, HEX/Pantone color swatches, typography specimen ladder, and 1–2 real-world packaging/signage photo tiles (ZERO website navbar or footer).`,
        card: `Compact self-contained ${frame?.width || 360}x${frame?.height || 460} tactile UI card for "${userBrief}" with clear visual focal point, sharp 1px border, and crisp controls.`,
      }[format];
      const blueprint = astra ? `${format} ${frame.width}x${frame.height}. ${ASTRA_DIRECTION}` :
        formatBlueprint ||
        FALLBACK_LAYOUT_BLUEPRINTS[autoKit.id] ||
        `6-band Awwwards layout for "${userBrief}": minimal rule-divided header -> monumental 104px display hero with asymmetric 55/45 split or full-bleed photo -> staggered 60/38 offset gallery plates (no equal 3-card row!) -> full-bleed polarity-inverted high-contrast pull-quote or 21:9 photo band -> 1px hairline-divided index/spec table with tabular numbers -> monumental 128px brand wordmark footer.`;
      return [{
        id: ds.id || styleKitId || autoKit.id || 'preset-direction',
        name: designSystem ? designSystem.name : autoKit.name,
        mood: designSystem ? designSystem.colorMode : autoKit.mood,
        layoutIdea: blueprint,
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
        const dirResult = await createDirections({ brief: userBrief, frame, streamStep, config, signal, single: !chooseDirection });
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
    stage = 'generation'; progress(stage, 'in_progress');
    const generated = await generateHtml({ brief, frame, direction, streamStep, config, signal, visualReferences: references, onSnapshot: (html, meta) => { streamer.snapshot(html, meta); } });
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
      await streamer.snapshot(reviewed.html, { final: true }); await streamer.flush(); progress(stage, 'completed');
    }
    // Image slots become independent editable raster layers via cloud provider or local FLUX.2 / Qwen Image 2.1.
    const imageGenerator = (!globalThis.__VOO_DESIGN_BENCH__ || globalThis.__VOO_DESIGN_BENCH_IMAGES__)
      && (config?.htmlImageGenerator
        ?? (isLocalModel ? await resolveConfiguredImageGenerator({ preferLocal: true }) : null)
        ?? configuredImageGenerator()
        ?? await resolveConfiguredImageGenerator());
    const maxImageSlots = imageGenerator?.isLocal ? 8 : 6;
    const allImageSlots = [...streamer.previous.values()].filter(v => v.node.imagePrompt);
    // Prioritize visually largest hero/feature/gallery slots first so small thumbnails never starve anchor plates.
    const imageSlots = (allImageSlots.length > maxImageSlots
      ? [...allImageSlots].sort((a, b) =>
          ((Number(b.node.width) || 0) * (Number(b.node.height) || 0)) -
          ((Number(a.node.width) || 0) * (Number(a.node.height) || 0)),
        )
      : allImageSlots).slice(0, maxImageSlots);
    imageAssetSlots = imageSlots.length;
    const vectorSlots = [...streamer.previous.values()].filter(v => v.node.vectorPrompt).slice(0, 2);
    vectorAssetSlots = vectorSlots.length;
    const vectorConcepts = [];
    if (imageGenerator && (imageSlots.length > 0 || vectorSlots.length > 0)) {
      stage = 'images'; progress(stage, 'in_progress');
      const controller = new AbortController();
      const abort = () => controller.abort(); signal?.throwIfAborted(); signal?.addEventListener('abort', abort, { once: true });
      const totalDiffusionSlots = imageSlots.length + vectorSlots.length;
      const timeoutMs = imageGenerator.isLocal ? Math.max(180000, totalDiffusionSlots * 150000) : 25000;
      const timeout = setTimeout(abort, timeoutMs);
      const imageFocusOwner = Symbol('html-pipeline-images');
      const fillSlot = async (slot) => {
        if (controller.signal.aborted) return;
        try {
          setAgentFocusNode({ id: slot.id, ...slot.node }, t("agent.canvas.generatingImage"), { editor, owner: imageFocusOwner, durationMs: 30000 });
          const fill = await imageGenerator({ prompt: slot.node.imagePrompt, frame: { width: slot.node.width, height: slot.node.height }, signal: controller.signal });
          if (!controller.signal.aborted && fill) {
            editor.updateNode(slot.id, fill);
            setAgentFocusNode({ id: slot.id, ...slot.node }, t("agent.canvas.placingImage"), { editor, owner: imageFocusOwner });
            imageAssetsGenerated += 1;
          }
        } catch (error) {
          imageAssetFailures += 1;
          trace.push({ stage: 'images', errors: [error.message] });
        }
      };
      // Render flat vector concepts while sd-server (FLUX.2) is already warm in VRAM so there is zero extra GPU swap.
      const renderVectorConcept = async (slot) => {
        if (controller.signal.aborted) return;
        try {
          setAgentFocusNode({ id: slot.id, ...slot.node }, t("agent.canvas.generatingImage"), { editor, owner: imageFocusOwner, durationMs: 30000 });
          const fill = await imageGenerator({
            prompt: buildVectorConceptPrompt(slot.node.vectorPrompt),
            frame: { width: Math.max(256, slot.node.width || 256), height: Math.max(256, slot.node.height || 256) },
            signal: controller.signal,
          });
          if (!controller.signal.aborted && fill?.src) {
            vectorConcepts.push({ slot, fill });
          }
        } catch (error) {
          vectorAssetFailures += 1;
          trace.push({ stage: 'vectors', errors: [error.message] });
        }
      };
      try {
        const work = imageGenerator.isLocal
          ? (async () => {
              for (const slot of imageSlots) await fillSlot(slot);
              for (const slot of vectorSlots) await renderVectorConcept(slot);
            })()
          : Promise.all([...imageSlots.map(fillSlot), ...vectorSlots.map(renderVectorConcept)]);
        await Promise.race([work, new Promise(resolve => controller.signal.addEventListener('abort', resolve, { once: true }))]);
      } finally { clearTimeout(timeout); controller.abort(); signal?.removeEventListener('abort', abort); clearAgentFocusNode(imageFocusOwner); }
      signal?.throwIfAborted(); progress(stage, 'completed');
    }
    // Phase 3: Vectorize flat vector concepts via Unlimited-SVG in a single contiguous GPU pass after sd-server finishes.
    if (vectorConcepts.length > 0) {
      const unlimitedState = config?.htmlVectorGenerator
        ? { ready: true }
        : await isUnlimitedSvgReady();
      const vectorFocusOwner = Symbol('html-pipeline-vectors');
      if (unlimitedState.ready) {
        stage = 'vectors'; progress(stage, 'in_progress');
        try {
          for (const { slot, fill } of vectorConcepts) {
            signal?.throwIfAborted();
            try {
              const liveDoc = editor?.getDocument?.() ?? editor?.getDoc?.();
              const liveSlot = liveDoc?.nodes?.find((n) => n?.id === slot.id);
              const bounds = {
                x: Number(liveSlot?.x ?? slot.node.x) || 0,
                y: Number(liveSlot?.y ?? slot.node.y) || 0,
                width: Math.max(16, Number(liveSlot?.width ?? slot.node.width) || 64),
                height: Math.max(16, Number(liveSlot?.height ?? slot.node.height) || 64),
              };
              setAgentFocusNode({ id: slot.id, ...bounds }, "Unlimited-SVG", { editor, owner: vectorFocusOwner, durationMs: 45000 });
              const perSlotController = new AbortController();
              const onAbort = () => perSlotController.abort();
              signal?.addEventListener('abort', onAbort, { once: true });
              const perSlotTimer = setTimeout(() => perSlotController.abort(), 90000);
              try {
                let art;
                if (typeof config?.htmlVectorGenerator === 'function') {
                  art = await config.htmlVectorGenerator({ prompt: slot.node.vectorPrompt, src: fill.src, bounds, name: slot.node.name, signal: perSlotController.signal });
                } else {
                  const bitmap = await dataUrlToRgbaBitmap(fill.src, 512);
                  if (!bitmap) throw new Error('Could not decode vector concept bitmap');
                  art = await vectorizeConceptBitmap({
                    bitmap,
                    bounds,
                    name: slot.node.name || 'Vector emblem',
                    transparentBackdrop: true,
                    maxTokens: Math.max(bounds.width, bounds.height) <= 180 ? 8000 : 14000,
                    signal: perSlotController.signal,
                  });
                }
                if (art?.nodes?.length && !perSlotController.signal.aborted) {
                  const mounted = mountVectorArtworkIntoSlot(editor, slot.id, art);
                  if (mounted.ok) {
                    vectorAssetsGenerated += 1;
                    continue;
                  }
                }
                // If mounting failed, gracefully fall back to the rendered flat graphic image so slot is never blank.
                editor.updateNode(slot.id, fill);
                vectorAssetFailures += 1;
              } finally {
                clearTimeout(perSlotTimer);
                signal?.removeEventListener('abort', onAbort);
              }
            } catch (error) {
              if (signal?.aborted) throw error;
              // Graceful fallback: place crisp raster concept in the slot if Unlimited-SVG times out or errors.
              editor.updateNode(slot.id, fill);
              vectorAssetFailures += 1;
              trace.push({ stage: 'vectors', errors: [error?.message ?? String(error)] });
            }
          }
        } finally {
          clearAgentFocusNode(vectorFocusOwner);
        }
        signal?.throwIfAborted(); progress(stage, 'completed');
      } else {
        // Unlimited-SVG not installed: still honor the slot cleanly with the flat graphic concept raster.
        for (const { slot, fill } of vectorConcepts) {
          editor.updateNode(slot.id, fill);
        }
      }
    }
    let assetReview = '';
    if (astra && (imageAssetsGenerated || vectorConcepts.length)) {
      stage = 'critique';
      progress(stage, 'in_progress');
      try {
        const review = await reviewPlacedAssets({
          editor, frameId: streamer.frameId, brief: userBrief, streamStep, config, signal,
        });
        assetReview = review;
        trace.push({ stage: 'asset-review', review });
        progress(stage, 'completed');
      } catch (error) {
        signal.throwIfAborted();
        trace.push({ stage: 'asset-review', errors: [error.message] });
        progress(stage, 'failed');
        assetReview = t('agent.htmlPipeline.reviewUnavailable');
      }
    }
    const missing = imageAssetSlots - imageAssetsGenerated + vectorAssetSlots - vectorConcepts.length;
    if (astra && missing > 0) assetReview = [t('agent.htmlPipeline.missingAssets', { count: missing }), assetReview].filter(Boolean).join(' ');
    editor.clearSelection?.();
    if (streamer?.frameId) {
      const finalDoc = editor?.getDocument?.() ?? editor?.getDoc?.();
      const rootNode = finalDoc?.nodes?.find((n) => n?.id === streamer.frameId);
      if (rootNode?.width > 0 && rootNode?.height > 0) {
        editor.zoomToSelection?.([rootNode]);
      }
    }
    signal?.throwIfAborted();
    setActiveDesignSystem(editor, direction.designSystem);
    completed = true;
    const visualReferenceSource = generatedReference ? 'generated' : references.length ? 'provided' : 'none';
    return { html: reviewed.html, assetReview, directionId: direction.id, frameId: streamer.frameId ?? null, nodeCount: streamer.previous.size, verbosityPenalty: checks.verbosityPenalty, visualReferenceGenerated: Boolean(generatedReference), visualReferenceSource, visualReferences: references, imageAssetSlots, imageAssetsGenerated, imageAssetFailures, vectorAssetSlots, vectorAssetsGenerated, vectorAssetFailures, trace };
  } catch (error) { progress(stage, signal?.aborted ? 'cancelled' : 'failed'); throw error; }
  finally {
    if (streamer) { try { await streamer.flush(); } finally { streamer.finish({ discard: !completed || signal?.aborted }); } }
  }
}
const CREATION_VERB = /\b(?:create|build|design|generate|make|draw|sketch)\b|(?:生成|创建|设计|制作|搭建|构建|绘制|画|做|来一[张个套份])/i;
const CREATION_NOUN = /\b(?:canvas|ui|layout|form|card|screen|page|website|dashboard|landing|app|interface|poster|modal|home|hero|slide|deck|keynote|cover|sleeve|board|console|widget|player)\b|(?:页面|界面|落地页|首页|官网|网站|看板|仪表盘|控制台|大屏|应用|app|海报|展讯|邀请函|移动端|幻灯片|演示文稿|演示|PPT|详情页|卡片|表单|导航页|作品集|封面|唱片|专辑|规范板|品牌手册|视觉识别|VI|播放器|小组件)/i;
const DIRECT_CANVAS_TOOL = /(?:\b(?:use|using|call|via)\s+|使用\s*|调用\s*)`?(?:build_layout|stream_layout|create_frame|create_shape)\b/i;
const EDIT_INTENT = /\b(?:edit|refine|fix|update|existing)\b|(?:修改|调整|修复|更新|(?<!可)编辑(?!(?:风|风格|排版|版式|专栏|感|式|部|精选|推荐|器))|修改一下|现有|已有)/i;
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
  // The welcome composer appends its scene guidance to the user's words. That
  // guidance ("poster/social/one-pager") must not decide the transport: it
  // turned a single rectangle request into an HTML page generation.
  const userBrief = userOnly.replace(/\n\s*Creation guide\s*[\u2014\u2013-][\s\S]*$/i, "").trim() || userOnly;
  // A single primitive shape belongs in the canvas tool loop (create_shape),
  // never in an HTML page generation with no canvas tools.
  if (classifyPrimitiveRequest(userBrief).primitive) return false;
  if (DIRECT_CANVAS_TOOL.test(userBrief)) return false;
  if (!CREATION_VERB.test(userBrief) || !CREATION_NOUN.test(userBrief) || EDIT_INTENT.test(userBrief)) return false;
  if (doc.nodes.length === 0) return true;
  if (CONTEXTUAL_REF.test(userBrief)) return false;
  return true;
}
