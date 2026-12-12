// canvas_tools.js must evaluate before the HTML pipeline: it imports
// canvas_tools_build_layout.js and reads BUILD_LAYOUT_SCHEMA at load time, which is
// undefined if the import cycle starts from build_layout instead.
import { AGENT_DEFAULTS, READ_ONLY_TOOL_NAMES } from "./canvas_tools.js";
import { beforeCreation, createTurnGuard, verifySceneWrite, writeKeys } from './turn_verification.js';
import { readDocumentRevision } from "./document_revision.js";
import { runHtmlPipeline, shouldUseHtmlPipeline, stripInjectedSelectionContext } from './html_pipeline/pipeline.js';
import {
  DESIGN_ARCHETYPE,
  classifyPrimitiveRequest,
  formatDesignPrejudgmentPrompt,
  formatPrimitiveRoutingPrompt,
  normalizeAgentFrameNesting,
  prejudgeDesignBrief,
  selectToolsForTurn,
} from './design_prejudgment.js';
import { getActiveDesignSystem, setActiveDesignSystem } from './design_system/store.js';
import { fromStyleKit } from './design_system/from_style_kit.js';
import { streamChatTurn } from "./chat_stream.js";
import { ASTRA_WORKFLOW, actionableLint, briefSkills, isAstraDesign } from "./astra-design.js";
import { UI_RULES } from "./html_pipeline/rules.js";
import { designSystemPromptBlock } from "./design_system/apply.js";
import { STYLE_KITS, buildDesignQualityPrompt, lintDesign, pickStyleKit } from "./design_quality/index.js";
import { buildDocumentDesignContext } from "../editor/design_tokens.js";
import { closeCodexSession } from "../components/agent-panel/codex_transport.js";
import { abortable } from "./abortable.js";
import { isCliAgentModel } from "./cli_agent_step.js";
import { supportsVision } from "../../shared/providers.js";
import { getSetting } from "../../shared/settings.js";
import { t } from "../../shared/i18n.js";
import { logAgentTool } from "./llm_turn_diagnostics.js";
import { AGENT_SKILLS_KEY, formatEnabledSkillsPrompt, resolveAgentSkills } from "../../shared/agent_skills.js";
import { detectOutOfScopeRequest, formatOutOfScopeRefusal } from "./request_guard.js";

export const AGENT_ERROR = Object.freeze({
  STEP_LIMIT: "agentStepLimit",
  NO_CANVAS_CONTENT: "agentNoCanvasContent",
});

const CONTEXT_OVERFLOW_RE = /exceed_context_size|exceeds the available context|maximum context length|context[_ ]length[_ ]exceeded|n_ctx/i;

/** Compact oversized inspection JSON payloads so local 32K models never overflow n_ctx. */
export function compactToolResultForLocalContext(toolName, rawContent, maxChars = 9000) {
  const text = typeof rawContent === "string" ? rawContent : JSON.stringify(rawContent ?? null);
  if (!text || text.length <= maxChars) return text;
  try {
    const parsed = JSON.parse(text);
    const shrinkTree = (value, depth = 0) => {
      if (value == null || typeof value !== "object") {
        if (typeof value === "string" && value.length > 240) return `${value.slice(0, 240)}…`;
        return value;
      }
      if (Array.isArray(value)) {
        const cap = depth === 0 ? 40 : depth === 1 ? 20 : 8;
        const sliced = value.slice(0, cap).map((item) => shrinkTree(item, depth + 1));
        if (value.length > cap) sliced.push({ _omittedItems: value.length - cap });
        return sliced;
      }
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        if (k === "src" && typeof v === "string" && v.startsWith("data:")) {
          out[k] = "[inline-image]";
          continue;
        }
        if (depth >= 3 && (k === "children" || k === "nodes") && Array.isArray(v)) {
          out[k] = `[${v.length} nested items omitted]`;
          continue;
        }
        out[k] = shrinkTree(v, depth + 1);
      }
      return out;
    };
    const compacted = JSON.stringify({
      _truncatedForLocalContext: true,
      _tool: toolName,
      _hint: "Payload compacted for local 32K context; target specific section frame IDs for deeper inspection.",
      ...((parsed && typeof parsed === "object" && !Array.isArray(parsed)) ? shrinkTree(parsed, 0) : { data: shrinkTree(parsed, 0) }),
    });
    if (compacted.length <= maxChars) return compacted;
    return `${compacted.slice(0, Math.max(400, maxChars - 120))}…"}`;
  } catch {
    return `${text.slice(0, Math.max(400, maxChars - 80))}… (truncated for local 32K context)`;
  }
}

function messageCharLength(msg) {
  if (!msg) return 0;
  let len = 0;
  if (typeof msg.content === "string") len += msg.content.length;
  else if (Array.isArray(msg.content)) {
    len += msg.content.reduce((sum, part) => sum + (typeof part?.text === "string" ? part.text.length : 1200), 0);
  }
  if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
    try {
      len += JSON.stringify(msg.tool_calls).length;
    } catch {
      len += msg.tool_calls.length * 400;
    }
  }
  return len;
}

/** Trim messages in place before calling a local 32K LLM so prompt + tool schemas stay safely under n_ctx. */
export function trimMessagesForLocalContext(messages, maxChars = 32000) {
  if (!Array.isArray(messages) || messages.length <= 2) return messages;
  const totalChars = () => messages.reduce((sum, m) => sum + messageCharLength(m), 0);
  if (totalChars() <= maxChars) return messages;

  // 1. Shrink older tool results first (keep the most recent 4 messages fuller).
  for (let i = 1; i < messages.length - 4 && totalChars() > maxChars; i += 1) {
    const m = messages[i];
    if (m?.role === "tool" && typeof m.content === "string" && m.content.length > 320) {
      messages[i] = { ...m, content: `${m.content.slice(0, 320)}… (older tool output compacted)` };
    }
  }
  // 2. Drop oldest historical messages (index 1..) before the latest user prompt while keeping system[0] and the active turn.
  while (messages.length > 2 && totalChars() > maxChars) {
    const curLastUser = messages.map((m, idx) => (m?.role === "user" ? idx : -1)).filter((i) => i > 0).at(-1) ?? 1;
    if (curLastUser <= 1) break;
    messages.splice(1, 1);
  }
  // 3. If the active turn's own tool results are still huge, tighten them proportionally.
  const activeStart = (messages.map((m, idx) => (m?.role === "user" ? idx : -1)).filter((i) => i > 0).at(-1) ?? 1) + 1;
  for (let i = activeStart; i < messages.length && totalChars() > maxChars; i += 1) {
    const m = messages[i];
    if (m?.role === "tool" && typeof m.content === "string" && m.content.length > 2200) {
      messages[i] = { ...m, content: compactToolResultForLocalContext("tool", m.content, 2200) };
    }
  }
  // 4. For long multi-step turns (e.g. 40+ inspect/mutate calls in "Optimize Layout"),
  // drop the oldest complete (assistant + its tool responses) round inside the active turn
  // while always preserving system[0], the user prompt, and at least the latest round.
  while (totalChars() > maxChars) {
    const curLastUser = messages.map((m, idx) => (m?.role === "user" ? idx : -1)).filter((i) => i > 0).at(-1) ?? 1;
    const firstRoundIdx = curLastUser + 1;
    if (firstRoundIdx >= messages.length - 2) break;
    let endIdx = firstRoundIdx + 1;
    if (messages[firstRoundIdx]?.role === "assistant") {
      while (endIdx < messages.length && messages[endIdx]?.role === "tool") endIdx += 1;
    }
    if (endIdx >= messages.length - 1) break;
    messages.splice(firstRoundIdx, endIdx - firstRoundIdx);
  }
  // 5. Last resort: cap the system prompt tail while keeping core workflow instructions.
  // The cap follows the remaining budget, not a fixed 10K: a retry budget below the
  // old cap left nothing to trim when the rest of the turn was already small.
  const systemSuffix = "\n...(trimmed for local 32K context)";
  if (totalChars() > maxChars && typeof messages[0]?.content === "string") {
    const otherChars = totalChars() - messageCharLength(messages[0]);
    const budget = Math.max(400, maxChars - otherChars - systemSuffix.length);
    if (messages[0].content.length > budget) {
      messages[0] = { ...messages[0], content: `${messages[0].content.slice(0, budget)}${systemSuffix}` };
    }
  }
  return messages;
}

const TOOL_WORKFLOW = `You are a design agent inside a free-form design canvas (like Pencil/Figma). You change the document only by calling tools; every tool's schema documents its arguments.

Workflow:
0. Plan: for any task needing more than ~3 edits, call update_plan with short steps first, mark exactly one step in_progress while you work, and mark steps done as you finish them.
1. Inspect first: inspect_layer_tree / describe_selection / find_layers (by name or kind) before editing; list_styles and list_variables before creating new ones.
You may return multiple tool calls in a single step; all will execute. Use build_layout to efficiently create many layers or a whole tree in one call.
2. Structure: create_frame for containers (optionally with horizontal/vertical auto layout, gap, padding); create_shape for rect/ellipse/text; create_path for vector art (SVG d); place_image for raster at exact geometry when provided by the user; place_model3d for .glb 3D models (when using Forma MCP, export .glb then call place_model3d with filePath and formaScript, or pass replaceLayerId to iteratively update an existing model3d layer). For one poster or composed page, create one top-level Frame and nest its artwork and editable text layers under that Frame.
3. Arrange: align_layers and distribute_layers instead of hand-computing coordinates. For responsive UI, use frame Auto Layout direction, wrap, per-side padding, item/line gaps, alignment, distribution and fixed/hug sizing; set child layoutWidth/layoutHeight to fixed/hug/fill and layoutPosition to flow/absolute. Use no Auto Layout for free-form posters. Use mutate_auto_layout for frames; mutate_layer_layout/style/text or batch_mutate_layers for edits; group_layers/ungroup_layers, reorder_layer, rename_layer (name every layer meaningfully).
4. Reuse: create_component then create_instance; set_instance_override, reset_instance_overrides, swap_instance for variants. Design tokens: create_variable_collection, add_variable_mode, create_variable, set_variable_value, set_active_mode, bind_variable; styles via create_style/apply_style; set_text_range_style for rich text; get_path_nodes/edit_path_nodes for vector edits.
5. Scene ops: boolean_combine merges shapes (union/subtract/intersect/exclude); set_constraints (left/right/center/scale, top/bottom/center/scale) so children follow frame resizes; export_layers rasterizes layers to base64 PNG for verification or handoff.
`;
export const SYSTEM_PROMPT = `${TOOL_WORKFLOW}6. Verify & finish cleanly: After multi-step edits check inspect_layer_tree or at most one capture_canvas pass (plus inspect_layout for clipped/overflow/overlap/contrast). Set clipsContent: true on cards, cover art containers, and frames holding decorative shapes or images so artwork stays cleanly inside bounds. NEVER create throwaway "Probe" or scratch test frames; if any temporary helper layer is ever created, delete it before finishing. Once the requested elements are visible and aligned, stop and reply concisely — do not keep micro-tweaking until hitting the step limit. If a step went wrong, use undo (and redo) rather than piling on fixes.
Design quality: plan first. Default to auto-layout frames for UI and composed layouts; pass layout horizontal or vertical explicitly. Reserve layout: "none" for posters, free-form art, or intentional absolute placement. For UI, use nested Auto Layout frames for navigation/toolbars, card content, form controls, repeated list rows and button groups; keep children in flow and use absolute placement only for intentional overlays. Use spacing scale 4/8/12/16/24/32/48/64; establish typography hierarchy (display, heading, body, caption), consistent radius and clear contrast. Create color tokens/variables before use and bind them. Keep initial token setup small, then build the layout before expanding the palette. For a poster/layout brief, create visible canvas layers in this turn; plans and variables alone do not complete it. Prefer building the full component/card in 1-2 build_layout calls rather than dozens of one-off mutations. On tool failure inspect the error, correct arguments and retry once; report unresolved failures. Never claim that a lookup tool returned nothing unless its actual result was empty: if find_layers or inspect_layer_tree returns layer IDs, use those exact IDs with the mutation tools before concluding an edit is impossible. Do not stop after inspection without attempting the mutation.
7. Design quality: honor the Design quality block below — one style kit, tokens first, clear hierarchy, no AI-template smells. For UI generation use Lucide icons (create_icon), never emoji as icons. Photography & hero visuals: ALWAYS call generate_image (powered by local Qwen Image 2.1 / FLUX.2) for real photography, product shots, portraits, and rich hero artwork — NEVER fake photography with plain colored rectangles or crude SVG shapes. Vector artwork & logos: call generate_vector (automatically powered by local Unlimited-SVG for smooth, studio-grade editable vector logos, emblems, and illustrations!) or vectorize_image (unlimited-svg / rustorizer) to trace an existing image layer; use upscale_image for 2x/4x super-resolution, and edit_image for background removal/replacement. For HTML generation use Tailwind utility classes for layout and styling. Use short copy for on-canvas UI text: prefer concise labels, headlines and body text; avoid chatty paragraphs. When the user asks for code, call export_code (html | react | css) and report the file name plus warnings.
Keep replies short.`;


function activeEditor() {
  return typeof window !== "undefined" ? window.__vooEditor ?? null : null;
}

function documentFingerprint(editor) {
  if (!editor) return null;
  try {
    if (typeof editor.serialise === "function") return String(editor.serialise());
    const doc = editor.getDocument?.() ?? editor.getDoc?.() ?? null;
    return doc ? JSON.stringify(doc) : null;
  } catch {
    return null;
  }
}

/**
 * Tools whose receipt must be backed by a real document change. State-only
 * tools (set_active_mode, bind_variable, …) are excluded: they can succeed
 * without touching the serialised document.
 */
const WRITE_RECEIPT_RE =
  /^(?:build_layout|create_|mutate_|batch_mutate|group_layers|ungroup_layers|reorder_layer|delete_|duplicate_|place_|generate_|align_layers|distribute_layers|boolean_combine)/;

/**
 * A write is only trusted when it either changed the document or returned a
 * receipt. An empty result with an unchanged document is the silent no-op
 * that made multi-step sessions look successful while writing nothing.
 */
export function classifyToolOutcome({ isWrite, before, after, result } = {}) {
  if (!isWrite) return "ok";
  if (before != null && after != null && before !== after) return "ok";
  const empty =
    result == null ||
    result === "" ||
    (typeof result === "object" && !Array.isArray(result) && Object.keys(result).length === 0);
  return empty ? "noEffect" : "ok";
}

/** Temporarily silences per-call commit entry points (older test/engine hosts). */
function suppressPerCallCommits(editor) {
  const restores = [];
  for (const key of ["commitEditorDocument", "commit"]) {
    const original = editor?.[key];
    if (typeof original !== "function") continue;
    try {
      editor[key] = () => undefined;
      if (editor[key] !== original) restores.push(() => (editor[key] = original));
    } catch {
      // A frozen host keeps its own batching; nothing to restore.
    }
  }
  return () => {
    for (const restore of restores.reverse()) restore();
  };
}

/**
 * Runs one user turn. `executeTool(name, args)` performs a canvas tool and
 * returns a JSON-serialisable result; a thrown error is reported back to the
 * model rather than swallowed.
 *
 * All mutating tool calls in the turn share one history batch: per-call commits
 * are suppressed and a single `AI: Agent turn` entry is committed at the end.
 */
export async function runAgentTurn({
  config, history, userText, tools, executeTool, signal, onText, onToolEvent,
  maxSteps = AGENT_DEFAULTS.maxSteps, styleNote = "", personaPrompt = "", styleId = null, sceneKind = null,
  designSystem = null, streamStep = streamChatTurn, htmlPipeline, onProgress,
  chooseDirection, onVariant, variantCount = 1, frame, visualReferences = [],
  editor: targetEditor = null, targetContext = null, turnGuard = null,
}) {
  // Requests for real account data or irreversible external actions are
  // answered with a refusal before any model call: a plausible-looking
  // fabricated answer is worse than an honest boundary.
  const outOfScope = detectOutOfScopeRequest(userText);
  if (outOfScope) return formatOutOfScopeRefusal(outOfScope, t);
  const astra = isAstraDesign(config?.model);
  const skills = resolveAgentSkills(getSetting(AGENT_SKILLS_KEY));
  const turnSkills = astra ? briefSkills(skills) : skills;
  const promptParts = [astra ? ASTRA_WORKFLOW : SYSTEM_PROMPT];
  const primitiveRouting = formatPrimitiveRoutingPrompt(classifyPrimitiveRequest(userText));
  if (primitiveRouting) promptParts.push(primitiveRouting);
  if (personaPrompt && personaPrompt.trim()) promptParts.push(personaPrompt.trim());
  if (styleNote && styleNote.trim()) promptParts.push(`Style notes from the user: ${styleNote.trim()}`);
  if (astra && frame?.width > 0 && frame?.height > 0) {
    promptParts.push(`Requested frame: ${frame.width}x${frame.height} at (${frame.x ?? 0}, ${frame.y ?? 0}).`);
  }
  const base = promptParts.join("\n\n");
  let qualityOff = globalThis.__VOO_DESIGN_QUALITY_OFF__ === true;
  try { qualityOff ||= globalThis.localStorage?.getItem("voo.designQuality") === "off"; } catch {}
  const editor = targetEditor ?? activeEditor();
  const guard = turnGuard ?? createTurnGuard(editor, targetContext);
  guard.assertCurrent();
  const initialDoc = editor?.getDocument?.() ?? editor?.getDoc?.() ?? null;
  const prejudgment = prejudgeDesignBrief(userText, initialDoc);
  // One signal per turn: CLI transports key their session on it and the HTML
  // pipeline aborts through it, so it must exist before the pipeline branch.
  const turnSignal = signal ?? new AbortController().signal;
  // HTML generation calls the model without canvas tools. Keep it for explicit
  // HTML workflows and the multi-direction comparison flow.
  const useHtml = htmlPipeline ?? (!astra || variantCount > 1
    || !tools.length || /\bhtml\b/i.test(stripInjectedSelectionContext(userText)));
  if (!guard.scoped && !qualityOff && shouldUseHtmlPipeline({ editor, userText, enabled: useHtml })) {
    const doc = initialDoc;
    const cleanUserText = stripInjectedSelectionContext(userText);
    const posMatch = cleanUserText.match(/x\s*[:=]\s*(-?\d+)\s*[,，\s]+y\s*[:=]\s*(-?\d+)/i);
    const existingNodes = Array.isArray(doc?.nodes) ? doc.nodes : [];
    const maxRight = existingNodes.reduce((acc, n) => {
      if (!n || (n.parentId && n.parentId !== "root")) return acc;
      const right = (Number(n.x) || 0) + (Number(n.width) || 0);
      return Number.isFinite(right) ? Math.max(acc, right) : acc;
    }, 0);
    const defaultWidth = prejudgment.width;
    const defaultHeight = prejudgment.height;
    const defaultX = posMatch ? Number(posMatch[1]) : (existingNodes.length > 0 ? Math.round(maxRight + 160) : prejudgment.x);
    const defaultY = posMatch ? Number(posMatch[2]) : (existingNodes.length > 0 ? 0 : prejudgment.y);
    const baseFrame = frame ?? { width: defaultWidth, height: defaultHeight, x: defaultX, y: defaultY };
    const briefParts = [cleanUserText];
    const enabledSkillsBrief = formatEnabledSkillsPrompt(
      turnSkills,
      { userText, archetype: prejudgment.archetype },
    );
    if (enabledSkillsBrief) briefParts.push(enabledSkillsBrief);
    if (personaPrompt && personaPrompt.trim()) briefParts.push(personaPrompt.trim());
    if (styleNote) briefParts.push(`Style notes: ${styleNote}`);
    const brief = briefParts.join("\n");
    // Variants: the same brief, the same pipeline, N different art directions,
    // laid out side by side so the user can compare them in place.
    const count = Math.max(1, Math.min(4, Math.round(Number(variantCount) || 1)));
    const variants = [];
    const results = [];
    let sharedVisualReferences = visualReferences;
    for (let index = 0; index < count; index += 1) {
      turnSignal.throwIfAborted();
      const variantFrame = {
        ...baseFrame,
        x: (baseFrame.x ?? 0) + index * ((baseFrame.width || 1440) + 80),
      };
      const result = await runHtmlPipeline({
        brief,
        rawBrief: cleanUserText,
        frame: variantFrame,
        styleKitId: styleId,
        designSystem,
        skipDirections: !astra && prejudgment.archetype === DESIGN_ARCHETYPE.CARD,
        editor, streamStep, config, signal: turnSignal,
        onProgress,
        visualReferences: sharedVisualReferences,
        chooseDirection: chooseDirection
          ? (choices, options = {}) => chooseDirection(choices, { ...options, variantIndex: index })
          : undefined,
      });
      if (result.visualReferences?.length) sharedVisualReferences = result.visualReferences;
      results.push(result);
      const variant = {
        index,
        frameId: result.frameId ?? null,
        directionId: result.directionId,
        nodeCount: result.nodeCount,
      };
      variants.push(variant);
      onVariant?.(variant);
    }
    if (count === 1) {
      const first = results[0];
      const review = first.assetReview ? "\n" + first.assetReview : "";
      if (first.imageAssetsGenerated > 0) {
        const key = "agent.htmlPipeline.createdWithImages";
        const msg = t(key, { layers: first.nodeCount, images: first.imageAssetsGenerated });
        return (msg === key
          ? `Created editable page on canvas (${first.nodeCount} layers, ${first.imageAssetsGenerated} generated images).`
          : msg) + review;
      }
      const key = "agent.htmlPipeline.created";
      const msg = t(key, { layers: first.nodeCount });
      return (msg === key ? `Created editable page on canvas (${first.nodeCount} layers).` : msg) + review;
    }
    const framesText = variants.map((variant) => `${variant.index + 1}:${variant.frameId ?? "?"}`).join(", ");
    const vKey = "agent.htmlPipeline.createdVariants";
    const vMsg = t(vKey, { count: variants.length, frames: framesText });
    const notes = results.flatMap((item, i) => item.assetReview ? [`${i + 1}. ${item.assetReview}`] : []);
    const summary = vMsg === vKey
      ? `Created ${variants.length} variants side by side (frames ${framesText}). Compare them, keep the best one and delete the others.`
      : vMsg;
    return [summary, ...notes].join("\n");
  }
  const before = documentFingerprint(editor);
  const modelSupportsVision = supportsVision(config?.model);
  const isKnownTextOnlyModel = Boolean(config?.model) && !modelSupportsVision;
  const explicitKit = styleId ? STYLE_KITS[styleId] : null;
  const kit = explicitKit?.id ? explicitKit : astra ? null : pickStyleKit(userText);
  let activeDesignSystem = null;
  if (!qualityOff) {
    const doc = editor?.getDocument?.() ?? editor?.getDoc?.();
    // An explicit welcome-screen choice wins over the document's stored system.
    activeDesignSystem = designSystem ?? (astra && kit ? fromStyleKit(kit) : getActiveDesignSystem(doc)) ?? (kit && fromStyleKit(kit));
    // A prompt fallback must not mutate the document or create an undo entry.
  }
  const isLocalModel =
    config?.providerId === "local" ||
    String(config?.model || "").startsWith("local::") ||
    String(config?.baseUrl || "").includes("127.0.0.1:1234") ||
    String(config?.baseUrl || "").includes("localhost:1234");
  const rawDocumentContext = buildDocumentDesignContext(editor?.getDocument?.(), { userText, history });
  const documentContext =
    isLocalModel && rawDocumentContext.length > 3000
      ? `${rawDocumentContext.slice(0, 3000)}\n...(document summary truncated for local 32k context)`
      : rawDocumentContext;
  const skillsContext = formatEnabledSkillsPrompt(
    turnSkills,
    { userText, archetype: prejudgment.archetype },
  );
  const prejudgmentContext = qualityOff ? "" : astra
    ? `\nCanvas ${prejudgment.docWidth}x${prejudgment.docHeight}, ${prejudgment.nodeCount} layers.`
    : formatDesignPrejudgmentPrompt(prejudgment, { supportsVision: modelSupportsVision });
  const designPrompt = qualityOff ? base : astra
    ? [base, activeDesignSystem && designSystemPromptBlock(activeDesignSystem).replace(UI_RULES, "")].filter(Boolean).join("\n\n")
    : `${base}\n\n${buildDesignQualityPrompt({ userText, kit, designSystem: activeDesignSystem, sceneKind })}`;
  const system = designPrompt + prejudgmentContext + documentContext + skillsContext;
  const referenceImages = visualReferences.filter((image) => typeof image?.dataUrl === "string" && image.dataUrl.startsWith("data:image/"));
  const userContent = referenceImages.length && modelSupportsVision
    ? [
        { type: "text", text: `${userText}\nUse the attached images as visual references; keep the final design editable.` },
        ...referenceImages.map((image) => ({ type: "image_url", image_url: { url: image.dataUrl } })),
      ]
    : userText;
  // On local 32K-context models, keep only the last 4 turns and strip historical base64 images / huge HTML dumps
  // so long multi-turn sessions never hit exceed_context_size_error.
  const effectiveHistory = isLocalModel
    ? (Array.isArray(history) ? history.slice(-8) : []).map((msg) => {
        if (!msg || typeof msg !== "object") return msg;
        if (Array.isArray(msg.content)) {
          const textParts = msg.content
            .filter((p) => p?.type === "text" && typeof p.text === "string")
            .map((p) => p.text.slice(0, 600));
          return { ...msg, content: textParts.join("\n") || "[previous visual message]" };
        }
        if (typeof msg.content === "string" && msg.content.length > 800) {
          return { ...msg, content: `${msg.content.slice(0, 800)}…` };
        }
        return msg;
      })
    : history;
  const messages = [
    { role: "system", content: system },
    ...effectiveHistory,
    { role: "user", content: userContent },
  ];
  let mutated = false, writesSinceCapture = 0, verificationNudged = false;
  let retryNudged = false, failurePending = false, canvasCreated = false;
  const completed = new Map();
  const writeErrors = new Map();
  let creationNudged = false, lintReport = null, lintNudged = false;
  let selectionEdited = false;
  let visibleErrors = null;
  const creationTools = new Set([
    "build_layout", "create_frame", "create_shape", "create_path", "place_image", "place_model3d",
    "generate_image", "generate_image_web", "generate_vector", "vectorize_image", "upscale_image",
    "edit_image", "stock_image", "create_icon", "create_instance", "create_nodes", "edit_html",
  ]);
  // Only creation briefs require new content; inspection and token-only tasks remain valid.
  // Without a creation tool in the toolset the requirement cannot be met, so do not enforce it.
  const needsCanvasContent = tools.some(tool => creationTools.has(tool?.function?.name))
    && /(?:create|draft|design|build|make).{0,60}(?:poster|layout|screen|landing page|dashboard)|(?:草拟|设计|生成|绘制|制作).{0,30}(?:海报|版式|页面|界面)/i.test(stripInjectedSelectionContext(userText));
  const canCapture = tools.some(tool => tool.function?.name === "capture_canvas");
  // Nested text completion for generate_vector. CLI transports drive their own
  // agent loop and cannot be nested, so only API models expose this helper.
  const llm = config?.model && !isCliAgentModel(config.model)
    ? {
        complete: async ({ system, user, signal: callSignal }) => {
          const out = await streamStep({
            config,
            messages: [
              { role: "system", content: String(system ?? "") },
              { role: "user", content: String(user ?? "") },
            ],
            tools: [],
            signal: callSignal ?? turnSignal,
            onText: () => {},
          });
          return out?.text ?? "";
        },
      }
    : null;
  const turnRevision = readDocumentRevision(editor);
  const toolContext = {
    signal: turnSignal,
    ...(llm ? { llm } : {}),
    ...(editor ? { editor } : {}),
    ...(turnRevision !== null ? { documentRevision: turnRevision } : {}),
  };

  const turnTools = astra ? tools : selectToolsForTurn(tools, userText);
  const runSteps = async () => {
    for (let step = 0; step < maxSteps; step += 1) {
      if (turnSignal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      if (isLocalModel) trimMessagesForLocalContext(messages, 32000);
      let stepResult;
      try {
        stepResult = await abortable(() => streamStep({
          config,
          messages,
          tools: turnTools,
          signal: turnSignal,
          onText: (text) => { if (!turnSignal.aborted) onText?.(text); },
        }), turnSignal);
      } catch (stepErr) {
        const msg = String(stepErr?.message || stepErr || "");
        if (isLocalModel && CONTEXT_OVERFLOW_RE.test(msg)) {
          // The server counts tokens, not characters, so a prompt under the
          // 16K-char line can still overflow n_ctx. Trim relative to what was
          // actually sent, or the retry repeats the same oversized prompt.
          const sentChars = messages.reduce((sum, m) => sum + messageCharLength(m), 0);
          trimMessagesForLocalContext(messages, Math.max(4000, Math.floor(sentChars * 0.6)));
          stepResult = await abortable(() => streamStep({
            config,
            messages,
            tools: turnTools,
            signal: turnSignal,
            onText: (text) => { if (!turnSignal.aborted) onText?.(text); },
          }), turnSignal);
        } else if (isLocalModel && /Failed to parse tool call arguments as JSON/i.test(msg)) {
          // Local llama-server returns HTTP 500 when a tool call emits truncated/malformed JSON;
          // retry once with compact valid JSON guidance, and if a second JSON-parse 500 happens
          // (common after long edit sessions), summarize cleanly with tools disabled instead of crashing.
          messages.push({
            role: "user",
            content: "Your previous tool call had invalid/truncated JSON arguments. Retry once with compact, strictly valid JSON arguments, or summarize the completed edits without calling more tools.",
          });
          trimMessagesForLocalContext(messages, 36000);
          try {
            stepResult = await abortable(() => streamStep({
              config,
              messages,
              tools: turnTools,
              signal: turnSignal,
              onText: (text) => { if (!turnSignal.aborted) onText?.(text); },
            }), turnSignal);
          } catch (retryErr) {
            const retryMsg = String(retryErr?.message || retryErr || "");
            if (!/Failed to parse tool call arguments as JSON/i.test(retryMsg)) throw retryErr;
            trimMessagesForLocalContext(messages, 28000);
            stepResult = await abortable(() => streamStep({
              config,
              messages: [
                ...messages,
                { role: "user", content: "Do not call any tools. Briefly summarize the edits you already applied in the user's language." },
              ],
              tools: [],
              signal: turnSignal,
              onText: (text) => { if (!turnSignal.aborted) onText?.(text); },
            }), turnSignal);
          }
        } else {
          throw stepErr;
        }
      }
      const { text, toolCalls } = stepResult;
      turnSignal.throwIfAborted();
      guard.assertCurrent();
      if (toolCalls.length === 0) {
        if (writeErrors.size && retryNudged) throw writeErrors.values().next().value;
        if (needsCanvasContent && !canvasCreated && !selectionEdited && !writeErrors.size) {
          if (creationNudged) throw Object.assign(new Error(AGENT_ERROR.NO_CANVAS_CONTENT), { code: AGENT_ERROR.NO_CANVAS_CONTENT });
          creationNudged = true;
          const content = guard.scoped
            ? 'No edit to the selected layers has been verified. Apply the requested changes to the target IDs and inspect the result.'
            : 'The brief requires visible canvas content. Only setup has been completed. Now create the poster/layout using create_frame and create_shape (or other available canvas creation tools), then capture_canvas to verify. Do not stop at plans or variables.';
          messages.push({ role: 'assistant', content: text || null }, { role: 'user', content });
          continue;
        }
        if (failurePending && !retryNudged) {
          retryNudged = true;
          messages.push({ role: "assistant", content: text || null }, { role: "user", content: "A tool failed. Inspect its error and retry once with corrected arguments, or explain why it cannot be completed." });
          continue;
        }
        const generatedDesignNeedsVerification =
          needsCanvasContent && canvasCreated && writesSinceCapture > 0;
        if (
          !isKnownTextOnlyModel &&
          canCapture &&
          (generatedDesignNeedsVerification || writesSinceCapture >= 2) &&
          !verificationNudged
        ) {
          verificationNudged = true;
          messages.push({ role: "assistant", content: text || null }, { role: "user", content: "Before finishing, call capture_canvas once to verify the generated design. Review the image and fix only critical visible problems, then finish." });
          continue;
        }
        // For text-only models (e.g. DeepSeek, local LLMs), run the zero-token
        // deterministic layout linter directly instead of wasting a capture_canvas turn.
        if (isKnownTextOnlyModel && !lintReport && mutated && editor) {
          try {
            const doc = editor.getDocument?.() ?? editor.getDoc?.();
            if (doc) lintReport = lintDesign(doc);
          } catch {
            lintReport = null;
          }
        }
        // Bounded automatic quality gate: a low deterministic layout score gets
        // exactly one repair pass, and only for a design with real content.
        if (
          lintReport &&
          !lintNudged &&
          (lintReport.metrics?.nodeCount ?? 0) >= 3 &&
          lintReport.score < 60 && (!astra || visibleErrors?.length)
        ) {
          lintNudged = true;
          const issues = (visibleErrors ?? lintReport.issues ?? [])
            .filter((issue) => issue.severity === "error")
            .slice(0, 5)
            .map((issue) => `${issue.rule}: ${issue.message}`)
            .join("; ");
          messages.push({ role: "assistant", content: text || null }, {
            role: "user",
            content: `Automated layout check scored ${lintReport.score}/100. Fix the highest-impact problems (${issues || "overflow, clipping, contrast"}), then finish concisely. Do not start over.`,
          });
          continue;
        }
        return text;
      }

      messages.push({
        role: "assistant",
        content: text || null,
        tool_calls: toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.arguments },
        })),
      });
      const followUp = [];
      for (const call of toolCalls) {
        if (turnSignal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        guard.assertCurrent();
        const writing = !READ_ONLY_TOOL_NAMES.has(call.name);
        let args = {};
        try {
          args = call.arguments ? JSON.parse(call.arguments) : {};
        } catch {
          args = { raw: call.arguments };
        }
        const replayKey = writing && call.id ? JSON.stringify([call.id, call.name, args]) : null;
        if (completed.has(replayKey)) {
          messages.push(completed.get(replayKey));
          continue;
        }
        onToolEvent?.({ id: call.id, name: call.name, arguments: args, status: "in_progress" });
        const verifiesWrite = WRITE_RECEIPT_RE.test(call.name) || call.name === 'set_constraints';
        const previousIds = beforeCreation(editor, call.name, creationTools.has(call.name));
        const beforeDoc = verifiesWrite ? documentFingerprint(editor) : null;
        const toolStartedAt = Date.now();
        try {
          if (writing) {
            guard.checkTargets(call.name, args);
            mutated = true;
          }
          const result = await abortable(() => {
            guard.assertCurrent();
            return executeTool(call.name, args, toolContext);
          }, turnSignal);
          turnSignal.throwIfAborted();
          if (writing || call.name === 'select_layers') guard.acceptSelection(call.name);
          guard.assertCurrent();
          if (result?.ok === false || result?.isError || result?.error) throw new Error(result.reason || JSON.stringify(result));
          if (verifiesWrite) verifySceneWrite(editor, call.name, args, result, previousIds);
          const afterDoc = verifiesWrite ? documentFingerprint(editor) : null;
          const outcome = classifyToolOutcome({ isWrite: verifiesWrite, before: beforeDoc, after: afterDoc, result });
          let resultChars = 0;
          try { resultChars = JSON.stringify(result ?? null)?.length ?? 0; } catch {}
          logAgentTool({ tool: call.name, outcome, durationMs: Date.now() - toolStartedAt, resultChars, changed: beforeDoc != null && afterDoc != null ? beforeDoc !== afterDoc : null });
          if (outcome === "noEffect" && editor) throw Object.assign(new Error("toolNoEffect"), { code: "toolNoEffect" });
          if (!READ_ONLY_TOOL_NAMES.has(call.name) && activeDesignSystem && editor) {
            const doc = editor.getDocument?.() ?? editor.getDoc?.();
            if (doc && !getActiveDesignSystem(doc)) setActiveDesignSystem(editor, activeDesignSystem);
          }
          if (previousIds) guard.recordCreated(result, previousIds);
          if (writing && writeErrors.size) {
            for (const key of writeKeys(call.name, args, guard)) writeErrors.delete(key);
          }
          failurePending = writeErrors.size > 0;
          if (guard.scoped && /^(mutate_|batch_mutate_layers|set_constraints)/.test(call.name)) selectionEdited = true;
          if (creationTools.has(call.name)) canvasCreated = true;
          if (call.name === "capture_canvas") writesSinceCapture = 0;
          else if (!READ_ONLY_TOOL_NAMES.has(call.name)) { writesSinceCapture += 1; }
          const { dataUrl, ...rest } = result && typeof result === "object" ? result : {};
          const hasImage = typeof dataUrl === "string" && dataUrl.startsWith("data:image");
          let lintSummary = null;
          if (call.name === "capture_canvas" && editor) {
            // Attach a deterministic layout check to every verification capture so
            // the model sees overflow/contrast/hierarchy problems, not just pixels.
            try {
              const doc = editor.getDocument?.() ?? editor.getDoc?.();
              if (doc) {
                lintReport = lintDesign(doc, astra ? { rootId: args.layerId } : undefined);
                visibleErrors = astra ? actionableLint(lintReport, doc) : null;
                const top = (visibleErrors ?? lintReport.issues ?? [])
                  .filter((issue) => issue.severity === "error")
                  .concat((lintReport.issues ?? []).filter((issue) => issue.severity !== "error"))
                  .slice(0, 6)
                  .map((issue) => ({ rule: issue.rule, severity: issue.severity, message: issue.message, fix: issue.fix }));
                lintSummary = { ...(astra ? {} : { score: lintReport.score }), nodeCount: lintReport.metrics?.nodeCount ?? 0, issues: top };
              }
            } catch {
              lintReport = null;
            }
          }
          const rawContent = JSON.stringify(hasImage
            ? { ...rest, imageAttached: true, ...(lintSummary ? { lint: lintSummary } : {}) }
            : (lintSummary ? { ...(result ?? {}), lint: lintSummary } : result));
          const content = isLocalModel
            ? compactToolResultForLocalContext(call.name, rawContent, 9000)
            : rawContent;
          const receipt = { role: "tool", tool_call_id: call.id, content };
          messages.push(receipt);
          if (replayKey) completed.set(replayKey, receipt);
          if (hasImage) {
            followUp.push(modelSupportsVision ? {
              role: "user",
              content: [
                { type: "text", text: `PNG capture returned by ${call.name}; review it visually.` },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            } : { role: "user", content: "Canvas captured. Review the lint summary above." });
          }
          onToolEvent?.({ id: call.id, name: call.name, arguments: args, status: "completed", result });
        } catch (error) {
          if (turnSignal.aborted || error?.name === 'AbortError') {
            onToolEvent?.({ id: call.id, name: call.name, arguments: args, status: "cancelled" });
            throw error;
          }
          failurePending = true;
          const code = error?.code ?? error?.message ?? "toolFailed";
          if (writing && !call.name.startsWith('mcp__') && Array.isArray(initialDoc?.nodes)) {
            for (const key of writeKeys(call.name, args, guard, code)) writeErrors.set(key, error);
          }
          const detail = code === 'toolNoEffect' ? error.message : undefined;
          messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: code, detail }) });
          onToolEvent?.({ id: call.id, name: call.name, arguments: args, status: "failed", error: code });
        }
      }
      for (const msg of followUp) messages.push(msg);
    }
    throw Object.assign(new Error(AGENT_ERROR.STEP_LIMIT), { code: AGENT_ERROR.STEP_LIMIT });
  };

  let endBatch = null;
  let restoreCommits = null;
  let result;
  let error = null;
  let wasCancelled = false;
  try {
    if (editor && typeof editor.beginBatch === "function" && typeof editor.endBatch === "function") {
      editor.beginBatch();
      endBatch = () => editor.endBatch();
      result = await runSteps();
    } else if (editor && typeof editor.mute === "function") {
      // Older engines only expose mute; the history implementation keeps it
      // active across the awaited tool calls. Silence explicit commits too for
      // hosts whose mute only covers document writes.
      restoreCommits = suppressPerCallCommits(editor);
      result = await editor.mute(runSteps);
    } else {
      restoreCommits = suppressPerCallCommits(editor);
      result = await runSteps();
    }
  } catch (e) {
    error = e;
    wasCancelled = e instanceof DOMException && e.name === "AbortError" || (turnSignal?.aborted === true);
    throw e;
  } finally {
    if (mutated && editor && guard.sameCanvas()) {
      try {
        normalizeAgentFrameNesting(editor, guard.protectedIds());
      } catch {
        // never fail cleanup
      }
    }
    // A step limit happens outside the transport; release a native CLI still
    // parked awaiting the final tool receipt. Cleanup must preserve the cause.
    try { await closeCodexSession(turnSignal); } catch (cleanupError) { console.warn("[agent] Session cleanup failed", cleanupError); }
    restoreCommits?.();
    endBatch?.();
    const after = documentFingerprint(editor);
    const changed = before !== null && after !== null && before !== after;
    if (editor && guard.sameCanvas() && typeof editor.commit === "function" && (mutated || changed)) {
      let message = "AI: Agent turn";
      if (wasCancelled) message = "AI: Agent turn (cancelled)";
      else if (error) message = "AI: Agent turn (failed)";
      editor.commit(message);
    }
    if (error) throw error;
  }
  return result;
}
