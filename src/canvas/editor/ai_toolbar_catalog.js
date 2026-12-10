/**
 * Selection-to-AI mapping for the bottom contextual toolbar.
 *
 * The toolbar used to derive its AI menu from one coarse `type` string. That
 * made an empty selection look like a shape, folded paths into shapes, and had
 * no way to describe mask/clipping work. This module is the single source of
 * truth for which AI actions belong to which selection, so the toolbar, its
 * tests, and the mapping table in the docs cannot drift apart.
 *
 * Mask/clipping is a modifier, not a replacement: a masked text layer keeps
 * its text actions and gains the pixel/mask actions. That keeps every existing
 * action reachable while still giving mask work its own group.
 */

import { isSectionNode } from "./frame-selection-unit.js";
import { NODE_KIND } from "./scene_doc_factory.js";

/** The mutually exclusive base context of a selection. */
export const AI_CONTEXT = Object.freeze({
  NONE: "none",
  PIXEL: "pixel",
  SHAPE: "shape",
  PATH: "path",
  TEXT: "text",
  IMAGE: "image",
  GROUP: "group",
  MULTI: "multi",
  MIXED: "mixed",
  MASK: "mask",
  INSTANCE: "instance",
  ADJUSTMENT: "adjustment",
  FRAME: "frame",
  SECTION: "section",
  VIDEO: "video",
  MODEL3D: "model3d",
});

/** Every AI action id the contextual toolbar can render. */
export const AI_ACTION = Object.freeze({
  REDESIGN: "ai-redesign",
  WEB_DESIGN: "ai-web-design",
  LAYOUT: "ai-layout",
  RESTYLE: "ai-restyle",
  EDIT_SHAPE: "ai-edit-shape",
  RENDER_SHAPE: "ai-render-shape",
  REWRITE: "ai-rewrite",
  POLISH: "ai-polish",
  TRANSLATE: "ai-translate",
  REMOVE_BG: "ai-remove-bg",
  REPAINT: "ai-repaint-btn",
  OUTPAINT: "ai-outpaint",
  UPSCALE: "ai-upscale",
  ENHANCE: "ai-enhance",
  VECTORIZE: "ai-vectorize",
  IMAGE_TO_3D: "ai-image-to-3d",
  IMAGE_TO_VIDEO: "image-to-video",
  GEN_IMAGE: "ai-gen-image",
  GEN_VIDEO: "ai-gen-video",
  GEN_HTML: "ai-gen-html",
  GEN_3D: "ai-gen-3d",
  VIDEO_TO_VIDEO: "video-to-video",
  EDIT_3D: "ai-edit-3d",
  PIXEL_REPAINT: "ai-sparkle",
});

/** i18n keys for the group heading of each context. */
export const AI_CONTEXT_LABEL_KEYS = Object.freeze({
  [AI_CONTEXT.NONE]: "editor.taskbar.aiContext.none",
  [AI_CONTEXT.PIXEL]: "editor.taskbar.aiContext.pixel",
  [AI_CONTEXT.SHAPE]: "editor.taskbar.aiContext.shape",
  [AI_CONTEXT.PATH]: "editor.taskbar.aiContext.path",
  [AI_CONTEXT.TEXT]: "editor.taskbar.aiContext.text",
  [AI_CONTEXT.IMAGE]: "editor.taskbar.aiContext.image",
  [AI_CONTEXT.GROUP]: "editor.taskbar.aiContext.group",
  [AI_CONTEXT.MULTI]: "editor.taskbar.aiContext.multi",
  [AI_CONTEXT.MIXED]: "editor.taskbar.aiContext.mixed",
  [AI_CONTEXT.MASK]: "editor.taskbar.aiContext.mask",
  [AI_CONTEXT.INSTANCE]: "editor.taskbar.aiContext.instance",
  [AI_CONTEXT.ADJUSTMENT]: "editor.taskbar.aiContext.adjustment",
  [AI_CONTEXT.FRAME]: "editor.taskbar.aiContext.frame",
  [AI_CONTEXT.SECTION]: "editor.taskbar.aiContext.section",
  [AI_CONTEXT.VIDEO]: "editor.taskbar.aiContext.video",
  [AI_CONTEXT.MODEL3D]: "editor.taskbar.aiContext.model3d",
});

const ids = (...entries) => Object.freeze(entries);

/**
 * Ordered AI actions per context. Order is the display order in the menu; the
 * image list is also filtered by the toolbar into "on the face" and "in More".
 */
export const AI_ACTION_IDS_BY_CONTEXT = Object.freeze({
  [AI_CONTEXT.NONE]: ids(
    AI_ACTION.WEB_DESIGN,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ),
  [AI_CONTEXT.PIXEL]: ids(AI_ACTION.PIXEL_REPAINT),
  [AI_CONTEXT.SHAPE]: ids(
    AI_ACTION.EDIT_SHAPE,
    AI_ACTION.RESTYLE,
    AI_ACTION.RENDER_SHAPE,
  ),
  [AI_CONTEXT.PATH]: ids(
    AI_ACTION.EDIT_SHAPE,
    AI_ACTION.RESTYLE,
    AI_ACTION.RENDER_SHAPE,
  ),
  [AI_CONTEXT.TEXT]: ids(
    AI_ACTION.REWRITE,
    AI_ACTION.POLISH,
    AI_ACTION.TRANSLATE,
  ),
  [AI_CONTEXT.IMAGE]: ids(
    AI_ACTION.REDESIGN,
    AI_ACTION.WEB_DESIGN,
    AI_ACTION.REMOVE_BG,
    AI_ACTION.REPAINT,
    AI_ACTION.OUTPAINT,
    AI_ACTION.UPSCALE,
    AI_ACTION.ENHANCE,
    AI_ACTION.VECTORIZE,
    AI_ACTION.IMAGE_TO_3D,
    AI_ACTION.IMAGE_TO_VIDEO,
  ),
  [AI_CONTEXT.GROUP]: ids(
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ),
  [AI_CONTEXT.MULTI]: ids(
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ),
  [AI_CONTEXT.MIXED]: ids(
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ),
  [AI_CONTEXT.INSTANCE]: ids(AI_ACTION.RESTYLE),
  [AI_CONTEXT.ADJUSTMENT]: ids(AI_ACTION.RESTYLE),
  [AI_CONTEXT.MASK]: ids(
    AI_ACTION.REMOVE_BG,
    AI_ACTION.REPAINT,
    AI_ACTION.OUTPAINT,
    AI_ACTION.UPSCALE,
    AI_ACTION.ENHANCE,
    AI_ACTION.VECTORIZE,
  ),
  [AI_CONTEXT.FRAME]: ids(
    AI_ACTION.REDESIGN,
    AI_ACTION.WEB_DESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
  ),
  [AI_CONTEXT.SECTION]: ids(
    AI_ACTION.REDESIGN,
    AI_ACTION.LAYOUT,
    AI_ACTION.RESTYLE,
    AI_ACTION.GEN_IMAGE,
    AI_ACTION.GEN_VIDEO,
    AI_ACTION.GEN_HTML,
    AI_ACTION.GEN_3D,
  ),
  [AI_CONTEXT.VIDEO]: ids(AI_ACTION.VIDEO_TO_VIDEO),
  [AI_CONTEXT.MODEL3D]: ids(AI_ACTION.EDIT_3D),
});

/** A layer carrying a mask, a clipping parent, or an active mask edit session. */
export function isMaskOrClipSelection(node, { maskEditing = false } = {}) {
  return Boolean(
    maskEditing ||
      node?.maskId ||
      node?.maskBase ||
      node?.maskSrc ||
      node?.clipTo,
  );
}

/**
 * Resolve the one base context for a selection.
 *
 * `pixelSelection` is true only when a pixel selection exists and a repaint
 * handler is available; that mirrors the toolbar's old first branch, where a
 * pixel selection replaced the node-specific tools with Generative Fill.
 */
export function resolveAiContext({
  node = null,
  count = 0,
  pixelSelection = false,
  mixed = false,
} = {}) {
  if (pixelSelection) return AI_CONTEXT.PIXEL;
  if (count > 1) return mixed ? AI_CONTEXT.MIXED : AI_CONTEXT.MULTI;
  if (!node) return AI_CONTEXT.NONE;
  if (isSectionNode(node)) return AI_CONTEXT.SECTION;
  if (
    node.isFrame ||
    node.kind === "frame" ||
    node.kind === "artboard" ||
    node.type === "imageEditor"
  ) {
    return AI_CONTEXT.FRAME;
  }
  if (node.kind === NODE_KIND.GROUP) return AI_CONTEXT.GROUP;
  if (node.kind === NODE_KIND.CANVAS_INSTANCE || node.kind === "instance") {
    return AI_CONTEXT.INSTANCE;
  }
  if (node.kind === NODE_KIND.ADJUSTMENT) return AI_CONTEXT.ADJUSTMENT;
  if (node.kind === NODE_KIND.IMAGE) return AI_CONTEXT.IMAGE;
  if (node.kind === NODE_KIND.VIDEO) return AI_CONTEXT.VIDEO;
  if (node.kind === NODE_KIND.MODEL_3D) return AI_CONTEXT.MODEL3D;
  if (node.kind === NODE_KIND.TEXT) return AI_CONTEXT.TEXT;
  if (node.kind === NODE_KIND.PATH || node.kind === "pen" || node.pen) {
    return AI_CONTEXT.PATH;
  }
  return AI_CONTEXT.SHAPE;
}

/** A multi-selection is mixed when its members normalise to different kinds. */
export function isMixedSelection(nodes = []) {
  if (!Array.isArray(nodes) || nodes.length < 2) return false;
  return (
    new Set(nodes.filter(Boolean).map((node) => resolveAiContext({ node })))
      .size > 1
  );
}

/**
 * All groups for a selection: the base context, plus the mask group when the
 * layer is masked/clipped or a mask edit is active. Pixel selections already
 * mean "paint inside the selection", so they do not gain a second mask group.
 */
export function resolveAiContexts(options = {}) {
  const base = resolveAiContext(options);
  const contexts = [base];
  if (
    base !== AI_CONTEXT.PIXEL &&
    base !== AI_CONTEXT.NONE &&
    isMaskOrClipSelection(options.node, options)
  ) {
    contexts.push(AI_CONTEXT.MASK);
  }
  return contexts;
}

/** Grouped, de-duplicated action ids for one or more contexts. */
export function aiActionGroupsForContexts(contexts = []) {
  const seen = new Set();
  return contexts
    .map((context) => ({
      context,
      actionIds: (AI_ACTION_IDS_BY_CONTEXT[context] ?? []).filter((id) => {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    }))
    .filter((group) => group.actionIds.length > 0);
}

/** Ordered, de-duplicated action ids for one or more contexts. */
export function aiActionIdsForContexts(contexts = []) {
  const seen = new Set();
  const result = [];
  for (const context of contexts) {
    for (const id of AI_ACTION_IDS_BY_CONTEXT[context] ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/** Convenience wrapper: contexts for a selection, then their action ids. */
export function aiActionIdsForSelection(options = {}) {
  return aiActionIdsForContexts(resolveAiContexts(options));
}

/** Every action id that appears in the mapping, for coverage tests. */
export function allMappedAiActionIds() {
  return aiActionIdsForContexts(Object.values(AI_CONTEXT));
}
