import { createEditorPanelActions } from "./editor-panel-actions.js";
import { WORKSPACE_BACKGROUND } from "../canvas/editor/render_canvas_base.js";
import { forgetPageCamera, pageCameraCache } from "../canvas/page_camera.js";
import { createCameraRafBatcher } from "../canvas/camera_raf.js";
import { markCameraMotion } from "../canvas/editor/camera_motion.js";
import { create } from "zustand";
import { createDocument, CANVAS_TYPE } from "../canvas/editor/scene_doc_factory.js";
import { promoteFixedPageToFrame } from "../canvas/editor/page_to_canvas_root.js";
import { addRecentFile } from "../canvas/store/recent_files.js";
import { saveDraftBytes } from "../canvas/store/draft_store.js";
import { encodeVooBinary } from "../canvas/store/voo_binary.js";
import { VOO_FILE_FORMAT, VOO_FILE_VERSION } from "../../electron/voo_format.js";
import { guessCategory } from "../services/workspace_storage.js";
import { draftRevision, retireCrashDrafts, saveCrashDraft } from "../shared/crash_recovery.js";
import { createShareActions } from "../canvas/store/share_actions.js";

const DEFAULT_PAGE_ID = "page-1";
const DEFAULT_WIDTH = 1200;
const DEFAULT_HEIGHT = 800;

function createDefaultPage(id = DEFAULT_PAGE_ID, label = "Design 1", canvasType = CANVAS_TYPE.DESIGN) {
  return {
    id,
    type: "imageEditor",
    position: { x: 0, y: 0 },
    data: {
      label,
      canvasType,
      editorDoc: promoteFixedPageToFrame(createDocument(DEFAULT_WIDTH, DEFAULT_HEIGHT, "#171717", {
        canvasType,
        canvasId: id,
      })),
    },
  };
}

// Session snapshots are intentionally separate from on-disk project serialization.
const DOCUMENT_FIELDS = [
  "nodes", "edges", "images", "editingNodeId", "editingNodeIds", "editingGroupId",
  "editorCamera", "editorArtboardLayouts", "editorPageCameras", "editorPageSession", "storyboardBoard",
  "pendingArtboardFitId", "filePath", "fileHandle", "fileName", "fileFingerprint",
  "fileStamp", "documentKey", "figSource", "psdSource", "isDirty", "canvasBackgroundColor", "editingPresentationId",
  "undoStack", "redoStack",
];
let documentCounter = 0;
let documentKeyCounter = 0;
function nextDocumentKey() {
  return `doc:${Date.now().toString(36)}-${++documentKeyCounter}`;
}
function documentSnapshot(state) {
  const snapshot = Object.fromEntries(DOCUMENT_FIELDS.map(key => [key, state[key]]));
  snapshot.nodes = state.nodes.map(node => {
    const doc = state.editorPageDocumentReader?.(node.id);
    return doc ? { ...node, data: { ...node.data, editorDoc: doc } } : node;
  });
  return snapshot;
}

let pageCounter = 0;

import { validatePresentationMetadata } from "../canvas/presentation/presentation-document.js";

export const useDesignStore = create((set, get) => {
  const cameraBatcher = createCameraRafBatcher({
    getCamera: () => get().editorCamera,
    // Every continuous pan goes through the batcher, so this is the one place
    // that sees a gesture's camera writes before they reach subscribers.
    setCamera: (editorCamera) => {
      markCameraMotion();
      set({ editorCamera });
    },
    requestAnimationFrame: (callback) => typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame(callback) : callback(),
  });
  return {
  ...createShareActions(set, get),
  // No document is open at startup: the welcome page owns the screen and the
  // first New/Open creates the first tab (same state as after closing the last tab).
  activeDocumentId: null,
  openDocuments: [],
  suspendDocument: () => {
    cameraBatcher.flush();
    const state = get();
    if (!state.activeDocumentId) return;
    const snapshot = documentSnapshot(state);
    set({ openDocuments: state.openDocuments.map(doc => doc.id === state.activeDocumentId ? { id: doc.id, ...snapshot } : doc) });
  },
  beginDocument: () => {
    get().suspendDocument();
    const id = `document-${++documentCounter}`;
    set(state => ({ activeDocumentId: id, openDocuments: [...state.openDocuments, { id }],
      edges: [], images: {}, figSource: null, psdSource: null, canvasBackgroundColor: WORKSPACE_BACKGROUND, storyboardBoard: null,
      editorBridges: {},
      documentKey: nextDocumentKey(),
      fileFingerprint: null, fileStamp: null, pendingEditorCameraRestore: false,
      streamingPreview: null, streamingPreviewNodeId: null, undoStack: [], redoStack: [] }));
  },
  switchDocument: (id) => {
    if (id === get().activeDocumentId) { set({ welcomeOpen: false }); return; }
    if (!get().openDocuments.some(doc => doc.id === id)) return;
    get().suspendDocument();
    const doc = get().openDocuments.find(doc => doc.id === id);
    set({ ...Object.fromEntries(DOCUMENT_FIELDS.map(key => [key, doc[key]])), activeDocumentId: id, welcomeOpen: false,
      // Bridges belong to engines of the tab being left; the next tab registers its own.
      editorBridges: {},
      // The camera below belongs to the tab being opened. The canvas must
      // apply it instead of running its first-open "fit all" pass, which used
      // to overwrite every restored pan/zoom on the next tab switch.
      pendingEditorCameraRestore: true,
      streamingPreview: null, streamingPreviewNodeId: null });
  },
  closeDocument: (id, confirmClose = () => true) => {
    const state = get();
    const doc = id === state.activeDocumentId ? state : state.openDocuments.find(doc => doc.id === id);
    if (!doc || (doc.isDirty && !confirmClose())) return false;
    const next = state.openDocuments.filter(doc => doc.id !== id);
    if (next.length === 0) {
      set({
        activeDocumentId: null,
        welcomeOpen: true,
        openDocuments: [],
        editingPresentationId: null,
        nodes: [],
        edges: [],
        images: {},
        figSource: null,
        psdSource: null,
        canvasBackgroundColor: WORKSPACE_BACKGROUND,
        streamingPreview: null,
        streamingPreviewNodeId: null,
        editingNodeId: null,
        editingNodeIds: [],
        editingGroupId: null,
        editorBridges: {},
        fileName: null,
        filePath: null,
        fileHandle: null,
        documentKey: null,
        fileFingerprint: null,
        fileStamp: null,
        isDirty: false,
        pendingEditorCameraRestore: false,
        undoStack: [],
        redoStack: [],
      });
      return true;
    }
    if (id === state.activeDocumentId) {
      // Fall to the page that took the closed tab's place, else the previous one.
      const closingIndex = state.openDocuments.findIndex((doc) => doc.id === id);
      const neighbour = next[Math.min(closingIndex, next.length - 1)];
      get().switchDocument(neighbour.id);
    }
    set({ openDocuments: next });
    return true;
  },
  // Core state
  editingNodeId: DEFAULT_PAGE_ID,
  editingNodeIds: [DEFAULT_PAGE_ID],
  editingGroupId: null,
  nodes: [createDefaultPage()],
  edges: [],
  images: {},
  undoStack: [],
  redoStack: [],
  editorCamera: { panX: 0, panY: 0, zoom: 1 },
  // Set by a tab switch after the destination camera has been restored. The
  // canvas consumes it before its first-open fit pass; never part of a tab
  // snapshot.
  pendingEditorCameraRestore: false,
  editorArtboardLayouts: {
    [DEFAULT_PAGE_ID]: { x: 0, y: 0, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT },
  },
  streamingPreview: null,
  streamingPreviewNodeId: null,
  welcomeOpen: true,
  welcomeActionsReady: false,
  // Label of the document being opened, or null. While set, the whole app sits
  // behind a loading overlay so a half-imported document never shows.
  documentLoading: null,
  filePath: null,
  fileHandle: null,
  fileName: "Untitled.voo",
  /** Stable identity for crash drafts; a path once the document has one. */
  documentKey: null,
  /** Content fingerprint of the bytes last loaded from / written to disk. */
  fileFingerprint: null,
  /** Cheap mtime+size pre-check for `fileFingerprint`; null when unavailable. */
  fileStamp: null,
  canvasBackgroundColor: WORKSPACE_BACKGROUND,
  setCanvasBackgroundColor: (color) => set({ canvasBackgroundColor: color, isDirty: true }),
  /** The document's Storyboard board (v2). Serializable; never holds live authorization. */
  storyboardBoard: null,
  setStoryboardBoard: (storyboardBoard) => set({ storyboardBoard, isDirty: true }),
  /** The Figma envelope a `.fig` was opened from; saving writes back in the same schema. */
  figSource: null,
  psdSource: null,
  isDirty: false,

  // Agent Panel & Hybrid Architecture State
  agentPanelOpen: false,
  browserDrawerOpen: false,
  mobileToolsOpen: false,
  pendingAgentIntent: null,
  // One-shot handoff from the welcome composer: prompt + frame + style + model +
  // references. The agent panel claims it exactly once (see pending_agent_intent).
  pendingGeneration: null,

  editorPageCameras: {},
  pendingArtboardFitId: null,
  editorPageSession: 0,
  // Runtime-only page id -> editor command bridge. Engines register on mount
  // and unregister on dispose; never part of a tab snapshot.
  editorBridges: {},
  registerEditorBridge: (nodeId, bridge) => {
    if (!nodeId || !bridge) return;
    set((state) => {
      if (state.editorBridges[nodeId] === bridge) return state;
      return { editorBridges: { ...state.editorBridges, [nodeId]: bridge } };
    });
  },
  unregisterEditorBridge: (nodeId, bridge) => {
    if (!nodeId) return;
    set((state) => {
      const current = state.editorBridges[nodeId];
      // A late cleanup from a replaced engine must not remove its successor.
      if (!current || (bridge && current !== bridge)) return state;
      const { [nodeId]: _removed, ...editorBridges } = state.editorBridges;
      return { editorBridges };
    });
  },

  // Page / Artboard actions
  focusEditorPage: (id, { rememberCamera = true, exclusive = false, preserveCamera = false } = {}) => {
    const current = get();
    if (!id || !current.nodes.some((node) => node.id === id)) return;
    if (id === current.editingNodeId) {
      if (exclusive && current.editingNodeIds.length !== 1) {
        set({ editingNodeIds: [id] });
      }
      return;
    }
    // A presentation page brings its owner into presentation mode; nothing
    // else ever set editingPresentationId, so imported decks were unreachable.
    const page = current.nodes.find((node) => node.id === id);
    const ownerId = page?.data?.presentationOwnerId ?? (page?.data?.presentation ? id : null);
    const owner = ownerId ? current.nodes.find((node) => node.id === ownerId) : null;
    const editingPresentationId = owner?.data?.presentation ? ownerId : null;
    cameraBatcher.flush();
    set((state) => {
      // A tab that already has a camera keeps it; the fresh-canvas fit effect
      // must not overwrite that restore on its next pass.
      const restoredCamera =
        !preserveCamera && Boolean(state.editorPageCameras[id]);
      return {
        // A canvas click focuses what is already on screen. Restoring a page
        // camera or fitting an unseen page there would move the artboard out
        // from under the pointer between the press and the engine hit test.
        editorPageCameras: preserveCamera
          ? state.editorPageCameras
          : { ...state.editorPageCameras, ...(rememberCamera && state.editingNodeId ? { [state.editingNodeId]: { ...state.editorCamera } } : {}) },
        editorCamera: preserveCamera ? state.editorCamera : (state.editorPageCameras[id] || state.editorCamera),
        pendingArtboardFitId: preserveCamera ? null : (restoredCamera ? null : id),
        pendingEditorCameraRestore:
          restoredCamera || state.pendingEditorCameraRestore,
        editingNodeId: id,
        editingPresentationId,
        // A page the canvas does not show yet replaces what is on it, so the switcher brings it in.
        editingNodeIds: exclusive ? [id] : state.editingNodeIds.includes(id) ? state.editingNodeIds : [id],
      };
    });
  },

  openExistingEditorPage: (id) => {
    const state = get();
    if (!state.nodes.some(node => node.id === id && node.type === "imageEditor")) return false;
    set({ editingNodeIds: state.editingNodeIds.includes(id) ? state.editingNodeIds : [...state.editingNodeIds, id], welcomeOpen: false });
    get().focusEditorPage(id, { rememberCamera: true });
    return true;
  },

  addEditorPage: ({ label = "Untitled", canvasType = CANVAS_TYPE.DESIGN, width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT } = {}) => {
    // Page cameras live in page_camera.js; switching pages keeps each view.
    const rememberCamera = true;
    const id = `page-${Date.now().toString(36)}-${(++pageCounter).toString(36)}`;
    const editorDoc = createDocument(width, height, "transparent", {
      canvasType,
      canvasId: id,
    });
    editorDoc.isCanvasRoot = true;
    const newPage = {
      id,
      type: "imageEditor",
      position: { x: 0, y: 0 },
      data: {
        label,
        canvasType,
        editorDoc,
      },
    };
    set((state) => ({
      nodes: [...state.nodes, newPage],
      editingNodeIds: [id],
      isDirty: true,
    }));
    get().focusEditorPage(id, { rememberCamera, exclusive: true });
    return id;
  },

  deleteEditorPage: (id) => {
    if (!get().nodes.some((node) => node.id === id)) return;
    cameraBatcher.flush();
    forgetPageCamera(pageCameraCache(get().editorPageSession), id);
    set((state) => {
      const before = {
        nodes: state.nodes,
        editingNodeIds: state.editingNodeIds,
        editingNodeId: state.editingNodeId,
        editorPageCameras: state.editorPageCameras,
        editorArtboardLayouts: state.editorArtboardLayouts,
        editorCamera: state.editorCamera,
        pendingArtboardFitId: state.pendingArtboardFitId,
      };
      const nextIds = state.editingNodeIds.filter((pId) => pId !== id);
      const nextNodes = state.nodes.filter((n) => n.id !== id);
      const nextFocused = state.editingNodeId === id ? (nextIds[0] || nextNodes[0]?.id || null) : state.editingNodeId;
      const { [id]: removedCamera, ...editorPageCameras } = state.editorPageCameras;
      const { [id]: removedLayout, ...editorArtboardLayouts } = state.editorArtboardLayouts;
      const next = {
        editingNodeIds: nextIds.length ? nextIds : (nextFocused ? [nextFocused] : []),
        editorPageCameras,
        editorArtboardLayouts,
        editorCamera: state.editingNodeId === id ? (editorPageCameras[nextFocused] || state.editorCamera) : state.editorCamera,
        pendingArtboardFitId: state.editingNodeId === id ? (editorPageCameras[nextFocused] ? null : nextFocused) : state.pendingArtboardFitId,
        nodes: nextNodes,
        editingNodeId: nextFocused,
        isDirty: true,
      };
      return {
        ...next,
        redoStack: [],
        undoStack: [...(state.undoStack || []), {
          actionId: "page.delete",
          undo: () => set(before),
          redo: () => set(next),
        }],
      };
    });
  },

  editorPageDocumentReader: null,

  duplicateEditorPage: (sourceId, { copySuffix = "Copy", defaultLabel = "Page" } = {}) => {
    const state = get();
    const sourceNode = state.nodes.find((n) => n.id === sourceId);
    if (!sourceNode) return null;
    const rememberCamera = true;
    const newId = `page-${Date.now().toString(36)}-${(++pageCounter).toString(36)}`;
    const duplicatedNode = {
      ...sourceNode,
      id: newId,
      data: {
        ...sourceNode.data,
        label: `${sourceNode.data?.label || defaultLabel} ${copySuffix}`,
        editorDoc: JSON.parse(JSON.stringify(state.editorPageDocumentReader?.(sourceId) ?? sourceNode.data?.editorDoc ?? sourceNode.data?.sceneDoc ?? {})),
      },
    };
    set((s) => ({
      nodes: [...s.nodes, duplicatedNode],
      editingNodeIds: [newId],
      isDirty: true,
    }));
    get().focusEditorPage(newId, { rememberCamera, exclusive: true });
    return newId;
  },

  renameEditorPage: (id, name) => {
    name = String(name ?? "").trim();
    if (!name || !get().nodes.some((node) => node.id === id && node.data?.label !== name)) return;
    set((state) => {
      const beforeNodes = state.nodes;
      const nextNodes = state.nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, label: name } } : n
      );
      return {
        nodes: nextNodes,
        isDirty: true,
        redoStack: [],
        undoStack: [...(state.undoStack || []), {
          actionId: "page.rename",
          undo: () => set({ nodes: beforeNodes }),
          redo: () => set({ nodes: nextNodes }),
        }],
      };
    });
  },

  reorderEditorPage: (id, direction) => {
    set((state) => {
      const index = state.nodes.findIndex((node) => node.id === id);
      const target = index + direction;
      if (index < 0 || ![-1, 1].includes(direction) || target < 0 || target >= state.nodes.length) return state;
      const beforeNodes = state.nodes;
      const nodes = [...state.nodes];
      [nodes[index], nodes[target]] = [nodes[target], nodes[index]];
      return {
        nodes,
        isDirty: true,
        redoStack: [],
        undoStack: [...(state.undoStack || []), {
          actionId: "page.reorder",
          undo: () => set({ nodes: beforeNodes }),
          redo: () => set({ nodes }),
        }],
      };
    });
  },

  createComponentPage: (hostId, options = {}) => {
    const { previousDoc, doc, master, label } = options || {};
    const state = get();
    if (!hostId || !master) return null;
    const hostNode = state.nodes.find((n) => n.id === hostId);
    if (!hostNode) return null;

    const masterId =
      master.canvasId ||
      master.id ||
      `page-${Date.now().toString(36)}-${(++pageCounter).toString(36)}`;
    master.canvasId = masterId;
    master.isCanvasRoot = true;

    const pageLabel = label || master.name || "Component";
    const canvasType = master.canvasType || hostNode.data?.canvasType || CANVAS_TYPE.DESIGN;
    const masterNode = {
      id: masterId,
      type: "imageEditor",
      position: { x: 0, y: 0 },
      data: {
        label: pageLabel,
        canvasType,
        editorDoc: master,
      },
    };

    const hostLayout = (state.editorArtboardLayouts instanceof Map
      ? state.editorArtboardLayouts.get(hostId)
      : state.editorArtboardLayouts?.[hostId]) || { x: 0, y: 0, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
    const hostWidth = hostLayout.width ?? DEFAULT_WIDTH;
    const hostHeight = hostLayout.height ?? DEFAULT_HEIGHT;
    const hostX = hostLayout.x ?? 0;
    const hostY = hostLayout.y ?? 0;
    const masterWidth = master.width ?? DEFAULT_WIDTH;
    const masterHeight = master.height ?? DEFAULT_HEIGHT;

    const FREE_GUTTER = 64;
    let targetX = hostX + hostWidth + FREE_GUTTER;
    const targetY = hostY;
    const existingLayouts = state.editorArtboardLayouts instanceof Map
      ? Array.from(state.editorArtboardLayouts.values())
      : Object.values(state.editorArtboardLayouts || {});
    for (let pass = 0; pass <= existingLayouts.length; pass++) {
      const collision = existingLayouts.find((l) =>
        l &&
        targetX < (l.x ?? 0) + (l.width ?? 0) + FREE_GUTTER &&
        targetX + masterWidth + FREE_GUTTER > (l.x ?? 0) &&
        targetY < (l.y ?? 0) + (l.height ?? 0) &&
        targetY + masterHeight > (l.y ?? 0)
      );
      if (!collision) break;
      targetX = (collision.x ?? 0) + (collision.width ?? 0) + FREE_GUTTER;
    }
    const masterLayout = {
      x: targetX,
      y: targetY,
      width: masterWidth,
      height: masterHeight,
    };

    const layoutsObj = state.editorArtboardLayouts instanceof Map
      ? Object.fromEntries(state.editorArtboardLayouts)
      : { ...(state.editorArtboardLayouts || {}) };
    const nextLayouts = {
      ...layoutsObj,
      [masterId]: masterLayout,
    };

    const nextNodes = state.nodes.map((node) => {
      if (node.id === hostId && doc) {
        return {
          ...node,
          data: {
            ...node.data,
            editorDoc: doc,
          },
        };
      }
      return node;
    });
    nextNodes.push(masterNode);

    const nextEditingNodeIds = state.editingNodeIds.includes(masterId)
      ? state.editingNodeIds
      : [...state.editingNodeIds, masterId];

    const undoEntry = {
      actionId: "workflow.editor.createComponent",
      timestamp: Date.now() + 5000,
      hostId,
      masterId,
      label: pageLabel,
      previousDoc: previousDoc ?? hostNode.data?.editorDoc ?? hostNode.data?.sceneDoc ?? null,
      doc,
      masterNode,
      masterLayout,
      previousEditingNodeIds: state.editingNodeIds,
      nextEditingNodeIds,
      previousLayouts: layoutsObj,
    };

    set({
      nodes: nextNodes,
      editingNodeIds: nextEditingNodeIds,
      editingNodeId: hostId,
      editorArtboardLayouts: nextLayouts,
      undoStack: [...(state.undoStack || []), undoEntry],
      redoStack: [],
      isDirty: true,
    });

    return masterId;
  },

  canUndo: () => Boolean(get().undoStack?.length),
  canRedo: () => Boolean(get().redoStack?.length),

  undo: () => {
    const state = get();
    const stack = state.undoStack || [];
    if (!stack.length) return false;
    const entry = stack[stack.length - 1];
    const nextUndoStack = stack.slice(0, -1);

    if (entry.actionId === "workflow.editor.createComponent") {
      const nextNodes = state.nodes
        .filter((node) => node.id !== entry.masterId)
        .map((node) => {
          if (node.id === entry.hostId && entry.previousDoc) {
            return {
              ...node,
              data: {
                ...node.data,
                editorDoc: entry.previousDoc,
              },
            };
          }
          return node;
        });

      const { [entry.masterId]: removedLayout, ...nextLayouts } = (state.editorArtboardLayouts || {});

      const engine = globalThis.window?.__vooEditors?.[entry.hostId] || (globalThis.window?.__vooEditor?.sourceWorkflowNodeId === entry.hostId ? globalThis.window.__vooEditor : globalThis.window?.__vooEditor);
      if (engine) {
        if (typeof engine.canUndo === "function" && engine.canUndo()) {
          engine.undo();
        } else if (typeof engine.setDoc === "function" && entry.previousDoc) {
          engine.setDoc(entry.previousDoc, { commit: false });
        }
      }

      set({
        nodes: nextNodes,
        editingNodeIds: entry.previousEditingNodeIds || state.editingNodeIds.filter((id) => id !== entry.masterId),
        editingNodeId: entry.hostId,
        editorArtboardLayouts: entry.previousLayouts || nextLayouts,
        undoStack: nextUndoStack,
        redoStack: [...(state.redoStack || []), entry],
        isDirty: true,
      });
      return true;
    }

    if (typeof entry.undo === "function") {
      entry.undo();
      set({
        undoStack: nextUndoStack,
        redoStack: [...(state.redoStack || []), entry],
        isDirty: true,
      });
      return true;
    }
    return false;
  },

  redo: () => {
    const state = get();
    const stack = state.redoStack || [];
    if (!stack.length) return false;
    const entry = stack[stack.length - 1];
    const nextRedoStack = stack.slice(0, -1);

    if (entry.actionId === "workflow.editor.createComponent") {
      const nextNodes = state.nodes.map((node) => {
        if (node.id === entry.hostId && entry.doc) {
          return {
            ...node,
            data: {
              ...node.data,
              editorDoc: entry.doc,
            },
          };
        }
        return node;
      });
      if (!nextNodes.some((n) => n.id === entry.masterId) && entry.masterNode) {
        nextNodes.push(entry.masterNode);
      }

      const nextLayouts = {
        ...(state.editorArtboardLayouts || {}),
        [entry.masterId]: entry.masterLayout,
      };

      const engine = globalThis.window?.__vooEditors?.[entry.hostId] || (globalThis.window?.__vooEditor?.sourceWorkflowNodeId === entry.hostId ? globalThis.window.__vooEditor : globalThis.window?.__vooEditor);
      if (engine) {
        if (typeof engine.canRedo === "function" && engine.canRedo()) {
          engine.redo();
        } else if (typeof engine.setDoc === "function" && entry.doc) {
          engine.setDoc(entry.doc, { commit: false });
        }
      }

      set({
        nodes: nextNodes,
        editingNodeIds: entry.nextEditingNodeIds || (state.editingNodeIds.includes(entry.masterId) ? state.editingNodeIds : [...state.editingNodeIds, entry.masterId]),
        editingNodeId: entry.hostId,
        editorArtboardLayouts: nextLayouts,
        undoStack: [...(state.undoStack || []), entry],
        redoStack: nextRedoStack,
        isDirty: true,
      });
      return true;
    }

    if (typeof entry.redo === "function") {
      entry.redo();
      set({
        undoStack: [...(state.undoStack || []), entry],
        redoStack: nextRedoStack,
        isDirty: true,
      });
      return true;
    }
    return false;
  },

  updateNodeData: (id, partialData) => {
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, ...partialData } } : n
      ),
      isDirty: true,
    }));
  },

  // Viewport / Camera actions
  setEditorCamera: (camera) => {
    cameraBatcher.flush();
    markCameraMotion();
    set((state) => ({
      editorCamera: {
        ...state.editorCamera,
        ...(typeof camera === "function" ? camera(state.editorCamera) : camera),
      },
    }));
  },

  panEditorCamera: (arg1, arg2) => {
    const { dx, dy } =
      typeof arg1 === "object" && arg1 !== null
        ? { dx: Number(arg1.dx) || 0, dy: Number(arg2?.dy ?? arg1.dy) || 0 }
        : { dx: Number(arg1) || 0, dy: Number(arg2) || 0 };
    cameraBatcher.pan(dx, dy);
  },

  setEditorViewport: ({ panX, panY, zoom }) => {
    markCameraMotion();
    set((state) => ({
      editorCamera: {
        panX: panX !== undefined ? panX : state.editorCamera.panX,
        panY: panY !== undefined ? panY : state.editorCamera.panY,
        zoom: zoom !== undefined ? zoom : state.editorCamera.zoom,
      },
    }));
  },

  setEditorArtboardLayout: (id, layout) => {
    set((state) => {
      const current = (state.editorArtboardLayouts instanceof Map
        ? state.editorArtboardLayouts.get(id)
        : state.editorArtboardLayouts?.[id]) || {};
      const layoutsObj = state.editorArtboardLayouts instanceof Map
        ? Object.fromEntries(state.editorArtboardLayouts)
        : { ...(state.editorArtboardLayouts || {}) };
      return {
        editorArtboardLayouts: {
          ...layoutsObj,
          [id]: { ...current, ...layout },
        },
      };
    });
  },

  setEditorArtboardLayouts: (layouts) => {
    const layoutObj = layouts instanceof Map ? Object.fromEntries(layouts) : layouts;
    set({ editorArtboardLayouts: layoutObj });
  },

  moveEditorArtboard: (id, payload = {}) => {
    set((state) => {
      const current = (state.editorArtboardLayouts instanceof Map
        ? state.editorArtboardLayouts.get(id)
        : state.editorArtboardLayouts?.[id]) || { x: 0, y: 0 };
      const nextX = payload.x !== undefined ? payload.x : (current.x || 0) + (payload.dx || 0);
      const nextY = payload.y !== undefined ? payload.y : (current.y || 0) + (payload.dy || 0);
      const layoutsObj = state.editorArtboardLayouts instanceof Map
        ? Object.fromEntries(state.editorArtboardLayouts)
        : { ...(state.editorArtboardLayouts || {}) };
      return {
        editorArtboardLayouts: {
          ...layoutsObj,
          [id]: { ...current, x: Math.round(nextX), y: Math.round(nextY) },
        },
      };
    });
  },

  getGroupCamera: () => get().editorCamera,
  saveGroupCamera: (_, camera) => {
    markCameraMotion();
    set({ editorCamera: camera });
  },

  // Image storage in memory state
  putImageState: (id, dataUrl) => {
    set((state) => ({
      images: { ...state.images, [id]: dataUrl },
    }));
  },

  // Document file & dirty state
  setFileName: (fileName) => set({ fileName }),
  setFilePath: (filePath) => set({ filePath }),
  setFileHandle: (fileHandle) => set({ fileHandle }),
  setFileFingerprint: (fileFingerprint) => set({ fileFingerprint }),
  setFileStamp: (fileStamp) => set({ fileStamp }),
  setIsDirty: (isDirty) => set({ isDirty }),
  // With no open document there is no canvas to go back to, so the welcome page stays.
  setWelcomeOpen: (welcomeOpen) => set(state => (!welcomeOpen && !state.activeDocumentId ? {} : { welcomeOpen })),
  setDocumentLoading: (documentLoading) => set({ documentLoading }),
  setStreamingPreview: (streamingPreview, streamingPreviewNodeId = null) => {
    const state = get();
    const update = { streamingPreview, streamingPreviewNodeId };
    if (streamingPreview && state.welcomeOpen) {
      if (!state.activeDocumentId) {
        get().beginDocument();
      }
      update.welcomeOpen = false;
    }
    set(update);
  },

  restoreCrashDraft: (draft) => {
    if (!draft?.document) return;
    get().loadVooProject({ vooData: { document: draft.document, kind: draft.document.canvasType }, fileName: draft.label || "Untitled.voo" });
    set({
      isDirty: true,
      editingGroupId: null,
      images: {},
      streamingPreview: null,
      streamingPreviewNodeId: null,
      // Keep the recovered document's identity so its drafts remain matchable.
      ...(draft.documentId ? { documentKey: draft.documentId } : {}),
    });
  },

  // Structure-only crash draft (no image bytes) for unexpected-exit recovery.
  saveEditorDrafts: async (entries = null) => {
    const state = get();
    if (Array.isArray(entries) && entries.length > 0) {
      const nextNodes = [...(state.nodes || [])];
      let nodesChanged = false;
      for (const entry of entries) {
        const nodeId = entry.nodeId;
        const doc = entry.editorDoc;
        if (!nodeId || !doc) continue;
        const nodeIndex = nextNodes.findIndex((n) => n.id === nodeId);
        const node = nodeIndex >= 0 ? nextNodes[nodeIndex] : null;
        if (node && node.data?.editorDoc !== doc) {
          nextNodes[nodeIndex] = {
            ...node,
            data: { ...node.data, editorDoc: doc },
          };
          nodesChanged = true;
        }
        const { images: _images, ...safeDoc } = doc;
        await saveCrashDraft(nodeId, safeDoc, {
          label: state.fileName || node?.data?.label || "",
          documentId: state.documentKey,
          revision: draftRevision(safeDoc),
        });
      }
      if (nodesChanged) {
        set({ nodes: nextNodes });
      }
      return;
    }
    const focused = state.editingNodeId;
    const node = (state.nodes || []).find((n) => n.id === focused);
    const doc = node?.data?.editorDoc;
    if (!focused || !doc) return;
    const { images: _images, ...safeDoc } = doc;
    await saveCrashDraft(focused, safeDoc, {
      label: state.fileName || node?.data?.label || "",
      documentId: state.documentKey,
      revision: draftRevision(safeDoc),
    });
  },

  // Called only after a project file write landed. It removes crash drafts
  // whose page content exactly matches what is now on disk; dirty pages and
  // drafts from other documents survive.
  retireSavedEditorDrafts: async (pages = []) => {
    const state = get();
    const documentId = state.documentKey || state.filePath || state.fileName;
    if (!documentId || !Array.isArray(pages)) return [];
    const expected = pages.flatMap((page) => {
      if (!page?.id || !page?.sceneDoc) return [];
      const { images: _images, ...safeDoc } = page.sceneDoc;
      return [{ pageId: page.id, revision: draftRevision(safeDoc) }];
    });
    return retireCrashDrafts({ documentId, pages: expected });
  },

  loadVooProject: ({ vooData, filePath = null, fileName = "Untitled.voo", fileHandle = null, fileFingerprint = null, fileStamp = null, figSource = null, psdSource = null }) => {
    const doc = vooData?.document;
    if (!doc) return;
    const incomingImages = {
      ...get().images,
      ...(vooData?.images || {}),
      ...(vooData?.assets || {}),
    };
    get().beginDocument();
    cameraBatcher.flush();
    set({
      figSource,
      psdSource,
      images: incomingImages,
      canvasBackgroundColor: doc.canvasBackgroundColor ?? WORKSPACE_BACKGROUND,
      editorPageCameras: {},
      pendingArtboardFitId: null,
      editorPageSession: get().editorPageSession + 1,
    });

    if (Array.isArray(doc.pages) && doc.pages.length > 0) {
      const nextNodes = doc.pages.map((page, idx) => ({
        id: page.id || `page-${Date.now().toString(36)}-${idx}`,
        type: "imageEditor",
        position: { x: 0, y: 0 },
        data: {
          label: page.label || `Design ${idx + 1}`,
          canvasType: page.canvasType || CANVAS_TYPE.DESIGN,
          editorDoc: promoteFixedPageToFrame(
            page.sceneDoc || page.document || createDocument(DEFAULT_WIDTH, DEFAULT_HEIGHT, "transparent"),
          ),
          ...(page.presentationOwnerId
            ? { presentationOwnerId: page.presentationOwnerId }
            : {}),
          ...(page.presentation ? { presentation: page.presentation } : {}),
          ...(page.presentationNotes
            ? { presentationNotes: page.presentationNotes }
            : {}),
        },
      }));
      const nextIds = nextNodes.map((n) => n.id);
      const nextFocused = doc.editingNodeId && nextIds.includes(doc.editingNodeId) ? doc.editingNodeId : nextIds[0];
      // Reopen straight into presentation mode when the focused page belongs
      // to an owner that actually carries presentation data.
      const focusedNode = nextNodes.find((node) => node.id === nextFocused);
      const focusedOwner = focusedNode?.data?.presentationOwnerId
        ? nextNodes.find((node) => node.id === focusedNode.data.presentationOwnerId)
        : focusedNode?.data?.presentation
          ? focusedNode
          : null;
      // Invalid metadata must not enter presentation mode and fail later at
      // export; an older valid deck without a version is migrated on open.
      let editingPresentationId = null;
      if (focusedOwner?.data?.presentation) {
        const raw = focusedOwner.data.presentation;
        const presentation = raw.version == null ? { ...raw, version: 1 } : raw;
        focusedOwner.data.presentation = presentation;
        try {
          validatePresentationMetadata(presentation);
          const pages = nextNodes.filter((node) => presentation.pageIds.includes(node.id));
          if (pages.length === presentation.pageIds.length) editingPresentationId = focusedOwner.id;
        } catch {
          editingPresentationId = null;
        }
      }
      set({
        nodes: nextNodes,
        // Pages are separate workspaces; only the current page is on stage.
        editingNodeIds: [nextFocused],
        editingNodeId: nextFocused,
        editingPresentationId,
        pendingArtboardFitId: nextFocused,
        editorArtboardLayouts: doc.editorArtboardLayouts || {},
        editorCamera: doc.editorCamera || { panX: 0, panY: 0, zoom: 1 },
        storyboardBoard: doc.storyboard ?? null,
        filePath,
        fileName,
        fileHandle,
        fileFingerprint,
        fileStamp,
        documentKey: filePath ? `file:${filePath}` : get().documentKey,
        isDirty: false,
        welcomeOpen: false,
      });
    } else {
      const pageId = `page-${Date.now().toString(36)}`;
      const singleNode = {
        id: pageId,
        type: "imageEditor",
        position: { x: 0, y: 0 },
        data: {
          label: doc.label || "Design 1",
          canvasType: vooData.kind || CANVAS_TYPE.DESIGN,
          editorDoc: promoteFixedPageToFrame(doc),
        },
      };
      set({
        nodes: [singleNode],
        editingNodeIds: [pageId],
        editingNodeId: pageId,
        editorArtboardLayouts: {
          [pageId]: { x: 0, y: 0, width: doc.width || DEFAULT_WIDTH, height: doc.height || DEFAULT_HEIGHT },
        },
        editorCamera: { panX: 0, panY: 0, zoom: 1 },
        editorPageCameras: {}, pendingArtboardFitId: pageId,
        storyboardBoard: doc.storyboard ?? null,
        filePath,
        fileName,
        fileHandle,
        fileFingerprint,
        fileStamp,
        documentKey: filePath ? `file:${filePath}` : get().documentKey,
        isDirty: false,
        welcomeOpen: false,
      });
    }
  },

  newVooProject: ({ label = "Design 1", width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT, canvasType = CANVAS_TYPE.DESIGN } = {}) => {
    get().beginDocument();
    const pageId = `page-${Date.now().toString(36)}-${++pageCounter}`;
    const pageDoc = promoteFixedPageToFrame(
      createDocument(width, height, "#171717", { canvasType, canvasId: pageId }),
    );
    const page = {
      id: pageId,
      type: "imageEditor",
      position: { x: 0, y: 0 },
      data: {
        label,
        canvasType,
        editorDoc: pageDoc,
      },
    };
    const fileName = label.endsWith(".voo") ? label : `${label}.voo`;
    try {
      const entry = addRecentFile({
        name: fileName,
        path: null,
        isDraft: true,
        category: guessCategory(fileName),
      });
      if (entry?.id) {
        const initialVoo = {
          format: VOO_FILE_FORMAT,
          version: VOO_FILE_VERSION,
          kind: "design",
          document: pageDoc,
          assets: {},
        };
        void saveDraftBytes(entry.id, encodeVooBinary(initialVoo), entry.name);
      }
    } catch {
      // non-critical fallback
    }
    set({
      editingNodeId: pageId,
      editingNodeIds: [pageId],
      editingGroupId: null,
      nodes: [page],
      editorCamera: { panX: 0, panY: 0, zoom: 1 },
      editorPageCameras: {}, pendingArtboardFitId: null,
      editorPageSession: get().editorPageSession + 1,
      editorArtboardLayouts: {
        [pageId]: { x: 0, y: 0, width, height },
      },
      filePath: null,
      fileHandle: null,
      fileFingerprint: null,
      fileStamp: null,
      fileName,
      isDirty: false,
      welcomeOpen: false,
    });
  },

  closeProject: () => get().closeDocument(get().activeDocumentId),

  closeImageEditor: () => {
    set({ welcomeOpen: true });
  },

  applyImageEdits: () => {
    set({ isDirty: false });
  },

  materializeEditorGeneratedOutput: async ({ result } = {}) => {
    // Capture the originating tab before the optional materializer is loaded.
    const initial = get();
    const context = {
      documentId: initial.activeDocumentId,
      session: initial.editorPageSession,
      sourceId: result?.sourceWorkflowNodeId,
      focusedId: initial.editingNodeId,
    };
    const valid = (state) => Boolean(context.documentId && context.sourceId &&
      context.focusedId === context.sourceId &&
      state.activeDocumentId === context.documentId &&
      state.editorPageSession === context.session &&
      state.editingNodeId === context.focusedId &&
      state.nodes.some(node => node.id === context.sourceId && node.type === "imageEditor"));
    if (!valid(initial)) throw new Error("Generated output source is not active");
    let invalidated = false;
    const unsubscribe = useDesignStore.subscribe(state => {
      if (!valid(state)) invalidated = true;
    });
    const assertCurrent = () => {
      if (invalidated || !valid(get())) throw new Error("Generated output source changed");
    };
    try {
      const { materializeGeneratedOutput } = await import("./materialize-generated-output.js");
      assertCurrent();
      return await materializeGeneratedOutput({ result, context, get, set, assertCurrent });
    } finally {
      unsubscribe();
    }
  },

  ...createEditorPanelActions(set),
  };
});

// Editor bridges point at live engines. Whenever the node set changes (page
// delete, undo/redo, tab switch, document load) drop bridges for pages that no
// longer exist, so agent targeting can never reach a disposed engine.
useDesignStore.subscribe((state, previous) => {
  if (state.nodes === previous.nodes) return;
  const liveNodeIds = new Set(state.nodes.map((node) => node.id));
  const staleIds = Object.keys(state.editorBridges).filter((id) => !liveNodeIds.has(id));
  if (!staleIds.length) return;
  const editorBridges = { ...state.editorBridges };
  for (const id of staleIds) delete editorBridges[id];
  useDesignStore.setState({ editorBridges });
});

export default useDesignStore;
