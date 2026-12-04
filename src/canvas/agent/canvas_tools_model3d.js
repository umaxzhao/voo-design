/**
 * 3D model placement tool for the canvas agent (e.g. inserting or updating
 * `.glb` models exported by external MCP servers such as Forma).
 * Registered in canvas_tools.js CANVAS_TOOL_SCHEMAS / EXECUTORS.
 */

import { useDesignStore } from "../../store/design_store.js";
import { importEditorModel3dFile, mediaImportTarget } from "../components/editor_media_import.js";
import { TOOL_ERROR } from "./canvas_tools_geometry.js";

function requireEditor() {
  let editor = typeof window !== "undefined"
    ? window.__vooEditor || Object.values(window.__vooEditors || {})[0] || null
    : null;
  if (!editor && typeof window !== "undefined") {
    try {
      const store = useDesignStore.getState();
      const bridges = Object.values(store?.editorBridges || {});
      const candidate = bridges.find((b) => b?.engine)?.engine;
      if (candidate) {
        editor = candidate;
        window.__vooEditor = editor;
      }
    } catch {}
  }
  if (!editor) throw Object.assign(new Error(TOOL_ERROR.NO_EDITOR), { code: TOOL_ERROR.NO_EDITOR });
  return editor;
}

function invalidArgs(message = TOOL_ERROR.INVALID_ARGS) {
  const full = message === TOOL_ERROR.INVALID_ARGS ? message : `${TOOL_ERROR.INVALID_ARGS}: ${message}`;
  throw Object.assign(new Error(full), { code: TOOL_ERROR.INVALID_ARGS });
}

function nodeNotFound() {
  throw Object.assign(new Error(TOOL_ERROR.NODE_NOT_FOUND), { code: TOOL_ERROR.NODE_NOT_FOUND });
}

function finiteOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function decodeBase64ToBytes(raw) {
  const cleaned = raw.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  if (!cleaned) invalidArgs('Invalid argument "glbBase64": empty payload');
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(cleaned, "base64"));
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function loadGlbBlob({ filePath, glbBase64, url }) {
  if (typeof filePath === "string" && filePath.trim()) {
    const readFileBytes = globalThis.window?.electronAPI?.readFileBytes;
    if (typeof readFileBytes !== "function") {
      throw new Error("place_model3d filePath requires the desktop app");
    }
    const raw = await readFileBytes(filePath.trim());
    if (!raw || raw.byteLength === 0) {
      throw new Error(`Could not read GLB file at ${filePath.trim()}`);
    }
    return new Blob([raw], { type: "model/gltf-binary" });
  }
  if (typeof glbBase64 === "string" && glbBase64.trim()) {
    return new Blob([decodeBase64ToBytes(glbBase64.trim())], { type: "model/gltf-binary" });
  }
  if (typeof url === "string" && url.trim()) {
    const res = await fetch(url.trim());
    if (!res.ok) throw new Error(`Failed to fetch GLB (${res.status})`);
    const buf = await res.arrayBuffer();
    return new Blob([buf], { type: "model/gltf-binary" });
  }
  invalidArgs('Provide at least one of "filePath", "glbBase64", or "url"');
}

export const MODEL3D_TOOL_SCHEMAS = Object.freeze([
  {
    type: "function",
    function: {
      name: "place_model3d",
      description:
        "Import a binary .glb 3D model onto the canvas as a native model3d layer, or update an existing model3d layer in place. " +
        "Accepts a local filePath (for example exported by Forma MCP), glbBase64, or a URL. " +
        "When generated with Forma, pass formaScript so later turns can inspect and incrementally refine the model.",
      parameters: {
        type: "object",
        properties: {
          filePath: {
            type: "string",
            description: "Local path to a .glb file on disk (desktop app).",
          },
          glbBase64: {
            type: "string",
            description: "Base64-encoded .glb bytes (or data URL).",
          },
          url: {
            type: "string",
            description: "HTTP/HTTPS/blob/data URL to a .glb file.",
          },
          replaceLayerId: {
            type: "string",
            description: "Optional existing model3d layer ID to update in place while preserving its position and camera.",
          },
          formaScript: {
            type: "string",
            description: "Optional Forma-Pipe source script stored on the model3d layer for iterative editing.",
          },
          generator: {
            type: "string",
            description: 'Optional generator tag (defaults to "forma" when formaScript is provided).',
          },
          parentId: {
            type: "string",
            description: "Optional Frame or group that owns this 3D layer.",
          },
          x: { type: "number" },
          y: { type: "number" },
          width: { type: "number" },
          height: { type: "number" },
          name: { type: "string" },
        },
      },
    },
  },
]);

export async function placeModel3d(args = {}) {
  const editor = requireEditor();
  const { filePath, glbBase64, url, replaceLayerId, formaScript, generator, parentId, name } = args;
  const hasSource =
    (typeof filePath === "string" && filePath.trim() !== "") ||
    (typeof glbBase64 === "string" && glbBase64.trim() !== "") ||
    (typeof url === "string" && url.trim() !== "");
  if (!hasSource) {
    invalidArgs('Provide at least one non-empty "filePath", "glbBase64", or "url"');
  }

  const x = finiteOrNull(args.x);
  const y = finiteOrNull(args.y);
  const width = finiteOrNull(args.width);
  const height = finiteOrNull(args.height);
  if (x === null && args.x !== undefined) invalidArgs(`Invalid argument "x": expected a finite number, got ${JSON.stringify(args.x)}`);
  if (y === null && args.y !== undefined) invalidArgs(`Invalid argument "y": expected a finite number, got ${JSON.stringify(args.y)}`);
  if (width === null && args.width !== undefined) invalidArgs(`Invalid argument "width": expected a finite number, got ${JSON.stringify(args.width)}`);
  if (height === null && args.height !== undefined) invalidArgs(`Invalid argument "height": expected a finite number, got ${JSON.stringify(args.height)}`);
  if (width !== null && width < 32) invalidArgs(`Invalid argument "width": expected >= 32, got ${JSON.stringify(width)}`);
  if (height !== null && height < 32) invalidArgs(`Invalid argument "height": expected >= 32, got ${JSON.stringify(height)}`);
  if (name !== undefined && typeof name !== "string") invalidArgs(`Invalid argument "name": expected a string, got ${JSON.stringify(name)}`);
  if (formaScript !== undefined && typeof formaScript !== "string") invalidArgs('Invalid argument "formaScript": expected a string');
  if (generator !== undefined && typeof generator !== "string") invalidArgs('Invalid argument "generator": expected a string');
  if (parentId !== undefined && (typeof parentId !== "string" || parentId.trim() === "")) {
    invalidArgs(`Invalid argument "parentId": expected a non-empty string, got ${JSON.stringify(parentId)}`);
  }
  if (replaceLayerId !== undefined && (typeof replaceLayerId !== "string" || replaceLayerId.trim() === "")) {
    invalidArgs(`Invalid argument "replaceLayerId": expected a non-empty string, got ${JSON.stringify(replaceLayerId)}`);
  }

  const doc = editor.getDocument?.() ?? editor.getDoc?.();
  const findNode = (id) => editor.getNode?.(id) ?? doc?.nodes?.find((node) => node.id === id) ?? null;

  if (parentId !== undefined) {
    const parent = findNode(parentId);
    const isContainer = parent?.isFrame === true || parent?.kind === "group" || parent?.type === "frame";
    if (!isContainer) {
      invalidArgs(`Invalid argument "parentId": expected an existing Frame or group, got ${JSON.stringify(parentId)}`);
    }
  }

  const existing = replaceLayerId ? findNode(replaceLayerId) : null;
  if (replaceLayerId && !existing) nodeNotFound();

  const blob = await loadGlbBlob({ filePath, glbBase64, url });
  const inferredName =
    name ||
    (typeof filePath === "string" && filePath.trim()
      ? filePath.trim().split(/[\\/]/).pop()
      : existing?.name || "Model.glb");

  const hasExplicitBox = x !== null || y !== null || width !== null || height !== null;
  const defaultSize = existing ? Math.max(40, existing.width ?? 360) : 360;
  const box = hasExplicitBox
    ? {
        x: x ?? existing?.x ?? 0,
        y: y ?? existing?.y ?? 0,
        width: width ?? existing?.width ?? defaultSize,
        height: height ?? existing?.height ?? defaultSize,
      }
    : null;

  const trimmedScript = typeof formaScript === "string" && formaScript.trim() ? formaScript.trim() : null;
  const resolvedGenerator =
    typeof generator === "string" && generator.trim()
      ? generator.trim()
      : trimmedScript
        ? "forma"
        : undefined;
  const modelMeta = {
    ...(resolvedGenerator ? { generator: resolvedGenerator } : {}),
    ...(trimmedScript ? { formaScript: trimmedScript } : {}),
  };

  const isCurrent =
    typeof editor.getDocumentSession === "function" ? mediaImportTarget(editor) : () => true;
  const result = await importEditorModel3dFile(editor, blob, {
    name: inferredName,
    box,
    parentId,
    replaceNodeId: replaceLayerId ?? null,
    modelMeta,
    isCurrent,
  });
  if (!result?.nodeId) throw new Error("editor.media.importFailed");

  editor.commitEditorDocument?.({
    message: replaceLayerId ? "AI: Update 3D model" : "AI: Place 3D model",
  });

  return {
    ok: true,
    layerId: result.nodeId,
    assetId: result.assetId,
    kind: "model3d",
    replaced: Boolean(replaceLayerId),
    ...(resolvedGenerator ? { generator: resolvedGenerator } : {}),
  };
}

export const MODEL3D_TOOL_EXECUTORS = Object.freeze({
  place_model3d: placeModel3d,
});
