/**
 * Layer creation, adjustment layers, image insertion, and mask attachment controller.
 *
 * Extracted from editor_engine.js to isolate layer provisioning, rasterization,
 * and mask baking workflows.
 */

import {
  decodeBlob,
  decodeBlobToBitmap,
} from "./bitmap_cache.js";
import { blurMask, contoursToMask } from "./pixel_selection.js";
import {
  createAdjustmentNode,
  createImageNode,
  findNode,
  isGroupNode,
  NODE_KIND,
} from "./scene_model.js";
import { drawNode } from "./scene_renderer.js";
import { TOOL } from "./editor_constants.js";
import { putImage } from "../store/db.js";
import { toNodeLocal } from "./scene_geometry.js";
import { commitEditorDocument } from "../undo-action-contracts.js";
import * as ops from "./doc_ops.js";
import { createImageInsertionController } from "./image-insertion.js";
import { createSvgLayerActions } from "./svg-layer-actions.js";

export function createEngineLayersController({
  getDoc,
  setDoc,
  cache,
  selection,
  select,
  selectExactly,
  maskTools,
  paintTools,
  getPixelSelection,
  clearPixelSelection,
  setTool,
}) {
  async function addAdjustmentLayer(kind, adjustments = null, name = null) {
    const doc = getDoc();
    const pendingLasso = maskTools.api.getLasso?.();
    const hasPendingLasso = Boolean(
      pendingLasso?.pending && pendingLasso.points?.length >= 3,
    );
    const pixelSelection = getPixelSelection();
    const contours = pixelSelection?.contours?.length
      ? pixelSelection.contours
      : hasPendingLasso
        ? [pendingLasso.points]
        : null;

    let maskId = null;
    if (contours) {
      const width = Math.max(1, Math.round(doc.width));
      const height = Math.max(1, Math.round(doc.height));
      let alphaMap = contoursToMask(
        contours,
        { x: 0, y: 0, width, height },
        width,
        height,
      );
      const feather = pixelSelection?.feather ?? 0;
      if (alphaMap && feather > 0) {
        alphaMap = blurMask(alphaMap, width, height, feather);
      }
      if (alphaMap) {
        const maskCanvas = document.createElement("canvas");
        maskCanvas.width = width;
        maskCanvas.height = height;
        const mCtx = maskCanvas.getContext("2d");
        if (mCtx) {
          const image = mCtx.createImageData(width, height);
          for (let i = 0; i < alphaMap.length; i += 1) {
            image.data[i * 4] = 255;
            image.data[i * 4 + 1] = 255;
            image.data[i * 4 + 2] = 255;
            image.data[i * 4 + 3] = Math.round(alphaMap[i] * 255);
          }
          mCtx.putImageData(image, 0, 0);
          const maskBlob = await new Promise((resolve) =>
            maskCanvas.toBlob(resolve, "image/png"),
          );
          if (maskBlob) {
            maskId = `mask-${crypto.randomUUID()}`;
            await putImage(maskId, maskBlob);
            const maskBitmap = await decodeBlobToBitmap(maskBlob);
            if (maskBitmap) cache.putMask(maskId, maskBitmap);
          }
        }
      }
    }

    const activeId = selection.getId();
    const active = activeId ? findNode(doc, activeId) : null;
    const isContainer = Boolean(
      active && (isGroupNode(active) || active.isFrame || active.kind === "frame" || active.kind === "artboard"),
    );
    const isSelectedAdjustment = active?.kind === NODE_KIND.ADJUSTMENT;
    const clipTargetId = isSelectedAdjustment
      ? (active.clipTo ?? null)
      : active && !isContainer
        ? active.id
        : null;
    const targetParentId = isContainer
      ? active.id
      : active
        ? (active.parentId ?? null)
        : null;
    const boundsSource = clipTargetId
      ? findNode(doc, clipTargetId) || active
      : isContainer
        ? active
        : null;

    const node = {
      ...createAdjustmentNode({
        x: Number.isFinite(boundsSource?.x) ? boundsSource.x : 0,
        y: Number.isFinite(boundsSource?.y) ? boundsSource.y : 0,
        width: Number.isFinite(boundsSource?.width) ? boundsSource.width : doc.width,
        height: Number.isFinite(boundsSource?.height) ? boundsSource.height : doc.height,
        adjustmentKind: kind ?? null,
        adjustments: adjustments ?? undefined,
        name: name ?? undefined,
      }),
      ...(targetParentId ? { parentId: targetParentId } : {}),
      ...(clipTargetId ? { clipTo: clipTargetId } : {}),
      ...(maskId ? { maskId } : {}),
    };

    let nextDoc;
    if (clipTargetId) {
      const baseIndex = doc.nodes.findIndex((item) => item.id === clipTargetId);
      if (baseIndex >= 0) {
        let insertIndex = baseIndex + 1;
        while (
          insertIndex < doc.nodes.length &&
          doc.nodes[insertIndex]?.kind === NODE_KIND.ADJUSTMENT &&
          doc.nodes[insertIndex]?.clipTo === clipTargetId
        ) {
          insertIndex += 1;
        }
        const nextNodes = [...doc.nodes];
        nextNodes.splice(insertIndex, 0, node);
        nextDoc = ops.withNodes(doc, nextNodes);
      } else {
        nextDoc = ops.addNode(doc, node);
      }
    } else {
      nextDoc = ops.addNode(doc, node);
    }

    commitEditorDocument("editor.layer.add", setDoc, nextDoc);
    selectExactly([node.id]);
    return node;
  }

  function addNewLayer(name = null) {
    return paintTools.api.createEmptyPaintLayer(name);
  }

  async function addMaskToSelected() {
    const doc = getDoc();
    const activeId = selection.getId();
    const active = activeId ? findNode(doc, activeId) : null;
    if (
      !active ||
      active.kind === NODE_KIND.REGION ||
      active.kind === NODE_KIND.ADJUSTMENT ||
      isGroupNode(active)
    ) {
      return;
    }

    const pendingLasso = maskTools.api.getLasso?.();
    const hasPendingLasso = Boolean(
      pendingLasso?.pending &&
      pendingLasso.points?.length >= 3 &&
      (!pendingLasso.nodeId || pendingLasso.nodeId === active.id),
    );
    const pixelSelection = getPixelSelection();
    const contours = pixelSelection?.contours?.length
      ? pixelSelection.contours
      : hasPendingLasso
        ? [pendingLasso.points]
        : null;

    if (contours?.length) {
      const bitmap = active.kind === NODE_KIND.IMAGE ? cache.get(active) : null;
      if (active.kind === NODE_KIND.IMAGE && !bitmap) return;
      const width = bitmap
        ? (bitmap.naturalWidth ?? bitmap.width)
        : Math.max(1, Math.round(active.width || 1));
      const height = bitmap
        ? (bitmap.naturalHeight ?? bitmap.height)
        : Math.max(1, Math.round(active.height || 1));
      const scaleX = width / (active.width || width);
      const scaleY = height / (active.height || height);

      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = width;
      maskCanvas.height = height;
      const mCtx = maskCanvas.getContext("2d");
      if (mCtx) {
        mCtx.clearRect(0, 0, width, height);
        const alphaMap =
          (pixelSelection?.feather ?? 0) > 0
            ? blurMask(
                contoursToMask(contours, active, width, height),
                width,
                height,
                pixelSelection.feather,
              )
            : null;
        if (alphaMap) {
          const image = mCtx.createImageData(width, height);
          for (let i = 0; i < alphaMap.length; i += 1) {
            const val = Math.round(alphaMap[i] * 255);
            image.data[i * 4] = 255;
            image.data[i * 4 + 1] = 255;
            image.data[i * 4 + 2] = 255;
            image.data[i * 4 + 3] = val;
          }
          mCtx.putImageData(image, 0, 0);
        } else {
          mCtx.fillStyle = "#ffffff";
          mCtx.beginPath();
          for (const ring of contours) {
            ring.forEach(([x, y], index) => {
              const local = toNodeLocal(active, { x, y });
              const px = local.x * scaleX;
              const py = local.y * scaleY;
              if (index === 0) mCtx.moveTo(px, py);
              else mCtx.lineTo(px, py);
            });
            mCtx.closePath();
          }
          mCtx.fill();
        }
      }

      const maskBlob = await new Promise((resolve) =>
        maskCanvas.toBlob(resolve, "image/png"),
      );

      if (maskBlob) {
        const maskId = `mask-${crypto.randomUUID()}`;
        await putImage(maskId, maskBlob);
        const maskBitmap = await decodeBlob(maskBlob);
        if (maskBitmap) {
          cache.putMask(maskId, maskBitmap);
        }

        commitEditorDocument(
          "editor.mask.attach",
          setDoc,
          ops.updateNode(getDoc(), active.id, { maskId }),
        );
        if (hasPendingLasso) {
          maskTools.api.cancelLasso();
        }
        clearPixelSelection();
        return;
      }
    }

    if (active.maskId) {
      if (maskTools.api.getMaskEdit()?.nodeId === active.id) {
        maskTools.api.endMaskEdit();
      } else {
        maskTools.api.beginMaskEdit(active.id);
        setTool(TOOL.BRUSH);
      }
    } else {
      await maskTools.api.createEmptyMask(active.id);
      setTool(TOOL.BRUSH);
    }
  }

  const { insertImage, prepareImageInsertion, insertPreparedImages, appendImageLayers } = createImageInsertionController({
    getDoc, setDoc, cache, select, selectExactly,
  });

  const { insertSvg, prepareSvgInsertion, insertPreparedSvg, updateNodeFromSvg, getNodeSvg } = createSvgLayerActions({
    getDoc, setDoc, cache, maskTools, selection, select, selectExactly,
  });

  return {
    addAdjustmentLayer,
    addNewLayer,
    addMaskToSelected,
    insertImage,
    prepareImageInsertion,
    insertPreparedImages,
    appendImageLayers,
    insertSvg,
    prepareSvgInsertion,
    insertPreparedSvg,
    updateNodeFromSvg,
    getNodeSvg,
  };
}
