import { createGroupNode, NODE_KIND } from "../editor/scene_model.js";
import { combinedBounds, nodeAABB, rectsIntersect } from "../editor/scene_geometry_bounds.js";
import { parseSvgWithUiLanguage } from "../editor/editor_svg_import.js";
import {
  clearAgentCursor,
  clearAgentFocusNode,
  setAgentCursor,
  setAgentFocusNode,
} from "../editor/chrome-agent-feedback.js";
import { finiteOrNull } from "./canvas-asset-shared.js";
import { requestUnlimitedSvg } from "./unlimited-svg-client.js";
import { invalidModelSvg, validateModelSvgTree } from "./unlimited-svg-validate.js";

function sourceViewport(view, box, aspect) {
  if (!view || !box || ![view.x, view.y, view.width, view.height, box.x, box.y, box.width, box.height].every(Number.isFinite)
      || view.width <= 0 || view.height <= 0 || box.width <= 0 || box.height <= 0
      || box.x < 0 || box.y < 0 || box.x + box.width > 1 || box.y + box.height > 1) {
    invalidModelSvg("Invalid model SVG viewport or padding.");
  }
  // Gallery/export wrappers may already have cropped the model square. Their
  // integer viewport can differ from the source aspect by a rounded pixel.
  if (Math.abs(view.width - view.height) > 1 && Math.abs(view.width - view.height * aspect) <= Math.max(1, aspect)) return view;
  return { x: view.x + box.x * view.width, y: view.y + box.y * view.height,
    width: box.width * view.width, height: box.height * view.height };
}

function scaledOperands(sources, scaleX, scaleY) {
  return sources.map(source => ({
    ...source, x: source.x * scaleX, y: source.y * scaleY, w: source.w * scaleX, h: source.h * scaleY,
    ...(source.cornerRadius ? { cornerRadius: source.cornerRadius * Math.min(scaleX, scaleY) } : {}),
    ...(source.booleanSources ? { booleanSources: scaledOperands(source.booleanSources, scaleX, scaleY) } : {}),
  }));
}

function placeNode(node, viewport, frame) {
  const sx = frame.width / viewport.width, sy = frame.height / viewport.height;
  // Path controls stay in their native baseWidth/baseHeight coordinate system.
  return { ...node, parentId: node.parentId ?? frame.id,
    x: frame.x + (node.x - viewport.x) * sx, y: frame.y + (node.y - viewport.y) * sy,
    width: node.width * sx, height: node.height * sy,
    ...(node.strokeWidth ? { strokeWidth: node.strokeWidth * Math.sqrt(sx * sy) } : {}),
    ...(node.cornerRadius ? { cornerRadius: node.cornerRadius * Math.min(sx, sy) } : {}),
    ...(node.layerBlur ? { layerBlur: node.layerBlur * Math.sqrt(sx * sy) } : {}),
    ...(node.fontSize ? { fontSize: node.fontSize * sy } : {}),
    ...(node.letterSpacing ? { letterSpacing: node.letterSpacing * sx } : {}),
    ...(node.sources ? { sources: scaledOperands(node.sources, sx, sy) } : {}),
  };
}

export function placeVectorizedNodes(nodes, viewport, bounds, name) {
  const frame = { ...createGroupNode({ ...bounds, name }), isFrame: true, clipContent: true,
    fill: "transparent", strokeHidden: true, strokeWidth: 0 };
  const placed = nodes.map(node => placeNode(node, viewport, frame));
  const childBounds = new Map();
  for (const node of [...placed].reverse()) {
    if (node.kind === NODE_KIND.GROUP) Object.assign(node, combinedBounds(childBounds.get(node.id) ?? []));
    if (!childBounds.has(node.parentId)) childBounds.set(node.parentId, []);
    childBounds.get(node.parentId).push(nodeAABB(node));
  }
  return { nodes: [frame, ...placed], bounds, frame };
}

function hasVisibleInk(node, viewport, byId) {
  if (node.kind === NODE_KIND.GROUP || node.maskBase || node.opacity === 0) return false;
  const hasPaint = value => value && value !== "transparent" && value !== "none";
  const stroke = hasPaint(node.stroke) ? (node.strokeWidth ?? 0) / 2 : 0;
  if (!stroke && !hasPaint(node.fill)) return false;
  const b = nodeAABB(node);
  let bounds = { x: b.x - stroke, y: b.y - stroke, width: b.width + 2 * stroke, height: b.height + 2 * stroke };
  for (let clip = byId.get(node.clipTo); clip; clip = byId.get(clip.clipTo)) {
    const mask = nodeAABB(clip);
    if (!rectsIntersect(bounds, mask)) return false;
    const x = Math.max(bounds.x, mask.x), y = Math.max(bounds.y, mask.y);
    bounds = { x, y, width: Math.min(bounds.x + bounds.width, mask.x + mask.width) - x,
      height: Math.min(bounds.y + bounds.height, mask.y + mask.height) - y };
  }
  return rectsIntersect(bounds, viewport);
}

function prepareModelArtwork({ svg, contentBox }, bounds, name) {
  if (typeof svg !== "string" || !svg.length || svg.length > 2 * 1024 * 1024) invalidModelSvg("Empty or oversized model SVG.");
  const warnings = new Set();
  const { nodes, viewBox } = parseSvgWithUiLanguage(svg, {
    validateTree: tree => validateModelSvgTree(tree, warnings), preserveNamedGroups: true,
  });
  const viewport = sourceViewport(viewBox, contentBox, bounds.width / bounds.height);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const retained = new Set();
  function retain(node) {
    if (!node || retained.has(node.id)) return;
    retained.add(node.id);
    retain(byId.get(node.parentId));
    retain(byId.get(node.clipTo));
  }
  const drawings = nodes.filter(node => hasVisibleInk(node, viewport, byId));
  if (!drawings.length) invalidModelSvg("No editable artwork in the source image area.");
  drawings.forEach(retain);
  return { ...placeVectorizedNodes(nodes.filter(node => retained.has(node.id)), viewport, bounds, name),
    drawings, warnings: [...warnings] };
}

export async function vectorizeWithUnlimitedSvg(editor, bitmap, args, assertSource, signal, renderedBounds) {
  const initialSource = assertSource();
  const initialPlacement = renderedBounds ?? initialSource;
  const ratio = bitmap.width / bitmap.height;
  const requestedWidth = finiteOrNull(args.width), requestedHeight = finiteOrNull(args.height);
  const previewWidth = Math.max(1, requestedHeight == null ? requestedWidth ?? (initialPlacement.width || bitmap.width)
    : Math.min(requestedWidth ?? Infinity, requestedHeight * ratio));
  const previewBounds = {
    x: finiteOrNull(args.x) ?? Math.round((initialPlacement.x ?? 0) + (initialPlacement.width ?? bitmap.width) + 40),
    y: finiteOrNull(args.y) ?? initialPlacement.y ?? 0,
    width: previewWidth,
    height: previewWidth / ratio,
  };

  // Stream progressive SVG layers on the right of the reference image with live Agent cursor (without polluting undo history).
  let previewNodeIds = new Set();
  const cursorOwner = Symbol("unlimited-svg-cursor");
  const canStreamPreview =
    typeof editor?.getDocument === "function" &&
    typeof editor?.setDoc === "function";

  if (canStreamPreview) {
    // Center both the left reference image and right streaming vector box in the viewport.
    editor.zoomToSelection?.([
      {
        x: initialPlacement.x ?? 0,
        y: initialPlacement.y ?? 0,
        width: initialPlacement.width ?? bitmap.width,
        height: initialPlacement.height ?? bitmap.height,
      },
      previewBounds,
    ]);
    setAgentCursor({
      x: previewBounds.x + Math.min(48, previewBounds.width * 0.2),
      y: previewBounds.y + Math.min(48, previewBounds.height * 0.2),
      status: "Unlimited-SVG",
      mood: "working",
      durationMs: 30000,
      owner: cursorOwner,
      editor,
    });
  }

  const clearPreview = () => {
    clearAgentCursor(cursorOwner);
    clearAgentFocusNode(cursorOwner);
    if (!canStreamPreview || previewNodeIds.size === 0) return;
    const doc = editor.getDocument();
    if (!doc || !Array.isArray(doc.nodes)) return;
    const cleaned = doc.nodes.filter((n) => !previewNodeIds.has(n.id));
    previewNodeIds = new Set();
    editor.setDoc({ ...doc, nodes: cleaned }, { commit: false });
    editor.requestRender?.();
  };

  const renderPartialPreview = (partial) => {
    if (!canStreamPreview || signal?.aborted) return;
    try {
      const art = prepareModelArtwork(partial, previewBounds, args.name ?? "Vectorized image");
      const doc = editor.getDocument();
      if (!doc || !Array.isArray(doc.nodes)) return;
      const baseNodes = doc.nodes.filter((n) => !previewNodeIds.has(n.id));
      const nextNodes = [...baseNodes, ...art.nodes];
      previewNodeIds = new Set(art.nodes.map((n) => n.id));
      editor.setDoc({ ...doc, nodes: nextNodes }, { commit: false });
      const placedDrawings = art.nodes.filter((n) => n.id !== art.frame.id && n.kind !== NODE_KIND.GROUP);
      const latest = placedDrawings[placedDrawings.length - 1];
      if (latest && Number.isFinite(latest.x) && Number.isFinite(latest.y)) {
        setAgentCursor({
          x: latest.x + (latest.width || 0) / 2,
          y: latest.y + (latest.height || 0) / 2,
          status: "Unlimited-SVG",
          mood: "working",
          durationMs: 15000,
          owner: cursorOwner,
          editor,
        });
        setAgentFocusNode(latest, "Unlimited-SVG", { owner: cursorOwner, editor });
      }
      editor.requestRender?.();
    } catch {
      // Ignore transient partial XML/viewport states while tokens are still streaming.
    }
  };

  let response;
  try {
    response = await requestUnlimitedSvg(bitmap, { signal, onPartialSvg: canStreamPreview ? renderPartialPreview : undefined });
  } finally {
    clearPreview();
  }
  signal.throwIfAborted();
  const source = assertSource();
  const placement = renderedBounds ?? source;
  const width = Math.max(1, requestedHeight == null ? requestedWidth ?? (placement.width || bitmap.width)
    : Math.min(requestedWidth ?? Infinity, requestedHeight * ratio));
  const bounds = { x: finiteOrNull(args.x) ?? Math.round((placement.x ?? 0) + (placement.width ?? bitmap.width) + 40), y: finiteOrNull(args.y) ?? placement.y ?? 0,
    width, height: width / ratio };
  const art = prepareModelArtwork(response, bounds, args.name ?? "Vectorized image");
  assertSource();
  // The normal SVG insertion action owns the single undo entry.
  editor.insertPreparedSvg(art, { x: bounds.x + width / 2, y: bounds.y + bounds.height / 2 });
  editor.selectExactly?.([art.frame.id]);
  return { ok: true, method: "unlimited-svg", groupId: art.frame.id, layerIds: art.drawings.map(node => node.id),
    ...bounds, colors: [...new Set(art.drawings.map(node => node.fill).filter(fill => typeof fill === "string" && fill !== "transparent"))],
    paths: art.drawings.filter(node => node.kind === NODE_KIND.PATH).length, warnings: art.warnings };
}
