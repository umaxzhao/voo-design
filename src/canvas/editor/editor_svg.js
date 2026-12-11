/**
 * Vector export of an editor document as SVG.
 *
 * Rects, ellipses, paths, text and boolean nodes map onto native SVG shapes;
 * gradients become <linearGradient> defs; rotation is applied as a transform
 * on a <g> wrapper. Image nodes embed their bitmap when a `bitmapOf` callback
 * is provided (data URL), otherwise they are skipped. Pure, so tests can
 * drive it without a DOM.
 */

import { containerOpacity, createContainerOpacityPlan, containerPaintNode } from "./container-opacity.js";
import { svgContainerBlend } from "./svg-container-opacity.js";
import { requiresSvgSceneRaster } from "./svg-raster-support.js";
import { booleanNodeMarkup } from "./svg-boolean.js";
import { createSvgFrameClips } from "./svg-frame-clips.js";
import { createSvgMaskReferences } from "./svg-mask-references.js";
import { selectionBounds } from "./editor_export_bounds.js";
import { resolveCornerRadii } from "./scene_model_core.js";
import { NODE_KIND, effectivePage, isHiddenByGroup, isInsideBooleanGroup } from "./scene_model.js";
import { escapeXml, number, svgNodeTransform } from "./editor_svg_xml.js";
import { textElement } from "./editor_svg_text.js";
import { imageElement, roundedRectPathData } from "./editor_svg_image.js";
import {
  arrowheadSvgElements,
  gradientDefs,
  pathData,
  polyPathData,
  ribbonAttributes,
  ribbonPathData,
  shapeAttributes,
} from "./editor_svg_shapes.js";
import { buildStrokeRibbon, normalizeStrokeProps } from "./stroke_style.js";
import { detachInstance } from "./component_extract.js";
import { svgStrokeDefinitionNodes, svgStrokeMarkup } from "./svg-stroke-paints.js";

function expandInstances(doc, resolveCanvas, sourcePath = new Set()) {
  if (typeof resolveCanvas !== "function") return doc;
  const nodes = (doc.nodes ?? []).flatMap((node) => {
    if (node.kind !== NODE_KIND.CANVAS_INSTANCE || node.visible === false) {
      return [node];
    }
    const sourceId = node.sourceCanvasId;
    if (sourcePath.has(sourceId)) return [node];
    const source = resolveCanvas(sourceId);
    if (!source) return [node];
    const detached = detachInstance(
      { ...doc, nodes: [node] },
      node.id,
      source,
    ).doc;
    return expandInstances(
      detached,
      resolveCanvas,
      new Set([...sourcePath, sourceId]),
    ).nodes;
  });
  return { ...doc, nodes };
}

/**
 * Renders a document as an SVG string. Image nodes embed `bitmapOf(id)` when
 * provided (a data URL) and are skipped otherwise. `measureCtx` — a 2D
 * canvas context like the one the editor draws with — upgrades text nodes
 * to the same wrapped lines the main render paints.
 */
export function documentToSvg(
  doc,
  {
    bitmapOf = null,
    bitmapSizeOf = null,
    maskOf = null,
    rasterOf = null,
    rasterSceneOf = null,
    measureCtx = null,
    transparent = false,
    resolveCanvas = null,
  } = {},
) {
  if (!doc) return "";
  doc = expandInstances(doc, resolveCanvas);
  const page = effectivePage(doc);
  if (requiresSvgSceneRaster(doc)) {
    if (!rasterSceneOf) throw new Error("SVG_SCENE_RENDERER_REQUIRED");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${number(page.width)}" height="${number(page.height)}" viewBox="${number(page.x)} ${number(page.y)} ${number(page.width)} ${number(page.height)}">${rasterSceneOf(doc, { transparent })}</svg>`;
  }
  // Promote an image paint to the node's fill key before any downstream
  // cloning, so the pattern reference survives even when fills is stripped.
  const svgNodes = (doc.nodes ?? []).map((node) => {
    const imagePaint = (node.fills ?? []).find((paint) => paint?.visible !== false && paint?.imageId);
    return imagePaint ? { ...node, fill: `image:${imagePaint.imageId}` } : node;
  });
  const { defs, idOf } = gradientDefs([...svgNodes, ...svgStrokeDefinitionNodes(svgNodes)], { bitmapOf, bitmapSizeOf });
  const body = [];
  const frameClips = createSvgFrameClips(svgNodes, defs, page);

  if (!doc.isCanvasRoot && !transparent && doc.backgroundColor && doc.backgroundColor !== "transparent") {
    body.push(
      `<rect x="${number(page.x)}" y="${number(page.y)}" width="${number(page.width)}" height="${number(page.height)}" fill="${escapeXml(
        doc.backgroundColor,
      )}"/>`,
    );
  }

  const singleNodeMarkup = (node) => {
    const out = [];
    // Locking prevents edits; visible locked artwork still belongs in exports.
    if (node.visible === false) return out;
    switch (node.kind) {
      case NODE_KIND.RECT: {
        const imagePaint = (node.fills ?? []).find(
          (paint) => paint?.visible !== false && paint?.imageId,
        );
        const painted = imagePaint ? { ...node, fill: `image:${imagePaint.imageId}` } : node;
        const radii = resolveCornerRadii(
          node.cornerRadius,
          node.width,
          node.height,
        );
        if (radii.isUniform) {
          const radius =
            radii.uniformRadius > 0
              ? ` rx="${number(radii.uniformRadius)}"`
              : "";
          out.push(
            `<rect x="${number(node.x)}" y="${number(node.y)}" width="${number(node.width)}" height="${number(
              node.height,
            )}"${radius} ${shapeAttributes(painted, idOf)}/>`,
          );
        } else {
          out.push(
            `<path d="${roundedRectPathData(node.x, node.y, node.width, node.height, radii)}" ${shapeAttributes(painted, idOf)}/>`,
          );
        }
        break;
      }
      case NODE_KIND.ELLIPSE:
        out.push(
          `<ellipse cx="${number(node.x + node.width / 2)}" cy="${number(node.y + node.height / 2)}" rx="${number(
            node.width / 2,
          )}" ry="${number(node.height / 2)}" ${shapeAttributes(node, idOf)}/>`,
        );
        break;
      case NODE_KIND.PATH: {
        // A polygon/star exports as its true closed outline with its fill —
        // shapeAttributes emits the fill and (only when stroked) the stroke.
        if (node.poly === true || node.polygon === true || node.star === true) {
          out.push(
            `<path d="${polyPathData(node)}" ${shapeAttributes(node, idOf)}/>`,
          );
          break;
        }
        // A non-uniform stroke-width profile has no SVG stroke equivalent, so
        // it exports as a filled ribbon polygon (buildStrokeRibbon returns
        // world coords, emitted as-is). Uniform profile and <2 anchors fall
        // back to the existing stroked-path branch.
        const hasStroke =
          node.strokeWidth > 0 && node.stroke && node.stroke !== "transparent";
        const ribbon = hasStroke
          ? buildStrokeRibbon(node, normalizeStrokeProps(node).profile)
          : null;
        const arrowHeads = arrowheadSvgElements(node, idOf);
        if (arrowHeads.length > 0) {
          const transformAttr = svgNodeTransform(node);
          const shaft = ribbon
            ? `<path d="${ribbonPathData(ribbon)}" ${ribbonAttributes(node, idOf)}/>`
            : `<path d="${pathData(node)}" ${shapeAttributes({ ...node, rotation: 0, flipH: false, flipV: false }, idOf)}/>`;
          if (transformAttr) {
            out.push(`<g ${transformAttr}>${shaft}${arrowHeads.join("")}</g>`);
          } else {
            out.push(shaft, ...arrowHeads);
          }
          break;
        }
        if (ribbon) {
          out.push(
            `<path d="${ribbonPathData(ribbon)}" ${ribbonAttributes(node, idOf)}/>`,
          );
        } else {
          out.push(
            `<path d="${pathData(node)}" ${shapeAttributes(node, idOf)}/>`,
          );
        }
        break;
      }
      case NODE_KIND.BOOLEAN: {
        out.push(...booleanNodeMarkup(node, idOf));
        break;
      }
      case NODE_KIND.TEXT: {
        out.push(textElement(node, measureCtx, idOf));
        break;
      }
      case NODE_KIND.IMAGE: {
        const imageSvg = imageElement(node, {
          bitmapOf,
          bitmapSizeOf,
          maskOf,
          defs,
        });
        if (imageSvg) {
          out.push(imageSvg);
        }
        break;
      }

      default:
        break;
    }
    // SVG can carry a leaf's blend mode directly; without this the mode was
    // silently dropped for vector layers (only containers and rasters kept it).
    if (node.blendMode && node.blendMode !== "source-over" && out.length) {
      return [
        `<g style="mix-blend-mode:${escapeXml(node.blendMode)};isolation:isolate">${out.join("")}</g>`,
      ];
    }
    return out;
  };
  const nodeMarkup = (node, isolated, ignoredFrames) => {
    node = containerPaintNode(node, isolated);
    if (isHiddenByGroup(doc, node) || isInsideBooleanGroup(doc, node)) return [];
    const raster = rasterOf?.(node.isFrame ? { ...node, kind: NODE_KIND.RECT } : node);
    let content = raster ? [raster] : svgStrokeMarkup(node, singleNodeMarkup, defs);
    // Outer glow is exact enough to express as a blurred silhouette merged
    // behind the source graphic.
    const glow = node.effects?.glow;
    if (!raster && glow?.enabled) {
      const id = `glow-${escapeXml(node.id ?? "node")}`;
      defs.push(
        `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%">` +
        `<feGaussianBlur in="SourceAlpha" stdDeviation="${number(Math.max(0, (glow.blur ?? 8) * 0.6))}" result="blur"/>` +
        `<feFlood flood-color="${escapeXml(glow.color ?? "#000000")}" flood-opacity="${number(Math.max(0, Math.min(1, (glow.opacity ?? 100) / 100)))}" result="colour"/>` +
        `<feComposite in="colour" in2="blur" operator="in" result="glow"/>` +
        `<feMerge><feMergeNode in="glow"/><feMergeNode in="SourceGraphic"/></feMerge>` +
        `</filter>`,
      );
      content = [`<g filter="url(#${id})">${content.join("")}</g>`];
    }
    // Image nodes carry their mask in imageElement; vector fills need the mask
    // painted alongside the pattern.
    if (!raster && node.maskId && node.kind !== NODE_KIND.IMAGE && maskOf) {
      const href = maskOf(node.maskId);
      if (href) {
        const id = `mask-${escapeXml(node.id ?? "node")}`;
        defs.push(
          `<mask id="${id}" maskUnits="userSpaceOnUse" mask-type="alpha" style="mask-type:alpha" x="${number(node.x)}" y="${number(node.y)}" width="${number(node.width)}" height="${number(node.height)}">` +
          `<image href="${escapeXml(href)}" x="${number(node.x)}" y="${number(node.y)}" width="${number(node.width)}" height="${number(node.height)}" preserveAspectRatio="none"/></mask>`,
        );
        content = [`<g mask="url(#${id})">${content.join("")}</g>`];
      }
    }
    return frameClips.wrap(node, content, ignoredFrames);
  };

  const nodes = doc.nodes ?? [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const opacityPlan = createContainerOpacityPlan(nodes);
  // A mask-only container can still influence an external chain. Validate its
  // blend semantics even when its own isolated paint unit would be empty.
  for (const node of nodes) {
    const opacity = containerOpacity(node);
    if (opacity !== 1 && opacity !== 0 && node.visible !== false && !isHiddenByGroup(doc, node)) svgContainerBlend(node);
  }
  const clipRefOf = createSvgMaskReferences({ doc, byId, defs, nodeMarkup, opacityPlan });
  // A mask base that is itself clipped can share the outer clip group instead
  // of repeating the same clipPath inside the mask (which reimports as a
  // duplicate layer and drops the boolean's clipTo).
  const maskOverrideOf = new Map();
  for (const node of nodes) {
    const base = node.clipTo ? byId.get(node.clipTo) : null;
    if (base?.maskBase && base.clipTo) {
      maskOverrideOf.set(node.id, { maskBase: base, outerClipId: base.clipTo });
    }
  }
  const outerClipIdOf = (node) =>
    maskOverrideOf.get(node?.id)?.outerClipId ?? node?.clipTo;

  const renderNodes = (paintNodes, isolated = new Set(), ignoredFrames = []) => {
    const out = [], entries = opacityPlan.entries(paintNodes, isolated);
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (entry.container) {
        const opacity = containerOpacity(entry.container);
        if (opacity === 0) continue;
        const blur = entry.container.layerBlur;
        const innerFrames = blur > 0 ? frameClips.framesOf(entry.container) : ignoredFrames;
        const inner = renderNodes(entry.nodes, new Set([...isolated, entry.container.id]), innerFrames);
        if (inner.length) {
          let filter = "";
          if (blur > 0) {
            const id = `group-blur-${defs.length}`, pad = 3 * blur;
            defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" x="${number(page.x - pad)}" y="${number(page.y - pad)}" width="${number(page.width + 2 * pad)}" height="${number(page.height + 2 * pad)}"><feGaussianBlur stdDeviation="${number(blur)}"/></filter>`);
            filter = ` filter="url(#${id})"`;
          }
          let content = `<g opacity="${number(opacity)}"${svgContainerBlend(entry.container)}${filter}>${inner.join("")}</g>`;
          if (blur > 0) content = frameClips.wrap(entry.container, [content], ignoredFrames).join("");
          if (!entry.container.clipTo) out.push(content);
          else {
            const base = byId.get(entry.container.clipTo);
            if (base && base.visible !== false && !isHiddenByGroup(doc, base)) {
              const ref = clipRefOf(base, isolated);
              if (ref) out.push(`<g ${ref}>${content}</g>`);
            }
          }
        }
        continue;
      }
      const node = containerPaintNode(entry.node, isolated);
      if (node.maskBase) continue;
      if (node.clipTo) {
        // Chain compositing happens within the same isolated container scope.
        const baseId = outerClipIdOf(node), members = [];
        while (i < entries.length && outerClipIdOf(entries[i].node) === baseId) {
          const member = entries[i].node;
          if (!member.maskBase) {
            const markup = nodeMarkup(member, isolated, ignoredFrames);
            const override = maskOverrideOf.get(member.id);
            const maskRef = override
              ? clipRefOf(override.maskBase, isolated, { skipClipId: baseId })
              : null;
            if (maskRef) members.push(`<g ${maskRef}>${markup.join("")}</g>`);
            else members.push(...markup);
          }
          i += 1;
        }
        i -= 1;
        const base = byId.get(baseId);
        if (!base || base.visible === false || isHiddenByGroup(doc, base) || !members.length) continue;
        const ref = clipRefOf(base, isolated);
        if (ref) out.push(`<g ${ref}>${members.join("")}</g>`);
        continue;
      }
      out.push(...nodeMarkup(node, isolated, ignoredFrames));
    }
    return out;
  };
  body.push(...renderNodes(nodes));

  const content = frameClips.page(doc, page, body);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${number(page.width)}" height="${number(page.height)}" viewBox="${number(page.x)} ${number(page.y)} ${number(
      page.width,
    )} ${number(page.height)}">`,
    // A painted image base also renders its markup for the clip, which
    // repeats the image's own corner-clip def.
    defs.length ? `<defs>\n${[...new Set(defs)].join("\n")}\n</defs>` : "",
    ...content,
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Exports an arbitrary collection of nodes as an SVG string with calculated viewBox.
 */
export function nodesToSvg(
  nodes,
  {
    width = null,
    height = null,
    bitmapOf = null,
    bitmapSizeOf = null,
    maskOf = null,
    rasterOf = null,
    rasterSceneOf = null,
    resolveCanvas = null,
    measureCtx = null,
    backgroundColor = "transparent",
  } = {},
) {
  const list = Array.isArray(nodes) ? nodes : [nodes].filter(Boolean);
  // A Figma mask base stays in the list so its chain can clip to it, but it
  // paints nothing, so it neither sizes the export nor exports on its own.
  if (!list.some((node) => !node.maskBase)) return "";

  const bounds = selectionBounds(list.filter((node) => (node.kind !== NODE_KIND.GROUP || node.isFrame) && !node.maskBase && node.visible !== false));
  if (!bounds) return "";
  const virtualDoc = {
    width: width ?? bounds.width,
    height: height ?? bounds.height,
    crop: { ...bounds, width: width ?? bounds.width, height: height ?? bounds.height },
    backgroundColor,
    nodes: list,
  };

  return documentToSvg(virtualDoc, {
    measureCtx,
    bitmapOf,
    bitmapSizeOf,
    maskOf,
    rasterOf,
    rasterSceneOf,
    resolveCanvas,
  });
}

export { tokenizePath, parseSvgPath } from "./editor_svg_parse.js";
export { parseSvgStringToNodes, parseSvgWithUiLanguage, isSvgString } from "./editor_svg_import.js";
