import { WORKSPACE_BACKGROUND } from "../editor/render_canvas_base.js";
import { canvasContextReturnTarget, isCanvasContextMenuTarget } from "../editor/canvas_context_target.js";
import { isFolderSelectionRow } from "../editor/layer_selection.js";
import { exportTargetName } from "../editor/export_filename.js";
import { patchForMultiResize } from "../editor/multi_selection_patch.js";
import { EDITOR_BETA_ENABLED } from "../editor-beta-features.js";
import {
  consumeImagePublication,
  settleImagePublication,
} from "../store/image-publication.js";
import PropTypes from "prop-types";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import EditorLayers from "./editor_layers.jsx";
import EditorStatusNotices from "./editor_status_notices.jsx";
import { useImportWarnings } from "./welcome_dashboard/welcome_import_notice.jsx";
import { aiProgressPct, aiProgressLabel as describeAiProgress } from "./editor_ai_progress.js";
import { getSelectedCanvasPageIds } from "./editor_canvas_selection.js";
import {
  calculateFitInsets,
  editorPanelLayout,
  editorPageFitInsets,
  editorPanelVisibility,
} from "./editor_panel_layout.js";
import PropertiesPanelShell from "./editor_properties/properties_panel_shell.jsx";
import { getWorkbench } from "./editor_workbench.js";
import {
  detachInstance,
  extractComponent,
} from "../editor/component_extract.js";
import { effectivePage } from "../editor/scene_model_geometry.js";
import {
  selectedExportBounds,
  selectedExportNodes,
} from "../editor/editor_export_selection.js";
import { alignNodes, distributeNodes } from "../editor/align_ops.js";
import EditorPage from "./editor_page.jsx";
import EditorContextualTaskBarSlot from "./editor_contextual_taskbar_slot.jsx";
import LoadingModal from "./loading_modal.jsx";
import EditorProperties from "./deferred_editor_properties.jsx";
import { usePresentationHistory } from "./presentation/use_presentation_history.js";
import { usePresentationEditor } from "./presentation/use_presentation_editor.js";
import PresentationPageMenu from "./presentation/presentation_page_menu.jsx";
const PresentationViewer = lazy(() => import("./presentation/presentation_viewer.jsx"));
const PresentationExportDialog = lazy(() => import("./presentation/presentation_export_dialog.jsx"));
import PresentationSlide from "./presentation/presentation_slide.jsx";
import { buildProjectVooFile } from "../store/project_io.js";
import { encodeVooBinary } from "../store/voo_binary.js";
import EditorToolbar, {
  EditorZoom,
  IMAGE_EDITING_TOOLS,
  RETOUCH_BRUSH_MODES,
  imageEditingAvailable,
  shapePaintEditingAvailable,
} from "./editor_toolbar.jsx";
import EditorRulers from "./editor_rulers.jsx";
import EditorComments from "./editor_comments.jsx";
import { readDocumentGuides } from "../editor/rulers_geometry.js";
import { normalizeComments } from "../comments/comment_model.js";
import EditorPieMenu from "./editor_pie_menu.jsx";
import DeferredEditorSurface from "./deferred_editor_surface.jsx";
const EditorContextMenu = lazy(() => import("./editor_context_menu.jsx"));
// Warm the menu chunk at editor boot: the first long-press must not wait on it.
void import("./editor_context_menu.jsx");
const EditorCommandPalette = lazy(() => import("./editor_command_palette.jsx"));
const EditorFindReplace = lazy(() => import("./editor_find_replace.jsx"));
const ShortcutReferenceModal = lazy(() => import("./shortcut_reference_modal.jsx"));
const SvgEditModal = lazy(() => import("./SvgEditModal.jsx"));
const EditorIconPickerModal = lazy(() => import("./editor_icon_picker_modal.jsx"));
const ImageTo3dModal = lazy(() => import("./image_to_3d_modal.jsx"));
const Model3dPreviewModal = lazy(() => import("./model3d_preview_modal.jsx"));
const PrototypeRunner = lazy(() => import("./editor_properties/prototype_runner.jsx"));
import { getMotionTimeline } from "../editor/scene-motion.js";
import { useDirectImageTo3d } from "./use_direct_image_to_3d.js";
import { DESIGN_SHORTCUT_GROUPS } from "../../shared/editor-shortcut-catalog.js";
import useIsNarrow from "../use_is_narrow.js";
import useIsCompactRail from "../use_is_compact_rail.js";
import { useEditorWidth } from "./editor_hooks/use_editor_width.js";
import "./editor_mobile_layout.css";
import { getSetting, setSetting } from "../../shared/settings.js";
import { loadEditorPanelLayout, saveEditorPanelLayout } from "./editor_panel_preferences.js";
import {
  TOOL,
  clampZoom,
} from "../editor/editor_constants.js";
import { marqueeItemForMode } from "../editor/tool_families.js";
import { requestOpenEffectPopover } from "./editor_properties/layer_effects_section.jsx";
import { executeEditorCommand } from "../editor/command_table.js";
import { useEditorShortcuts } from "../use_editor_shortcuts.js";
import { copyImageToClipboard } from "../download.js";
import { copySelectionAsPng } from "../editor/copy_selection_png.js";
import { EDITOR_MEDIA_ACCEPT } from "./editor_import_files.js";
import { useEditorDnd } from "./use_editor_dnd.js";
import { useI18n } from "../use_i18n.js";
import { useDesignStore } from "../../store/design_store.js";
import { useWorkspaceSkia } from "../use_skia_page.js";
import { useWorkspaceChrome } from "../use_workspace_chrome.js";
import { SpatialIndex } from "../editor/spatial_index.js";
import { requestCollabOriginal, sendCollabCursor } from "../collab/use_collab.js";
import RemoteCursors from "./remote_cursors.jsx";
import OfflineSessionNotice from "./offline_session_notice.jsx";
import RoomProjectNotice from "./room_project_notice.jsx";
import SharedDocumentLoading from "./shared_document_loading.jsx";
import { regionHost } from "../editor/doc_ops.js";
import {
  getCanvasType,
} from "../editor/canvas-composition-model.js";
import {
  clearInstanceCamera,
  getInstanceCamera,
  setInstanceCamera,
  setInstanceViewLocked,
} from "../editor/instance-view.js";
import { useEditorEngineRegistry } from "./editor_hooks/use_editor_engine_registry.js";
import { useEditorCanvasNavigation } from "./editor_hooks/use_editor_canvas_navigation.js";
import { useEditorFrameProperties } from "./editor_hooks/use_editor_frame_properties.js";
import { createEditorPropertyLibraries } from "./editor_hooks/editor_property_libraries.js";
import { useEditorComponentContext } from "./editor_hooks/use_editor_component_context.js";
import { useEditorMobilePanels } from "./editor_hooks/use_editor_mobile_panels.js";
import { useEditorMediaImport } from "./editor_hooks/use_editor_media_import.js";
import { useEditorFeedback } from "./editor_hooks/use_editor_feedback.js";
import { useEditorImageActions } from "./editor_hooks/use_editor_image_actions.js";
import { useEditorApply } from "./editor_hooks/use_editor_apply.js";
import { useCommentsHistorySwitch } from "./editor_hooks/use_comments_history_switch.js";
import { useEditorDocumentAids } from "./editor_hooks/use_editor_document_aids.js";
import { useEditorPaletteActions } from "./editor_hooks/use_editor_palette_actions.js";
import { useEditorCanvasGestures } from "./editor_hooks/use_editor_canvas_gestures.js";
import {
  CANVAS_DOT_GRID_IMAGE,
  resolveDotGridStep,
  useEditorSharedCamera,
} from "./editor_hooks/use_editor_shared_camera.js";
import { useCameraPanDelta } from "./editor_hooks/use_camera_pan_transform.js";
import { useEditorArtboardLayouts } from "./editor_hooks/use_editor_artboard_layouts.js";
import { useDraftAutosave } from "./editor_hooks/use_draft_autosave.js";
import { useDiskChangeWatch } from "./editor_hooks/use_disk_change_watch.js";
import { useEditorRaster } from "./editor_hooks/use_editor_raster.js";
import { useEditorLayerSplit } from "./editor_hooks/use_editor_layer_split.js";
import {
  starterAdjustment,
  starterEffect,
  adjustmentLabelKey,
} from "../editor/adjustment_catalog.js";
import { layoutCanvasSize } from "../layout_geometry.js";
import { isLocalMattingSupported } from "../editor/ai_capabilities.js";
import {
  FREE_PADDING,
  workspaceRenderDocument,
} from "./image_editor_helpers.js";
import EditorTooltip from "./editor_tooltip.jsx";

const EditorCanvasInstanceProperties = lazy(
  () => import("./editor_canvas_instance_properties.jsx"),
);
const EditorExportDialog = lazy(() => import("./editor_export_dialog.jsx"));
const EditorHistoryPanel = lazy(() => import("./editor_history_panel.jsx"));
const EditorMotionTimeline = lazy(() => import("./editor_motion_timeline.jsx"));

/**
 * Persisted view-aid keys. The pointer/snapping modules read the same keys
 * synchronously, so a toggle here changes the very next drag.
 */
const SNAP_TO_GRID_SETTING = "voo.editor.snapToGrid";
const GRID_SIZE_SETTING = "voo.editor.gridSize";

/**
 * Full-screen editor for one or more image assets.
 *
 * Figma-style navigation: each page fills its own stage and carries its own
 * zoom (pinch/⌘-wheel) and pan (scroll, Space drag), with the white page
 * floating on the dark stage. Document state lives in the per-page engines —
 * this component is layout, the shared panels, and the bridge back to the
 * workflow store. The panels act on whichever page is focused, so a single
 * picture behaves exactly as it always did.
 */

export default function ImageEditor({ agentVisible = false, visible = true }) {
  const { t } = useI18n();
  const narrowViewport = useIsNarrow();
  const compactRail = useIsCompactRail();
  const welcomeOpen = useDesignStore((state) => state.welcomeOpen);
  const documentDirty = useDesignStore((state) => state.isDirty);

  const nodeIds = useDesignStore((state) => state.editingNodeIds);
  const focusedId = useDesignStore((state) => state.editingNodeId);
  const pendingArtboardFitId = useDesignStore((state) => state.pendingArtboardFitId);
  const nodes = useDesignStore((state) => state.nodes);
  const presentationId = useDesignStore(
    (state) => state.editingPresentationId,
  );
  const presentationOwner = nodes.find((node) => node.id === presentationId);
  const rawFocusEditorPage = useDesignStore((state) => state.focusEditorPage);
  const addEditorPage = useDesignStore((state) => state.addEditorPage);
  const createComponentPage = useDesignStore(
    (state) => state.createComponentPage,
  );
  const openExistingEditorPage = useDesignStore(
    (state) => state.openExistingEditorPage,
  );
  const deleteEditorPage = useDesignStore((state) => state.deleteEditorPage);
  const duplicateEditorPage = useDesignStore(
    (state) => state.duplicateEditorPage,
  );
  const renameEditorPage = useDesignStore((state) => state.renameEditorPage);
  /** Group whose free-canvas view is remembered; null for hand multi-selects. */
  const editingGroupId = useDesignStore((state) => state.editingGroupId);
  const editorRememberCamera = useDesignStore(
    (state) => state.editorRememberCamera,
  );
  const getGroupCamera = useDesignStore((state) => state.getGroupCamera);
  const saveGroupCamera = useDesignStore((state) => state.saveGroupCamera);
  /** Accumulated HTML of a streaming layout generation, shown live. */
  const agentGenerating = useDesignStore((state) => state.agentGenerating);
  const streamingPreview = useDesignStore((state) => state.streamingPreview);
  const streamingPreviewNodeId = useDesignStore(
    (state) => state.streamingPreviewNodeId,
  );
  const closeImageEditor = useDesignStore((state) => state.closeImageEditor);
  const applyImageEdits = useDesignStore((state) => state.applyImageEdits);
  const materializeEditorGeneratedOutput = useDesignStore(
    (state) => state.materializeEditorGeneratedOutput,
  );
  // The selector returns a number; zustand compares primitives with Object.is already.
  const cameraZoom = useDesignStore((state) => state.editorCamera?.zoom ?? 1);
  const editorArtboardLayouts = useDesignStore(
    (state) => state.editorArtboardLayouts,
  );
  const setEditorCamera = useDesignStore((state) => state.setEditorCamera);
  const setEditorArtboardLayout = useDesignStore(
    (state) => state.setEditorArtboardLayout,
  );

  // Every frame lives on the shared free canvas, including the first one.
  // Adding or removing a frame must never switch camera or renderer modes.
  const multi = nodeIds.length > 0 || Boolean(presentationId);

  // Request originals only when the actual image IDs change, not on every
  // document update. The effect reads the same stable input it depends on.
  const originalImageIdsJson = JSON.stringify(nodeIds.map((id) =>
    nodes.find((node) => node.id === id)?.data?.imageId).filter(Boolean));
  useEffect(() => {
    const imageIds = JSON.parse(originalImageIdsJson);
    if (imageIds.length) requestCollabOriginal(imageIds);
  }, [originalImageIdsJson]);

  const [selectedInstanceChild, setSelectedInstanceChild] = useState(null);
  // Shared with the welcome page: one notice, one expiry.
  const importNotice = useImportWarnings();

  const { enginesRef, snapshotsRef, pendingCanvasSelectionRef, engineVersion,
    bump, openGuard, activeIds, handleEngine, handleBeforeDispose, handleVisibility } = useEditorEngineRegistry({
    nodeIds, nodes, focusedId, selectedInstanceChild,
  });
  const presentation = usePresentationEditor({
    ownerId: presentationId,
    focusedId,
    enginesRef,
    snapshotsRef,
  });
  const focusEditorPage = useCallback(
    (targetId, options) => {
      if (focusedId && targetId !== focusedId) {
        const prevEngine = enginesRef.current.get(focusedId)?.engine;
        // The toolbar is one global tool, like Figma's: a page focused by a
        // canvas press must answer the next pointer with that same tool, not
        // its own stale Select mode.
        const activeTool = prevEngine?.getTool?.();
        const nextEngine = targetId
          ? enginesRef.current.get(targetId)?.engine
          : null;
        prevEngine?.pause?.();
        if (
          nextEngine &&
          activeTool &&
          nextEngine.getTool?.() !== activeTool
        ) {
          nextEngine.setTool(activeTool);
        }
      }
      rawFocusEditorPage?.(targetId, options);
    },
    [focusedId, rawFocusEditorPage, enginesRef],
  );

  const freeStageRef = useRef(null);
  const workspaceCanvasRef = useRef(null);
  const workspaceChromeRef = useRef(null);
  const artboardLayerRef = useRef(null);
  const freeGridRef = useRef(null);
  const panGestureRef = useRef(null);
  const spaceRef = useRef(false);
  const [busy, setBusy] = useState(false);
  /** Whether this browser can run the matting model in-page. */
  const [localMattingSupported] = useState(() => isLocalMattingSupported());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [motionOpen, setMotionOpen] = useState(false);
  const [motionPlaying, setMotionPlaying] = useState(false);
  const [framePreviewId, setFramePreviewId] = useState(null);
  // Grid presentation is shared across the workspace; annotations belong to the focused page.
  const [snapToGrid, setSnapToGrid] = useState(() => getSetting(SNAP_TO_GRID_SETTING) === true);
  const lastGridSizeRef = useRef(Number(getSetting(GRID_SIZE_SETTING)) || 8);
  const [adjustingInstance, setAdjustingInstance] = useState(null);
  const [swapPanels, setSwapPanels] = useState(
    () => loadEditorPanelLayout().swapped,
  );
  // Tab hides both side panels so the canvas can fill the stage, as in Figma.
  const [panelsHidden, setPanelsHidden] = useState(false);
  // Hovering a side edge reveals the panels; leaving them hides them again
  // unless the button was clicked (keyboard/touch keeps them pinned).
  const [hoverRevealedPanels, setHoverRevealedPanels] = useState(false);
  const panelHoverTimerRef = useRef(null);
  const togglePanels = useCallback(
    () => setPanelsHidden((hidden) => !hidden),
    [],
  );
  const revealPanelsOnHover = useCallback(() => {
    if (panelHoverTimerRef.current) {
      clearTimeout(panelHoverTimerRef.current);
      panelHoverTimerRef.current = null;
    }
    setHoverRevealedPanels(true);
    setPanelsHidden(false);
  }, []);
  const keepHoveredPanels = useCallback(() => {
    if (panelHoverTimerRef.current) {
      clearTimeout(panelHoverTimerRef.current);
      panelHoverTimerRef.current = null;
    }
  }, []);
  const scheduleHideHoveredPanels = useCallback(() => {
    if (!hoverRevealedPanels) return;
    keepHoveredPanels();
    // A short delay bridges the gap between the edge strip and the panel.
    panelHoverTimerRef.current = setTimeout(() => {
      panelHoverTimerRef.current = null;
      setHoverRevealedPanels(false);
      setPanelsHidden(true);
    }, 260);
  }, [hoverRevealedPanels, keepHoveredPanels]);
  useEffect(
    () => () => {
      if (panelHoverTimerRef.current) clearTimeout(panelHoverTimerRef.current);
    },
    [],
  );
  const { editorWidth, editorRootRef } = useEditorWidth();
  // Docked assistants reduce the canvas independently of the window viewport.
  // Two layout modes only: PC/tablet (> 768px) and mobile (<= 768px).
  const isNarrow = narrowViewport;
  const [exitPrompt, setExitPrompt] = useState(false);
  /** Right-click menu position, or null when closed. */
  const [contextMenu, setContextMenu] = useState(null);
  /** Pending touch long-press that opens the same canvas menu. */
  const canvasLongPressRef = useRef(null);
  /** Press-and-hold "compare with original" preview state. */
  const [comparing, setComparing] = useState(false);
  /** Export popover state: open flag, chosen format and quality. */
  const [exportOpen, setExportOpen] = useState(false);
  /** Non-fatal import skips, announced by the open path. */
  const [exportProgress, setExportProgress] = useState(null);
  const renderInstanceAbortRef = useRef(null);
  const [exportFormat, setExportFormat] = useState("png");
  const [exportQuality, setExportQuality] = useState(0.92);
  const [exportAudioTrack, setExportAudioTrack] = useState(0);
  const [exportScale, setExportScale] = useState(1);
  const [exportRange, setExportRange] = useState("frame");
  /** Cheatsheet sheet state. */
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [imageTo3dOpen, setImageTo3dOpen] = useState(false);
  const [model3dPreviewTarget, setModel3dPreviewTarget] = useState(null);
  useEffect(() => {
    const onOpenImageTo3d = () => setImageTo3dOpen(true);
    const onOpenModel3dPreview = (event) => {
      if (event?.detail?.assetId) setModel3dPreviewTarget(event.detail);
    };
    const onToggleMotionTimeline = () => setMotionOpen((current) => !current);
    const onToggleMotionPlay = () => setMotionPlaying((current) => !current);
    const onOpenFramePreview = (event) => {
      const targetId = event?.detail?.nodeId ?? null;
      if (targetId) setFramePreviewId(targetId);
    };
    window.addEventListener("voo:open-image-to-3d", onOpenImageTo3d);
    window.addEventListener("voo:open-model3d-preview", onOpenModel3dPreview);
    window.addEventListener("voo:toggle-motion-timeline", onToggleMotionTimeline);
    window.addEventListener("voo:toggle-motion-play", onToggleMotionPlay);
    window.addEventListener("voo:open-frame-preview", onOpenFramePreview);
    return () => {
      window.removeEventListener("voo:open-image-to-3d", onOpenImageTo3d);
      window.removeEventListener("voo:open-model3d-preview", onOpenModel3dPreview);
      window.removeEventListener("voo:toggle-motion-timeline", onToggleMotionTimeline);
      window.removeEventListener("voo:toggle-motion-play", onToggleMotionPlay);
      window.removeEventListener("voo:open-frame-preview", onOpenFramePreview);
    };
  }, []);
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("voo:motion-timeline-state", {
        detail: { open: motionOpen, playing: motionPlaying },
      }),
    );
  }, [motionOpen, motionPlaying]);
  /** SVG Code Edit modal state. */
  const [svgEditModal, setSvgEditModal] = useState({
    isOpen: false,
    node: null,
    svgString: "",
  });
  /** Pie Menu state: active family and screen coordinates { family, position: { x, y } } */
  const [pieMenu, setPieMenu] = useState(null);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const engine = enginesRef.current.get(focusedId)?.engine ?? null;

  const cancelCanvasLongPress = useCallback(() => {
    if (canvasLongPressRef.current?.timer) window.clearTimeout(canvasLongPressRef.current.timer);
    canvasLongPressRef.current = null;
  }, []);
  useEffect(() => () => cancelCanvasLongPress(), [cancelCanvasLongPress]);

  const contextMenuReturnFocusRef = useRef(null);
  const openCanvasContextMenu = useCallback((clientX, clientY, { fromLongPress = false } = {}) => {
    if (!contextMenuReturnFocusRef.current) {
      // Return to whatever was focused inside the canvas, or to the canvas
      // itself - not to an unrelated toolbar button that happened to hold
      // focus before the long-press.
      const canvas = document.querySelector('[data-testid="editor-pages"]');
      contextMenuReturnFocusRef.current = canvasContextReturnTarget(
        document.activeElement,
        canvas,
        document.body,
      );
    }
    const point = engine?.toDocPoint(clientX, clientY);
    if (point) {
      const hit = engine.nodeAtPoint(point);
      if (hit && !engine.getSelectedIds().includes(hit.id)) {
        engine.select(hit.id);
      }
    }
    // The menu restores focus to its invoker on Escape. Use the resolved
    // canvas target: the raw activeElement can be <body>, which would drop
    // keyboard focus out of the editor when the menu closes.
    setContextMenu({
      x: clientX,
      y: clientY,
      invoker: contextMenuReturnFocusRef.current,
      // Lifting the finger after a long press synthesises a click at the same
      // point, which would now land on the menu that just opened under it.
      suppressInitialClick: fromLongPress,
    });
  }, [engine]);
  const closeCanvasContextMenu = useCallback((fromKeyboard = false) => {
    setContextMenu(null);
    const target = contextMenuReturnFocusRef.current;
    contextMenuReturnFocusRef.current = null;
    if (!fromKeyboard || !target) return;
    // Restore after the menu unmounts so removing the focused subtree cannot
    // pull focus back to the body.
    requestAnimationFrame(() => {
      if (target.isConnected) target.focus({ preventScroll: true });
    });
  }, []);

  // Touch has no right-click: hold one finger on the canvas to open the same
  // menu. Movement, a second finger or lifting early cancels it.
  const beginCanvasLongPress = useCallback((event) => {
    cancelCanvasLongPress();
    if (event.pointerType === "mouse" || event.button !== 0 || event.isPrimary === false) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest('[data-testid="editor-pages"]')) return;
    if (target.closest('button, input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')) return;
    const { pointerId, clientX, clientY } = event;
    const timer = window.setTimeout(() => {
      canvasLongPressRef.current = null;
      openCanvasContextMenu(clientX, clientY, { fromLongPress: true });
      navigator.vibrate?.(10);
    }, 500);
    canvasLongPressRef.current = { pointerId, startX: clientX, startY: clientY, timer };
  }, [cancelCanvasLongPress, openCanvasContextMenu]);

  const trackCanvasLongPress = useCallback((event) => {
    const press = canvasLongPressRef.current;
    if (!press) return;
    if (event.pointerId !== press.pointerId ||
      Math.hypot(event.clientX - press.startX, event.clientY - press.startY) > 10) {
      cancelCanvasLongPress();
    }
  }, [cancelCanvasLongPress]);


  /** The focused page's engine — the only document guides live in. */
  const focusedPageEngine = useCallback(
    () => enginesRef.current.get(focusedId)?.engine ?? null,
    [focusedId],
  );

  const {
    showRulers, toggleRulers, showGuides, toggleGuides,
    selectedGuideId, setSelectedGuideId,
    handleCreateGuide, handleMoveGuide, handleRemoveGuide, handleClearGuides,
    commentsOpen, setCommentsOpen, commentMode, closeComments,
    toggleCommentsPanel, toggleCommentMode,
    handleCreateComment, handleReplyComment, handleResolveComment, handleDeleteComment,
    findReplaceOpen, openFindReplace, closeFindReplace, focusFindMatch, applyFindReplaceDoc,
  } = useEditorDocumentAids({ focusedPageEngine, bump });
  const switchHistory = useCommentsHistorySwitch({ commentsOpen, closeComments, setHistoryOpen });

  const beginInstanceCameraAdjustment = (instanceId) => {
    if (!EDITOR_BETA_ENABLED) return;
    const node = engine
      ?.getDocument()
      ?.nodes.find((item) => item.id === instanceId);
    if (!node || node.instance?.overrides?.viewLocked === true) return;
    setAdjustingInstance({
      instanceId,
      canvasId: focusedId,
      baseline: getInstanceCamera(node.instance),
    });
  };
  const finishInstanceCameraAdjustment = useCallback(
    (cancel = false) => {
      if (!adjustingInstance) return;
      const targetEngine = enginesRef.current.get(
        adjustingInstance.canvasId,
      )?.engine;
      const node = targetEngine
        ?.getDocument()
        ?.nodes.find((item) => item.id === adjustingInstance.instanceId);
      if (cancel && node) {
        let instance = clearInstanceCamera(node.instance);
        if (adjustingInstance.baseline)
          instance = setInstanceCamera(instance, adjustingInstance.baseline);
        targetEngine.updateNode(node.id, { instance }, { commit: false });
      } else if (!cancel) {
        targetEngine?.commit("editor.history.entry.layer");
      }
      setAdjustingInstance(null);
    },
    [adjustingInstance],
  );
  useEffect(() => {
    if (!adjustingInstance || adjustingInstance.canvasId === focusedId) return;
    enginesRef.current
      .get(adjustingInstance.canvasId)
      ?.engine?.commit("editor.history.entry.layer");
    setAdjustingInstance(null);
  }, [adjustingInstance, focusedId]);
  useEffect(() => {
    if (!adjustingInstance) return undefined;
    const finishOutside = (event) => {
      if (event.button !== 0) return;
      const selector = `[data-instance-id="${adjustingInstance.instanceId}"]`;
      if (event.target.closest?.(selector)) return;
      const instanceBox = document
        .querySelector(
          `[data-testid="editor-canvas-instance"][data-instance-id="${adjustingInstance.instanceId}"]`,
        )
        ?.getBoundingClientRect();
      if (
        instanceBox &&
        event.clientX >= instanceBox.left &&
        event.clientX <= instanceBox.right &&
        event.clientY >= instanceBox.top &&
        event.clientY <= instanceBox.bottom
      )
        return;
      event.stopPropagation();
      finishInstanceCameraAdjustment(false);
    };
    const finishFromKey = (event) => {
      if (event.key !== "Escape" && event.key !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
      finishInstanceCameraAdjustment(event.key === "Escape");
    };
    document.addEventListener("click", finishOutside, true);
    document.addEventListener("keydown", finishFromKey, true);
    return () => {
      document.removeEventListener("click", finishOutside, true);
      document.removeEventListener("keydown", finishFromKey, true);
    };
  }, [adjustingInstance, finishInstanceCameraAdjustment]);
  const aiRepairDownload = engine?.getAiRepairDownload?.() ?? null;
  const doc = engine?.getDocument() ?? null;
  useEffect(() => {
    if (!engine || motionOpen) return undefined;
    if (!motionPlaying) {
      engine.setMotionPreviewTime?.(null);
      return undefined;
    }
    const { duration, loop } = getMotionTimeline(engine.getDocument?.());
    let frame = 0;
    let started;
    const start = engine.getMotionPreviewTime?.() ?? 0;
    const tick = (now) => {
      started ??= now;
      const elapsed = start + (now - started) / 1000;
      const next = loop ? elapsed % duration : Math.min(elapsed, duration);
      engine.setMotionPreviewTime?.(next);
      if (!loop && next >= duration) setMotionPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, motionOpen, motionPlaying]);
  const canvasType = doc ? getCanvasType(doc) : "design";
  const workbench = getWorkbench(EDITOR_BETA_ENABLED ? canvasType : "design");
  const hasDoc = Boolean(doc);
  const tool = engine?.getTool() ?? TOOL.SELECT;
  // Pixel tools leave the toolbar when the selection is not a picture, so
  // they must not stay armed, and the brush returns to the mode that can
  // create a layer.
  useEffect(() => {
    if (!engine) return;
    const selected = engine.getSelected?.();
    const selectedNodes = engine.getSelectedNodes?.();
    const raster = imageEditingAvailable(selected, selectedNodes);
    const shapePaint = shapePaintEditingAvailable(selected, selectedNodes);
    if (!raster && !shapePaint && IMAGE_EDITING_TOOLS.has(tool)) engine.setTool(TOOL.SELECT);
    if (!raster && !shapePaint && RETOUCH_BRUSH_MODES.has(engine.getBrushMode?.())) {
      engine.setBrushMode("normal");
    }
  }, [engine, engineVersion, tool]);
  const color = engine?.getColor() ?? null;
  const zoom = engine?.getZoom() ?? 1;
  const grid = engine?.getGrid?.() ?? null;
  const snappingEnabled = engine?.getSnappingEnabled?.() !== false;
  const toggleSnapping = useCallback(() => {
    if (multi) {
      for (const entry of enginesRef.current.values()) {
        entry.engine?.toggleSnapping?.();
      }
    } else {
      engine?.toggleSnapping?.();
    }
    bump();
  }, [engine, multi]);
  /**
   * Turning snapping on also surfaces the grid overlay: snapping to an
   * invisible grid reads as a bug, and the overlay is the only thing that
   * tells the user which lines the drag is obeying. Turning it off leaves the
   * overlay alone.
   */
  const toggleSnapToGrid = useCallback(() => {
    setSnapToGrid((previous) => {
      const next = !previous;
      void setSetting(SNAP_TO_GRID_SETTING, next);
      if (next) {
        const configuredSize = Number(getSetting(GRID_SIZE_SETTING)) || lastGridSizeRef.current || 8;
        const nextGrid = grid
          ? { ...grid, enabled: true, size: grid.size || configuredSize }
          : { enabled: true, size: configuredSize };
        if (multi) {
          for (const entry of enginesRef.current.values()) {
            entry.engine?.setGrid?.(nextGrid);
          }
        } else {
          engine?.setGrid?.(nextGrid);
        }
        bump();
      }
      return next;
    });
  }, [bump, engine, grid, multi]);
  const selected = engine?.getSelected() ?? null;
  const mediaErrors = engine?.getMediaErrors?.() ?? null;
  const rawMediaError = selected
    ? (engine?.getMediaError?.(selected.id) ??
      (mediaErrors instanceof Map
        ? mediaErrors.get(selected.id)
        : mediaErrors?.[selected.id]))
    : null;
  const mediaError = rawMediaError ? t("editor.media.loadFailed") : null;
  const otherMediaError = !mediaError
    ? Object.values(mediaErrors ?? {}).find(Boolean)
    : null;
  const otherMediaErrorText = otherMediaError
    ? t("editor.media.loadFailed")
    : null;
  const selectedGroup = engine?.getSelectedGroup?.() ?? null;
  /**
   * Auto Mask is supported in all modes.
   */
  const autoMaskSupported = true;
  const selectedIds = engine?.getSelectedIds() ?? [];
  // Cursor readout updates the DOM directly: a React state write per pointer
  // move would re-render the whole editor.
  const cursorReadoutRef = useRef(null);
  const cursorFrameRef = useRef(0);
  const updateCursorReadout = useCallback(
    (event) => {
      if (cursorFrameRef.current) return;
      const { clientX, clientY } = event;
      cursorFrameRef.current = requestAnimationFrame(() => {
        cursorFrameRef.current = 0;
        const live = enginesRef.current.get(focusedId)?.engine ?? engine;
        const point = live?.toDocPoint?.(clientX, clientY);
        if (!cursorReadoutRef.current) return;
        cursorReadoutRef.current.textContent =
          point && Number.isFinite(point.x) && Number.isFinite(point.y)
            ? `${Math.round(point.x)}, ${Math.round(point.y)}`
            : "–";
      });
    },
    [engine, enginesRef, focusedId],
  );
  const canCombineSelection = engine?.canCombineSelection() ?? false;
  const backgroundSelected = engine?.isBackgroundSelected() ?? false;
  const isolationGroupId = engine?.getIsolationGroupId() ?? null;
  const maskEdit = engine?.getMaskEdit() ?? null;
  const lasso = engine?.getLasso() ?? null;
  /** A finished Object Selection / Remove scribble the model has yet to see. */
  const pendingObjectStroke = engine?.getPendingObjectStroke?.() ?? null;
  const presentationHistory = usePresentationHistory(
    presentationId,
    engine,
    nodeIds,
  );
  const { canUndo, canRedo } = presentationHistory;
  const {
    mobileLayersExpanded, mobilePropertiesExpanded, setMobileLayersExpanded,
    setMobilePropertiesExpanded, mobileCanvasGestures,
    onMobilePanelPointerDownCapture, onMobilePanelPointerMoveCapture,
    onMobilePanelPointerUpCapture, onMobilePanelPointerCancelCapture,
    onMobilePanelClickCapture,
  } = useEditorMobilePanels({
    isNarrow, engine, multi, setEditorCamera, freeStageRef, editorRootRef,
    panGestureRef, spaceRef, undo: presentationHistory.undo, redo: presentationHistory.redo,
  });
  const toggleMobileLayersExpanded = useCallback(() => {
    setMobileLayersExpanded((value) => {
      const next = !value;
      if (next) setMobilePropertiesExpanded(false);
      return next;
    });
  }, [setMobileLayersExpanded, setMobilePropertiesExpanded]);
  const toggleMobilePropertiesExpanded = useCallback(() => {
    setMobilePropertiesExpanded((value) => {
      const next = !value;
      if (next) setMobileLayersExpanded(false);
      return next;
    });
  }, [setMobileLayersExpanded, setMobilePropertiesExpanded]);
  /** The selected (blue) Puppet Warp pin, read straight from the engine. */
  const puppetPinId = engine?.getSelectedPuppetPin?.() ?? null;
  const puppetRotation = puppetPinId
    ? (engine?.getPuppetPinRotation?.(puppetPinId) ?? 0)
    : 0;

  // The workspace ground is project state; frame paint belongs to each document.
  const canvasBackgroundColor =
    useDesignStore((state) => state.canvasBackgroundColor) ?? WORKSPACE_BACKGROUND;
  const layers = doc ? doc.nodes : [];
  const setCanvasBackgroundColor = useDesignStore(
    (state) => state.setCanvasBackgroundColor,
  );
  const [canvasBackgroundSelected, setCanvasBackgroundSelected] = useState(false);

  useEffect(() => {
    if (selected || selectedIds.length > 0 || selectedGroup) {
      setCanvasBackgroundSelected(false);
    }
  }, [selected, selectedIds.length, selectedGroup]);

  const isFrameSelected = Boolean(
    !doc?.isCanvasRoot &&
    focusedId &&
    !selected &&
    !selectedGroup &&
    !canvasBackgroundSelected,
  );

  const { freeLayouts, layoutById, readySignature, positionSignature } = useEditorArtboardLayouts({
    multi, nodeIds, nodes, enginesRef, editorArtboardLayouts, presentationId,
    presentationWidth: presentationOwner?.data.presentation.width,
    presentationHeight: presentationOwner?.data.presentation.height,
  });

  const frameLayout = layoutById.get(focusedId) ?? {
    x: FREE_PADDING,
    y: FREE_PADDING,
    width: doc?.width ?? 1024,
    height: doc?.height ?? 1024,
  };

  const { frameObject, applyPageResize, handleMutateFrame } = useEditorFrameProperties({
    engine, doc, focusedId, isFrameSelected, frameLayout, layoutById,
    setEditorArtboardLayout, multi,
  });

  const propertyObject =
    selectedGroup ?? selected ?? (isFrameSelected ? frameObject : null);
  const parentNode = propertyObject?.parentId
    ? layers.find((node) => node.id === propertyObject.parentId) ?? null
    : null;
  const parentLayout = parentNode?.autoLayout ?? null;
  const parentIsFrame = Boolean(
    parentNode?.isFrame || parentNode?.kind === "frame",
  );
  const { colorVariableActions, styleActions } = createEditorPropertyLibraries({
    engine, doc, propertyObject, t,
  });
  const activeIndex = selected
    ? layers.findIndex((layer) => layer.id === selected.id)
    : -1;

  const pageTitle = useCallback(
    (nodeId = focusedId, index = 0) => {
      const targetId = nodeId || focusedId;
      const node = nodes.find((candidate) => candidate.id === targetId);
      return (
        node?.data?.label ||
        node?.data?.title ||
        `${t("editor.pages.page")} ${index + 1}`
      );
    },
    [nodes, focusedId, t],
  );
  const { resolveCanvas, nestedEngine, nestedDoc, nestedNode, instanceSources, instanceCounts, usesOfPage, canvasPages } = useEditorComponentContext({
    doc, nodes, nodeIds, focusedId, selected, selectedInstanceChild,
    setSelectedInstanceChild, enginesRef, snapshotsRef, pageTitle,
  });
  const selectedCanvasIds = getSelectedCanvasPageIds(
    nodeIds,
    enginesRef.current,
    { focusedCanvasId: focusedId, selectedInstanceChild },
  );
  const panelLayout = editorPanelLayout({
    stageWidth: editorWidth,
    swapped: swapPanels,
  });
  const panelsVisible = !panelsHidden;
  const historyPanelOpen = historyOpen && panelsVisible;
  const propertiesOpen = panelsVisible && (commentsOpen || Boolean(
    !historyPanelOpen &&
    (workbench.inspectorAlwaysOpen ||
      selected ||
      nestedNode ||
      selectedGroup ||
      backgroundSelected ||
      canvasBackgroundSelected ||
      selectedCanvasIds.length > 0 ||
      (tool &&
        tool !== TOOL.SELECT &&
        tool !== "perspective" &&
        tool !== "distort")),
  ));
  // Use the same rendered-panel rule for Fit and for the panel render sites.
  const { singlePanelColumn, layersPanelShown: layersPanelVisible } = editorPanelVisibility({
    multi,
    wide: panelLayout.wide,
    wideLayersRail: workbench.wideLayersRail,
    sceneInspector: workbench.sceneInspector,
    editorWidth,
    propertiesOpen,
    historyOpen: historyPanelOpen,
    compactRail,
  });
  const layersPanelShown = layersPanelVisible && panelsVisible;
  /** What a page's fit keeps clear, read by the engine at fit time. */
  const getFitInsets = useCallback(
    (stageWidth) =>
      editorPageFitInsets({
        stageWidth,
        swapped: swapPanels,
        panelWide: panelLayout.wide,
        compactRail,
        commentsOpen,
        layersPanelShown,
        propertiesOpen,
        historyOpen: historyPanelOpen,
        motionOpen,
      }),
    [
      swapPanels,
      panelLayout.wide,
      compactRail,
      commentsOpen,
      layersPanelShown,
      propertiesOpen,
      historyPanelOpen,
      motionOpen,
    ],
  );
  const { returnCanvasId, navigationError, pendingNavigationRef,
    handleSelectCanvasLayer, handleFocusCanvas, openCanvasSource,
    returnToCanvasInstance, selectInstanceChild } = useEditorCanvasNavigation({
    focusedId, nodeIds, nodes, multi, engine, enginesRef, pendingCanvasSelectionRef,
    focusEditorPage, openExistingEditorPage, handleBeforeDispose,
    setSelectedInstanceChild, setCanvasBackgroundSelected,
  });
  useEffect(() => {
    // A pie opened in Design must not survive into the 3D surface, where its
    // overlay is not mounted to catch the keyup that would close it.
    if (!workbench.pieMenu) setPieMenu(null);
  }, [workbench]);
  /** Bitmap access for thumbnails and preset swatches; stable across renders. */
  const getNodeBitmap = useCallback(
    (node) => engine?.getNodeBitmap(node) ?? null,
    [engine],
  );
  /** Mask bitmap access for layer mask preview; stable across renders. */
  const getNodeMask = useCallback(
    (node) => engine?.getNodeMask(node) ?? null,
    [engine],
  );
  const openImageTo3dSettings = useCallback(() => setImageTo3dOpen(true), []);
  const {
    runDirectImageTo3d,
    imageTo3dBusy,
    imageTo3dProgress,
    cancelDirectImageTo3d,
  } = useDirectImageTo3d({
    engine,
    selected,
    getBitmap: getNodeBitmap,
    onOpenSettingsModal: openImageTo3dSettings,
  });

  const handleOpenSvgEdit = useCallback(
    (targetNode = null) => {
      const node = targetNode || selected || engine?.getSelected?.();
      if (!node) return;
      const svg =
        engine?.getNodeSvg?.(node.id) || engine?.getSelectedSvg?.() || "";
      setSvgEditModal({
        isOpen: true,
        node,
        svgString: svg,
      });
    },
    [engine, selected],
  );

  const handleApplySvgEdit = useCallback(
    async (newSvg) => {
      const targetNode = svgEditModal.node;
      if (!targetNode || !engine?.updateNodeFromSvg) return;
      try {
        await engine.updateNodeFromSvg(targetNode.id, newSvg);
      } catch (err) {
        console.error("Failed to apply SVG edit:", err);
      }
    },
    [engine, svgEditModal.node],
  );

  useEffect(() => {
    const handleOpen = () => setIconPickerOpen(true);
    window.addEventListener("voo:open-icon-picker", handleOpen);
    return () => window.removeEventListener("voo:open-icon-picker", handleOpen);
  }, []);

  const handleSelectIcon = useCallback(
    async (iconName) => {
      const vp = engine?.getViewport?.();
      let x = 100;
      let y = 100;
      if (vp && Number.isFinite(vp.zoom) && vp.zoom > 0) {
        x = Math.round((window.innerWidth / 2 - vp.panX) / vp.zoom);
        y = Math.round((window.innerHeight / 2 - vp.panY) / vp.zoom);
      }
      const { createIcon } = await import("../agent/canvas_tools_assets.js");
      await createIcon({ icon: iconName, x, y, size: 32 }, { editor: engine });
    },
    [engine],
  );

  const workspaceDocs = useMemo(() => {
    if (!multi || nodeIds.length === 0) return [];
    return nodeIds
      .map((id) => {
        const liveEngine = enginesRef.current.get(id)?.engine;
        const liveDoc = liveEngine?.getDocument?.();
        if (liveDoc) return workspaceRenderDocument(liveDoc, id);
        const canvasDoc = nodes.find((n) => n.id === id)?.data?.editorDoc ??
          nodes.find((n) => n.id === id)?.data?.canvasDoc;
        if (canvasDoc) return workspaceRenderDocument(canvasDoc, id);
        const rawNode = nodes.find((n) => n.id === id);
        if (rawNode) {
          return {
            id,
            title: rawNode.data?.label || rawNode.name || "Artboard",
            width: rawNode.width || 1024,
            height: rawNode.height || 1024,
            nodes: rawNode.data?.nodes || [],
            backgroundColor: rawNode.data?.backgroundColor || "#ffffff",
          };
        }
        return null;
      })
      .filter(Boolean);
  }, [multi, nodeIds, nodes, engineVersion]);

  const workspaceSpatialIndex = useMemo(() => {
    if (!workspaceDocs.length) return null;
    const index = new SpatialIndex();
    for (const doc of workspaceDocs) {
      const docId = doc.id || doc.canvasId;
      const layout = (docId ? layoutById.get(docId) : null) ?? {
        x: FREE_PADDING,
        y: FREE_PADDING,
      };
      const offsetX = layout.x ?? 0;
      const offsetY = layout.y ?? 0;
      if (!doc.isCanvasRoot) index.insert({
        id: `frame-${docId}`,
        minX: offsetX,
        minY: offsetY,
        maxX: offsetX + (doc.width || 1024),
        maxY: offsetY + (doc.height || 1024),
        isFrame: true,
        docId: docId,
      });
      for (const node of doc.nodes || []) {
        if (!node) continue;
        const nx = (node.x ?? 0) + offsetX;
        const ny = (node.y ?? 0) + offsetY;
        const nw = node.width ?? 0;
        const nh = node.height ?? 0;
        index.insert({
          id: node.id,
          minX: nx,
          minY: ny,
          maxX: nx + nw,
          maxY: ny + nh,
          node,
          docId: docId,
        });
      }
    }
    return index;
  }, [workspaceDocs, layoutById]);

  useWorkspaceChrome({
    enabled: multi,
    canvasRef: workspaceChromeRef,
    stageRef: freeStageRef,
    engine,
    layout: frameLayout,
  });

  const { status: workspaceRendererStatus } = useWorkspaceSkia({
    enabled: multi,
    canvasRef: workspaceCanvasRef,
    stageRef: freeStageRef,
    docs: workspaceDocs,
    liveEngine: engine,
    livePageId: focusedId,
    backgroundColor: canvasBackgroundColor,
    layouts: layoutById,
    subscribeCamera: true,
    revision: `${positionSignature}|${engineVersion}`,
    spatialIndex: workspaceSpatialIndex,
    resolveImageUrl: useCallback((node) => {
      if (!node) return null;
      for (const entry of enginesRef.current.values()) {
        const bmp = entry?.engine?.getNodeBitmap?.(node);
        if (bmp?.src) return bmp.src;
        const png = entry?.engine?.exportNodePng?.(node.id);
        if (png) return png;
      }
      return node?.dataUrl || node?.url || node?.src || node?.fill || null;
    }, []),
  });

  /** Generated images open as separate candidate pages, preserving the source. */
  const handleGroupGeneratedOutput = useCallback(
    async (result) => {
      const output = await materializeEditorGeneratedOutput({ result });
      if (output?.candidateNodeId) {
        openExistingEditorPage(output.candidateNodeId);
      }
      return output;
    },
    [materializeEditorGeneratedOutput, openExistingEditorPage],
  );

  // AI raster actions (background removal, lasso, object select/remove, region
  // cutout, AI repaint) and their busy/error/progress flags live in their own
  // hook (plan-design-editor-fixes A5-2). It must run before useEditorApply,
  // which reads maskBusy to refuse an apply mid-matting.
  const {
    removeBackground,
    upscaleImage,
    upscaleBusy,
    upscaleProgress,
    retouchImage,
    retouchBusy,
    retouchError,
    retouchErrorSeq,
    runLasso,
    runLassoCutout,
    runRegionCutout,
    runRepaint,
    runOutpaint,
    runSelectionRepaint,
    selectSubject,
    maskBusy,
    maskError,
    maskProgress,
    lassoBusy,
    repaintBusy,
    repaintStatus,
    selectionRepaintBusy,
    mattingDownload,
    downloadMattingModel,
    cancelMattingModelDownload,
    cancelAiGeneration,
  } = useEditorRaster({
    engine,
    selected,
    lasso,
    pendingObjectStroke,
    sourceWorkflowNodeId: focusedId,
    onMaterializeGeneratedOutput: handleGroupGeneratedOutput,
  });

  const {
    splitLayers,
    splitLayersBusy,
    splitLayersError,
    clearSplitLayersError,
  } = useEditorLayerSplit({
    engine,
    selected,
  });

  const {
    applyError, setApplyError, regionHint, regionHintFading, regionHintTone,
    persistQuota, setPersistQuota, savedNotice, setSavedNotice,
    imageActionError, setImageActionError, aiErrorText, setAiErrorText,
    exportNotice, setExportNotice,
  } = useEditorFeedback({
    engine, t, splitLayersError, clearSplitLayersError, maskError, retouchError, retouchErrorSeq,
  });

  // Test-only notification injection, enabled only by ?voo-test=1.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const testSearch = window.location?.search || "";
    if (!testSearch.includes("voo-test=1") && !testSearch.includes("harness=1")) return undefined;
    window.__vooTestNotify = {
      exportNotice: (value = true) => setExportNotice(value),
      imageActionError: (value = null) => setImageActionError(value),
      aiErrorText: (value = null) => setAiErrorText(value),
    };
    return () => { delete window.__vooTestNotify; };
  }, [setExportNotice, setImageActionError, setAiErrorText]);

  // Save/export/exit actions (apply, .voo save, export, close) live in their
  // own hook (plan-design-editor-fixes A5); dirtyIds is shared with the exit
  // dialog below.
  const {
    apply,
    saveVooDocument,
    openVooDocument,
    newVooDocument,
    handleSaveAndExit,
    exportImage,
    exportProjectFormat,
    cancelExport,
    dirtyIds,
  } = useEditorApply({
      enginesRef,
      snapshotsRef,
      nodeIds,
      applyImageEdits,
      closeImageEditor,
      streamingPreview,
      engine,
      pageTitle,
      busy,
      maskBusy,
      exitPrompt,
      exportFormat,
      exportQuality,
      exportScale,
      exportRange,
      selectedIds,
      setBusy,
      setApplyError,
      setSavedNotice,
      setExitPrompt,
      setExportOpen,
      setExportProgress,
      setExportFormat,
      setExportRange,
      setHistoryOpen: switchHistory,
      resolveCanvas,
      onExportWarnings: (warnings) => setExportNotice(warnings || true),
    });

  // Unsaved documents keep a local draft copy so Recents can reopen them.
  useDraftAutosave({ enginesRef, snapshotsRef, revision: `${engineVersion}|${canvasBackgroundColor}` });
  useDiskChangeWatch();

  /**
   * Tool selection. Shape tools stay armed across draws — a row of
   * rectangles draws without re-picking the tool; text drops back to Select
   * once its box is placed, since the box opens for typing straight away.
   * Everything else arms a mode the user can escape with V.
   */
  const runTool = useCallback(
    (next) => {
      let targetEngine = engine;
      if (!focusedId && nodeIds?.length > 0) {
        const primaryId = nodeIds[0];
        focusEditorPage(primaryId);
        targetEngine = enginesRef.current.get(primaryId)?.engine ?? null;
      } else if (focusedId && !targetEngine) {
        targetEngine = enginesRef.current.get(focusedId)?.engine ?? null;
      }
      if (!targetEngine) return;
      const selected = targetEngine.getSelected?.();
      const selectedNodes = targetEngine.getSelectedNodes?.();
      const raster = imageEditingAvailable(selected, selectedNodes);
      const shapePaint = shapePaintEditingAvailable(selected, selectedNodes);
      // Pixel tools edit the object's top picture fill. A vector gets one
      // when the stroke starts, so a selected rectangle keeps the tools.
      // Crop is a page or picture operation: a vector has no pixels to crop.
      if (IMAGE_EDITING_TOOLS.has(next) && !raster && !(shapePaint && next !== TOOL.CROP)) {
        return;
      }
      if (next === TOOL.SELECT_REGION && targetEngine.getPixelSelection?.()?.bounds) {
        if (targetEngine.beginSelectionTransform?.()) {
          return;
        }
      }
      targetEngine.setTool(next);
    },
    [engine, enginesRef, focusEditorPage, focusedId, nodeIds],
  );

  /**
   * Escape dismisses the leave-confirmation dialog.
   *
   * Bound here rather than left to the shortcut hook because Escape no longer
   * reaches `requestExit`: the tools own that key now. A modal still has to
   * answer to it — dismissing this dialog means *staying* in the editor, which
   * is the opposite of the exit the tools were being thrown out by — and the
   * capture phase keeps the press from also clearing the selection on the
   * canvas behind the scrim.
   */
  useEffect(() => {
    if (!visible || !exitPrompt) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setExitPrompt(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [exitPrompt, visible]);

  const { fileDragOver, dropHandlers } = useEditorDnd({
    nodeId: focusedId,
    engine,
    onOpenVoo: openVooDocument,
    onInsertError: () => setApplyError("editor.media.importFailed"),
  });

  // A frame's own name; an empty name returns it to the default.
  const renamePage = useCallback(
    (id, name) => {
      if (renameEditorPage) {
        renameEditorPage(id, name);
      } else {
        useDesignStore.getState().updateNodeData(id, { label: name });
      }
    },
    [renameEditorPage],
  );

  const handleDuplicateCanvas = useCallback(
    (targetNodeId) => {
      const target = targetNodeId || focusedId;
      if (target && duplicateEditorPage) {
        duplicateEditorPage(target, {
          copySuffix: t("editor.canvas.copySuffix"),
          defaultLabel: t("editor.canvas.defaultLabel"),
        });
      }
    },
    [duplicateEditorPage, focusedId, t],
  );

  const handleAddCanvas = useCallback(
    (refNodeId) => {
      const refId =
        refNodeId ||
        focusedId ||
        (nodeIds.length > 0 ? nodeIds[nodeIds.length - 1] : null);
      const engineState = refId ? enginesRef.current.get(refId) : null;
      const liveDoc = engineState?.engine?.getDocument?.();
      const customSize =
        liveDoc && liveDoc.width > 0 && liveDoc.height > 0
          ? {
              width: Math.round(liveDoc.width),
              height: Math.round(liveDoc.height),
            }
          : engineState?.width > 0 && engineState?.height > 0
            ? {
                width: Math.round(engineState.width),
                height: Math.round(engineState.height),
              }
            : null;
      return addEditorPage({ ...customSize });
    },
    [focusedId, nodeIds, addEditorPage],
  );

  /**
   * Put a component's frame beside this one and swap the host's document for
   * the version that holds its instance. Focus stays on this frame.
   */
  /**
   * Put a component's frame beside this one and swap the host's document for
   * the version that holds its instance. Focus stays on this frame.
   */
  const commitComponent = useCallback(
    ({ doc, master, instanceId, label }) => {
      if (!engine || !focusedId) return null;
      const hostId = focusedId;
      const previousDoc = engine.getDocument();
      const masterId = presentationId
        ? handleAddCanvas(hostId)
        : createComponentPage(hostId, {
            previousDoc,
            doc,
            master,
            label,
          });
      if (!masterId) return null;
      engine.setDoc(doc, { name: label });
      engine.selectExactly([instanceId]);
      if (presentationId) {
        useDesignStore
          .getState()
          .updateNodeData(masterId, { editorDoc: master, label });
        focusEditorPage(hostId);
      }
      return instanceId;
    },
    [
      engine,
      focusedId,
      presentationId,
      handleAddCanvas,
      createComponentPage,
      focusEditorPage,
    ],
  );

  const handleCreateComponent = useCallback(() => {
    if (!engine) return;
    const host = engine.getDocument();
    const ids = engine.getSelectedIds();
    if (ids.length === 0 || getCanvasType(host) === "3d") return;
    const label = `${t("editor.component.name")} ${nodeIds.length}`;
    let result;
    try {
      result = extractComponent(host, ids, { name: label });
    } catch (error) {
      console.error("[Design Editor] Create component failed", error);
      setApplyError(true);
      return;
    }
    commitComponent({
      doc: result.doc,
      master: result.master,
      instanceId: result.instance.id,
      label,
    });
  }, [engine, nodeIds.length, commitComponent, t]);

  /** Figma's "Detach instance": the component's layers replace the instance. */
  const handleDetachInstance = useCallback(
    (instanceId) => {
      if (!engine) return;
      const host = engine.getDocument();
      const node = host.nodes.find((entry) => entry.id === instanceId);
      const source = node ? resolveCanvas(node.sourceCanvasId) : null;
      if (node?.kind !== "canvasInstance" || !source) return;
      const { doc, ids } = detachInstance(host, instanceId, source);
      engine.setDoc(doc, { name: t("editor.component.detach") });
      engine.selectExactly(ids);
    },
    [engine, resolveCanvas, t],
  );

  const { mediaImportBusy, mediaImportError, mediaInputRef, importMediaFiles, openMediaPicker, handleMediaDrop } = useEditorMediaImport({
    engine, enginesRef, focusedId, focusEditorPage, openVooDocument, t,
  });

  const handleCanvasTypeChanged = useCallback(
    (_id, type) => {
      if (_id === focusedId) {
        void type;
      }
    },
    [focusedId],
  );

  const handleDeleteCanvas = useCallback(
    (targetNodeId) => {
      const target = targetNodeId || focusedId;
      if (target && nodeIds.length > 1) {
        if (deleteEditorPage(target) === false) {
          setApplyError("editor.component.deleteReferenced");
        }
      }
    },
    [deleteEditorPage, focusedId, nodeIds.length],
  );

  // --------------------------------------------------------------------------
  // Shared free-canvas camera for every frame count.

  const { fitAll, zoomSharedStep, zoomSharedHundred } = useEditorSharedCamera({
    multi, visible, freeStageRef, artboardLayerRef, freeGridRef,
    freeLayouts, layoutById, nodeIds, focusedId, presentationId, swapPanels,
    layersPanelShown, propertiesOpen, historyOpen: historyPanelOpen,
    compactRail, commentsOpen,
    enginesRef, readySignature,
    editorRememberCamera, editingGroupId, getGroupCamera, saveGroupCamera,
    pendingArtboardFitId, pendingNavigationRef, setEditorCamera,
  });

  const toggleGrid = useCallback(() => {
    const next = engine?.getGrid?.() ? null : { enabled: true, size: 32 };
    if (multi) {
      for (const entry of enginesRef.current.values()) entry.engine?.setGrid?.(next);
    } else engine?.setGrid?.(next);
    bump();
  }, [engine, multi]);

  const {
    commandPaletteOpen, toggleCommandPalette, closeCommandPalette, paletteActions, runPaletteCommand,
    vectorizeLocal, vectorizingLocal, vectorizingProgress,
  } = useEditorPaletteActions({
    engine, runTool, handleCreateComponent, toggleGrid, presentationHistory, multi,
    zoomSharedStep, zoomSharedHundred, fitAll, toggleRulers, toggleGuides,
    handleClearGuides, toggleSnapToGrid, toggleCommentsPanel, toggleCommentMode,
    openFindReplace, setExportOpen, setShortcutsOpen,
  });

  const freeMarqueeRef = useRef(null);
  const { onFreePointerDown, onFreePointerMove, onFreePointerUp,
    onTitlePointerDown, onTitlePointerMove, onTitlePointerUp, onArtboardBodyPointerDown,
  } = useEditorCanvasGestures({
    multi, visible, freeStageRef, freeMarqueeRef, spaceRef, panGestureRef, enginesRef,
    layoutById, cameraZoom, tool, focusedId, focusEditorPage,
    handleFocusCanvas, setCanvasBackgroundSelected, nodeIds,
  });
  // Ref populated by ToolPropertiesSection so the X shortcut can swap colours.
  const swapColorsRef = useRef(null);

  // Keyboard zoom steps the shared camera when several pages are open, and the
  // focused page's own viewport otherwise.
  // Components are made from Design and Motion frames, not from 3D scenes.
  const canCreateComponent = getCanvasType(doc) !== "3d";

  useEditorShortcuts({
    engine,
    enabled: visible && !welcomeOpen,
    // Any open overlay must pause the capture-phase shortcut hook, otherwise Esc
    // "leaves" the canvas (unwinding the tool/selection) while merely dismissing
    // a popup, and single-key tool shortcuts fire behind open modals. Design.md
    // §10: Esc exits the current operation one layer at a time, then stops.
    modalOpen:
      Boolean(presentation.preview) ||
      exportOpen ||
      Boolean(contextMenu) ||
      shortcutsOpen ||
      svgEditModal.isOpen ||
      imageTo3dOpen ||
      Boolean(model3dPreviewTarget) ||
      Boolean(framePreviewId) ||
      commandPaletteOpen ||
      Boolean(pieMenu),
    targetNodeId: focusedId,
    tool,
    onTool: runTool,
    onApply: () => saveVooDocument({ saveAs: false }),
    onSave: () => saveVooDocument({ saveAs: false }),
    onSaveAs: () => saveVooDocument({ saveAs: true }),
    onOpen: () => openVooDocument(),
    onPlaceMedia: openMediaPicker,
    onNew: newVooDocument,
    onUndo: presentationHistory.undo,
    onRedo: presentationHistory.redo,
    onSaveAndExit: handleSaveAndExit,
    onZoomStep: multi ? zoomSharedStep : undefined,
    onZoomToFit: multi ? fitAll : undefined,
    onZoomToHundred: multi ? zoomSharedHundred : undefined,
    onToggleShortcuts: () => setShortcutsOpen((open) => !open),
    onRenameSelection: () => {
      const id = engine?.getSelected?.()?.id ?? engine?.getSelectedIds?.()?.[0];
      if (id) window.dispatchEvent(new CustomEvent("voo:rename-layer", { detail: { id } }));
    },
    onToggleRulers: toggleRulers,
    onToggleGuides: toggleGuides,
    onClearGuides: handleClearGuides,
    onToggleSnapToGrid: toggleSnapToGrid,
    onTogglePanels: togglePanels,
    onToggleComments: toggleCommentsPanel,
    onToggleCommentMode: toggleCommentMode,
    onToggleAgent: () => window.dispatchEvent(new CustomEvent("voo:toggle-agent-panel")),
    onToggleCommandPalette: toggleCommandPalette,
    onOpenFindReplace: openFindReplace,
    selectedGuideId,
    onDeleteGuide: handleRemoveGuide,
    onSwapColors: () => swapColorsRef.current?.(),
    onCopyAsPng: () => {
      void copySelectionAsPng(engine, copyImageToClipboard).catch(() =>
        window.alert(t("editor.menu.copyPngFailed")),
      );
    },
    onDeleteCanvas: multi ? () => handleDeleteCanvas(focusedId) : undefined,
    onDuplicateCanvas: multi
      ? () => handleDuplicateCanvas(focusedId)
      : undefined,
    onDeselectCanvas: multi
      ? () => {
          enginesRef.current.get(focusedId)?.engine?.select?.(null);
          focusEditorPage(null);
        }
      : undefined,
    onCreateComponent: canCreateComponent ? handleCreateComponent : undefined,
    onDetachInstance: handleDetachInstance,
    onOpenPieMenu: (family, position, triggerCode) => {
      // The radial belongs to the Design surface. In 3D the viewport owns the
      // W/E/R keys, and a pie whose component never mounts could not be closed
      // by its own keyup listener.
      if (!workbench.pieMenu) return;
      setPieMenu((prev) => (prev ? prev : { family, position, triggerCode }));
    },
    onClosePieMenu: () => setPieMenu(null),
  });

  const { runAutoEnhance, runSmartCrop, runPortraitRetouch, imageActionPending } = useEditorImageActions({
    engine, enginesRef, snapshotsRef, retouchImage, setImageActionError,
  });

  if (nodeIds.length === 0) return null;
  const exportDocument = exportOpen ? engine?.getDocument?.() : null;
  const exportPage = exportDocument ? effectivePage(exportDocument) : null;
  // The preview must use the same bounds as the real selection export
  // (tight layer union, no ordinary-group padding, descendants expanded).
  const exportSelectionBounds =
    exportDocument && selectedIds.length
      ? selectedExportBounds(selectedExportNodes(exportDocument, selectedIds))
      : null;

  const aiProgressLabel = (progress) => describeAiProgress(progress, t);

  // A narrow single-page editor places Properties or History in the Layers
  // column; side-by-side pages can show both panels and reserve both sides.
  const streamingPageId = streamingPreviewNodeId || focusedId;
  const streamingPageDoc = enginesRef.current
    .get(streamingPageId)
    ?.engine?.getDocument?.();
  const streamingPageSize =
    Number.isFinite(streamingPageDoc?.width) &&
    streamingPageDoc.width > 0 &&
    Number.isFinite(streamingPageDoc?.height) &&
    streamingPageDoc.height > 0
      ? { width: streamingPageDoc.width, height: streamingPageDoc.height }
      : layoutCanvasSize(
          nodes.find((candidate) => candidate.id === streamingPageId)?.data,
        );
  const streamingLayout = (streamingPreview !== null || (agentGenerating && !streamingPageDoc?.nodes?.length))
    ? {
        nodeId: streamingPageId,
        html: streamingPreview ?? "",
        ...streamingPageSize,
      }
    : null;
  const sidePanelSwap = singlePanelColumn ? !swapPanels : swapPanels;
  // When the layers rail is shown beside the inspector they take opposite
  // sides, so the inspector must not follow the single-column flip.
  // How many instances use each page as their main component. (Computed in instanceCounts above)
  const inspectorSwap =
    workbench.wideLayersRail && layersPanelShown ? swapPanels : sidePanelSwap;
  // Swapping sides moves the clear band the fit uses; refit into it.
  const toggleSwapPanels = () => {
    setSwapPanels((swapped) => {
      const next = !swapped;
      void saveEditorPanelLayout({ swapped: next });
      return next;
    });
    requestAnimationFrame(() => engine?.zoomToFit?.());
  };

  // The ruler reads the focused page's document coordinates: the shared camera
  // places that page at `layout * zoom + camera.pan` inside the stage, so that
  // offset is the page origin on screen. No second camera is introduced.
  const focusedLayout = layoutById.get(focusedId) ?? null;
  const documentGuides = doc ? readDocumentGuides(doc) : [];
  const documentComments = doc ? normalizeComments(doc.comments) : [];
  // Presentation playback and 3D canvases have no 2D document space to measure.
  // Rulers measure the focused document, so they are independent of the
  // free-canvas (multi-artboard) mode.
  const rulersVisible =
    Boolean(focusedId) &&
    canvasType !== "3d" &&
    !presentation.preview;
  // Comment pins share the focused document's 2D space with the rulers.
  const commentsVisible =
    Boolean(focusedId) &&
    canvasType !== "3d" &&
    !presentation.preview;

  return (
    <div
      ref={editorRootRef}
      data-testid="design-editor"
      data-agent-open={agentVisible ? "true" : "false"}
      data-comments-open={commentsOpen ? "true" : "false"}
      data-properties-open={propertiesOpen ? "true" : "false"}
      data-mobile-layers-expanded={mobileLayersExpanded ? "true" : "false"}
      data-mobile-properties-expanded={(commentsOpen || mobilePropertiesExpanded) ? "true" : "false"}
      inert={visible ? undefined : ""}
      aria-hidden={!visible}
      style={{ backgroundColor: canvasBackgroundColor }}
      data-compact-rail={compactRail ? "true" : "false"}
      data-swap-panels={swapPanels ? "true" : "false"}
      className={`absolute bottom-0 left-0 right-0 top-0 z-50 flex flex-col overflow-hidden rounded-b-2xl ${isNarrow ? "editor-narrow" : ""} ${compactRail ? "editor-compact-rail" : ""} ${visible ? "" : "invisible pointer-events-none"}`}
      {...dropHandlers}
      onPointerDownCapture={(event) => {
        mobileCanvasGestures.onPointerDownCapture(event);
        onMobilePanelPointerDownCapture(event);
      }}
      onPointerMoveCapture={(event) => {
        mobileCanvasGestures.onPointerMoveCapture(event);
        onMobilePanelPointerMoveCapture(event);
        updateCursorReadout(event);
      }}
      onPointerUpCapture={(event) => {
        mobileCanvasGestures.onPointerUpCapture(event);
        onMobilePanelPointerUpCapture(event);
      }}
      onPointerCancelCapture={(event) => {
        mobileCanvasGestures.onPointerCancelCapture(event);
        onMobilePanelPointerCancelCapture(event);
      }}
      onPointerDown={beginCanvasLongPress}
      onPointerMove={trackCanvasLongPress}
      onPointerUp={cancelCanvasLongPress}
      onPointerCancel={cancelCanvasLongPress}
      onClickCapture={onMobilePanelClickCapture}
      onDropCapture={handleMediaDrop}
      onContextMenu={(event) => {
        // Touch focus on a numeric/text field makes the browser dispatch a
        // contextmenu event on it, and right-clicks inside the floating
        // inspector bubble here too; neither may open the canvas menu over
        // the inspector (it covered the next field at 390px).
        if (!isCanvasContextMenuTarget(event.target)) return;
        event.preventDefault();
        openCanvasContextMenu(event.clientX, event.clientY);
      }}
    >
      {panelsHidden || hoverRevealedPanels ? (
        <>
          <div
            aria-hidden="true"
            data-testid="editor-panels-hover-left"
            onPointerEnter={revealPanelsOnHover}
            onPointerLeave={scheduleHideHoveredPanels}
            className="absolute left-0 top-0 z-20 h-full w-4 max-sm:hidden"
          />
          <div
            aria-hidden="true"
            data-testid="editor-panels-hover-right"
            onPointerEnter={revealPanelsOnHover}
            onPointerLeave={scheduleHideHoveredPanels}
            className="absolute right-0 top-0 z-20 h-full w-4 max-sm:hidden"
          />
        </>
      ) : null}
      {panelsHidden ? (
        <>
          <EditorTooltip title={t("editor.panels.show")} className="shrink-0">
          <button
            type="button"
            data-testid="editor-show-panels-left"
            aria-label={t("editor.panels.show")}
            title={t("editor.panels.show")}
            aria-expanded={false}
            onPointerEnter={revealPanelsOnHover}
            onClick={() => {
              setHoverRevealedPanels(false);
              setPanelsHidden(false);
            }}
            className="absolute left-0 top-1/2 z-40 flex h-24 w-2.5 -translate-y-1/2 items-center justify-center rounded-r-md bg-neutral-900 text-neutral-400 outline-none transition-colors hover:bg-neutral-800 hover:text-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <span aria-hidden="true" className="h-8 w-0.5 rounded-full bg-current" />
          </button>
          </EditorTooltip>
          <EditorTooltip title={t("editor.panels.show")} className="shrink-0">
          <button
            type="button"
            data-testid="editor-show-panels-right"
            aria-label={t("editor.panels.show")}
            title={t("editor.panels.show")}
            aria-expanded={false}
            onPointerEnter={revealPanelsOnHover}
            onClick={() => {
              setHoverRevealedPanels(false);
              setPanelsHidden(false);
            }}
            className="absolute right-0 top-1/2 z-40 flex h-24 w-2.5 -translate-y-1/2 items-center justify-center rounded-l-md bg-neutral-900 text-neutral-400 outline-none transition-colors hover:bg-neutral-800 hover:text-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <span aria-hidden="true" className="h-8 w-0.5 rounded-full bg-current" />
          </button>
          </EditorTooltip>
        </>
      ) : null}
      <div
        data-open-guard={openGuard ? "on" : "off"}
        className={`relative min-h-0 flex-1 overflow-hidden ${
          openGuard ? "editor-open-guard" : ""
        }`}
      >
        {multi ? (
          // Native focus scrolling must not compete with the camera transform or
          // dismiss page menus. Unlike hidden, clip disables programmatic scroll.
          <div
            ref={freeStageRef}
            data-testid="editor-pages"
            role="application"
            aria-label={t("editor.canvasSurface")}
            tabIndex={0}
            className="absolute inset-0 overflow-clip outline-none"
            onPointerDownCapture={onFreePointerDown}
            onPointerMove={onFreePointerMove}
            onPointerUp={onFreePointerUp}
            onPointerCancel={onFreePointerUp}
            onPointerLeave={() => sendCollabCursor(null)}
            onAuxClick={(event) => {
              if (event.button === 1) event.preventDefault();
            }}
          >
            <div
              aria-hidden
              ref={freeGridRef}
              data-testid="editor-free-grid"
              className="pointer-events-none absolute inset-0"
              style={{
                opacity: 1,
                backgroundImage: CANVAS_DOT_GRID_IMAGE,
                backgroundSize: `${resolveDotGridStep(cameraZoom)}px ${resolveDotGridStep(cameraZoom)}px`,
                backgroundPosition: `${useDesignStore.getState().editorCamera?.panX || 0}px ${useDesignStore.getState().editorCamera?.panY || 0}px`,
              }}
            />
            <canvas
              ref={workspaceCanvasRef}
              data-testid="workspace-skia-canvas"
              aria-label={t("editor.canvas.label")}
              data-renderer-status={workspaceRendererStatus}
              hidden={workspaceRendererStatus !== "ready"}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
            <RemoteCursors />
            <canvas
              ref={workspaceChromeRef}
              data-testid="workspace-chrome-canvas"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 h-full w-full"
            />
            <div
              ref={freeMarqueeRef}
              data-testid="free-stage-marquee"
              aria-hidden="true"
              style={{ display: "none" }}
              className="pointer-events-none absolute z-30 bg-[#a7ffd4]/12 ring-1 ring-[#a7ffd4]/70"
            />
            <div
              ref={artboardLayerRef}
              data-testid="editor-artboards-layer"
              className="pointer-events-none absolute inset-0 will-change-transform"
              style={{
                transform: `translate3d(${
                  useDesignStore.getState().editorCamera?.panX || 0
                }px, ${useDesignStore.getState().editorCamera?.panY || 0}px, 0)`,
              }}
            >
              {nodeIds.map((nodeId, index) => {
                const layout = layoutById.get(nodeId) ?? {
                  x: FREE_PADDING,
                  y: FREE_PADDING,
                  width: 1024,
                  height: 1024,
                };
                const rect = {
                  x: layout.x * cameraZoom,
                  y: layout.y * cameraZoom,
                  width: layout.width * cameraZoom,
                  height: layout.height * cameraZoom,
                };
                return (
                  <EditorPage
                    key={nodeId}
                    nodeId={nodeId}
                    title={pageTitle(nodeId, index)}
                    componentUses={usesOfPage(nodeId)}
                    onRenamePage={renamePage}
                    pageTitleActions={
                      presentationId ? (
                        <PresentationPageMenu
                          pageId={nodeId}
                          index={index}
                          count={nodeIds.length}
                          title={pageTitle(nodeId, index)}
                          notes={
                            nodes.find((node) => node.id === nodeId)?.data
                              ?.presentationNotes ?? ""
                          }
                          onAction={presentation.pageAction}
                        />
                      ) : null
                    }
                    index={index}
                    focused={nodeId === focusedId}
                    active={activeIds.has(nodeId)}
                    mode="free"
                    rect={rect}
                    sharedZoom={cameraZoom}
                    sharedTool={tool}
                    workspaceRendererReady={workspaceRendererStatus === "ready"}
                    snapshot={snapshotsRef.current.get(nodeId) ?? null}
                    onFocus={focusEditorPage}
                    resolveCanvas={resolveCanvas}
                    selectedInstanceChild={
                      nodeId === focusedId ? selectedInstanceChild : null
                    }
                    onSelectInstanceChild={selectInstanceChild}
                    onOpenCanvasSource={openCanvasSource}
                    adjustingInstanceId={
                      nodeId === focusedId
                        ? adjustingInstance?.instanceId
                        : null
                    }
                    onAdjustView={beginInstanceCameraAdjustment}
                    onFinishAdjustView={() =>
                      finishInstanceCameraAdjustment(false)
                    }
                    onCancelAdjustView={() =>
                      finishInstanceCameraAdjustment(true)
                    }
                    onCanvasTypeChanged={handleCanvasTypeChanged}
                    onEngine={handleEngine}
                    onBeforeDispose={handleBeforeDispose}
                    onChange={bump}
                    streamingLayout={
                      streamingLayout?.nodeId === nodeId
                        ? streamingLayout
                        : null
                    }
                    generating={Boolean(agentGenerating && streamingPageId === nodeId)}
                    onGeneratedOutput={handleGroupGeneratedOutput}
                    onVisibility={handleVisibility}
                    onRegionCutout={
                      localMattingSupported ? runRegionCutout : null
                    }
                    onAutoMask={removeBackground}
                    autoMaskBusy={maskBusy}
                    autoMaskDisabled={!autoMaskSupported}
                    onAutoEnhance={() => runAutoEnhance(nodeId)}
                    onPortraitRetouch={(strengths) =>
                      runPortraitRetouch(nodeId, strengths)
                    }
                    portraitRetouchBusy={retouchBusy}
                    onSplitLayers={splitLayers}
                    splitLayersBusy={splitLayersBusy}
                    onVectorize={vectorizeLocal}
                    vectorizeBusy={vectorizingLocal}
                    vectorizeProgress={vectorizingProgress}
                    onImageTo3d={() => void runDirectImageTo3d()}
                    onImageTo3dSettings={openImageTo3dSettings}
                    imageTo3dBusy={imageTo3dBusy}
                    onBodyPointerDown={(event) =>
                      onArtboardBodyPointerDown(nodeId, event)
                    }
                    titlePanHandlers={{
                      onPointerDown: (event) =>
                        onTitlePointerDown(nodeId, event),
                      onPointerMove: onTitlePointerMove,
                      onPointerUp: onTitlePointerUp,
                      onPointerCancel: onTitlePointerUp,
                    }}
                    onAddPoint={(region) => {
                      if (engine && region) {
                        const host = regionHost(engine.getDocument(), region);
                        if (host) {
                          const midX =
                            (region.x ?? 0) + (region.width ?? 0) / 2;
                          const midY =
                            (region.y ?? 0) + (region.height ?? 0) / 2;
                          const pts =
                            Array.isArray(region.points) &&
                            region.points.length > 0
                              ? [...region.points, { x: midX, y: midY }]
                              : [
                                  { x: region.x, y: region.y },
                                  { x: midX, y: midY },
                                ];
                          engine.updateNode(region.id, { points: pts });
                        }
                      }
                    }}
                    onRepaint={(region, prompt) => {
                      const host = regionHost(engine?.getDocument(), region);
                      if (host) runRepaint(host, prompt);
                    }}
                    onRepaintNode={(node, prompt, options) => {
                      if (node) void runRepaint(node, prompt, options);
                    }}
                    onRepaintSelection={(prompt) =>
                      void runSelectionRepaint(prompt)
                    }
                    onOutpaintSubmit={(node, grownRect) => {
                      if (node) void runOutpaint(node, grownRect);
                    }}
                    onAddCanvas={handleAddCanvas}
                    onDeleteCanvas={handleDeleteCanvas}
                    onDuplicateCanvas={handleDuplicateCanvas}
                    isLast={index === nodeIds.length - 1}
                    cutoutBusy={lassoBusy}
                    repaintBusy={repaintBusy || selectionRepaintBusy}
                    onUpscale={(scale) => {
                      const pageEngine =
                        enginesRef.current.get(nodeId)?.engine || engine;
                      if (pageEngine === engine) void upscaleImage(scale);
                    }}
                    upscaleBusy={upscaleBusy}
                    selectSubject={() => selectSubject(engine?.getSelected?.())}
                    onAddAdjustmentLayer={(kind, isEffect) => {
                      const pageEngine =
                        enginesRef.current.get(nodeId)?.engine || engine;
                      const pageDoc =
                        pageEngine?.getDocument?.() ||
                        snapshotsRef.current.get(nodeId)?.doc;
                      const target =
                        pageEngine?.getSelected?.() ||
                        pageDoc?.nodes?.find((n) => n.kind === "image");
                      if (isEffect && target) {
                        const starter = starterEffect(kind);
                        pageEngine?.updateNode(target.id, {
                          effects: {
                            ...(target.effects ?? {}),
                            [kind]: starter,
                          },
                        });
                        pageEngine?.commit?.();
                      } else if (target && target.kind !== "region") {
                        const starter = starterAdjustment(kind);
                        pageEngine?.updateNode(target.id, {
                          adjustments: {
                            ...(target.adjustments ?? {}),
                            [kind]: starter,
                          },
                        });
                        pageEngine?.commit?.();
                        requestOpenEffectPopover({ kind, isEffect: false });
                      } else {
                        const starter = starterAdjustment(kind);
                        const name = t(adjustmentLabelKey(kind));
                        pageEngine?.addAdjustmentLayer(
                          kind,
                          { [kind]: starter },
                          name,
                        );
                        requestOpenEffectPopover({ kind, isEffect: false });
                      }
                    }}
                    onApplyPreset={(preset) => {
                      const pageEngine =
                        enginesRef.current.get(nodeId)?.engine || engine;
                      const pageDoc =
                        pageEngine?.getDocument?.() ||
                        snapshotsRef.current.get(nodeId)?.doc;
                      const target =
                        pageEngine?.getSelected?.() ||
                        pageDoc?.nodes?.find((n) => n.kind === "image");
                      if (target && pageEngine) {
                        const presetAdjustments = preset?.adjustments
                          ? structuredClone(preset.adjustments)
                          : structuredClone(preset);
                        pageEngine.updateNode(target.id, {
                          adjustments: {
                            ...(target.adjustments ?? {}),
                            ...presetAdjustments,
                          },
                        });
                        pageEngine.commit?.();
                      }
                    }}
                    getBitmap={getNodeBitmap}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div
            data-testid="editor-pages"
            role="application"
            aria-label={t("editor.canvasSurface")}
            tabIndex={0}
            className="relative h-full w-full overflow-hidden outline-none"
            onPointerLeave={() => sendCollabCursor(null)}
          >
            <RemoteCursors />
            {nodeIds.map((nodeId, index) => (
              <EditorPage
                key={nodeId}
                nodeId={nodeId}
                title={pageTitle(nodeId, index)}
                componentUses={usesOfPage(nodeId)}
                onRenamePage={renamePage}
                index={index}
                focused={nodeId === focusedId}
                active={activeIds.has(nodeId)}
                mode="full"
                getFitInsets={getFitInsets}
                sharedTool={tool}
                snapshot={snapshotsRef.current.get(nodeId) ?? null}
                onFocus={focusEditorPage}
                resolveCanvas={resolveCanvas}
                selectedInstanceChild={
                  nodeId === focusedId ? selectedInstanceChild : null
                }
                onSelectInstanceChild={selectInstanceChild}
                onOpenCanvasSource={openCanvasSource}
                adjustingInstanceId={
                  nodeId === focusedId ? adjustingInstance?.instanceId : null
                }
                onAdjustView={beginInstanceCameraAdjustment}
                onFinishAdjustView={() => finishInstanceCameraAdjustment(false)}
                onCancelAdjustView={() => finishInstanceCameraAdjustment(true)}
                onCanvasTypeChanged={handleCanvasTypeChanged}
                onEngine={handleEngine}
                onBeforeDispose={handleBeforeDispose}
                onChange={bump}
                streamingLayout={
                  streamingLayout?.nodeId === nodeId ? streamingLayout : null
                }
                generating={Boolean(agentGenerating && streamingPageId === nodeId)}
                onGeneratedOutput={handleGroupGeneratedOutput}
                onVisibility={handleVisibility}
                onRegionCutout={localMattingSupported ? runRegionCutout : null}
                onAutoMask={removeBackground}
                autoMaskBusy={maskBusy}
                autoMaskDisabled={!autoMaskSupported}
                onAutoEnhance={() => runAutoEnhance(nodeId)}
                onPortraitRetouch={(strengths) =>
                  runPortraitRetouch(nodeId, strengths)
                }
                portraitRetouchBusy={retouchBusy}
                onSplitLayers={splitLayers}
                splitLayersBusy={splitLayersBusy}
                onVectorize={vectorizeLocal}
                vectorizeBusy={vectorizingLocal}
                vectorizeProgress={vectorizingProgress}
                onImageTo3d={() => void runDirectImageTo3d()}
                onImageTo3dSettings={openImageTo3dSettings}
                imageTo3dBusy={imageTo3dBusy}
                onAddPoint={(region) => {
                  if (engine && region) {
                    const host = regionHost(engine.getDocument(), region);
                    if (host) {
                      const midX = (region.x ?? 0) + (region.width ?? 0) / 2;
                      const midY = (region.y ?? 0) + (region.height ?? 0) / 2;
                      const pts =
                        Array.isArray(region.points) && region.points.length > 0
                          ? [...region.points, { x: midX, y: midY }]
                          : [
                              { x: region.x, y: region.y },
                              { x: midX, y: midY },
                            ];
                      engine.updateNode(region.id, { points: pts });
                    }
                  }
                }}
                onRepaint={(region, prompt) => {
                  const host = regionHost(engine?.getDocument(), region);
                  if (host) runRepaint(host, prompt);
                }}
                onRepaintNode={(node, prompt, options) => {
                  if (node) void runRepaint(node, prompt, options);
                }}
                onRepaintSelection={(prompt) =>
                  void runSelectionRepaint(prompt)
                }
                onOutpaintSubmit={(node, grownRect) => {
                  if (node) void runOutpaint(node, grownRect);
                }}
                onAddCanvas={handleAddCanvas}
                onDeleteCanvas={handleDeleteCanvas}
                onDuplicateCanvas={handleDuplicateCanvas}
                isLast={index === nodeIds.length - 1}
                cutoutBusy={lassoBusy}
                repaintBusy={repaintBusy || selectionRepaintBusy}
                onUpscale={(scale) => {
                  const pageEngine =
                    enginesRef.current.get(nodeId)?.engine || engine;
                  if (pageEngine === engine) {
                    void upscaleImage(scale);
                  }
                }}
                upscaleBusy={upscaleBusy}
                selectSubject={() => selectSubject(engine?.getSelected?.())}
                onAddAdjustmentLayer={(kind, isEffect) => {
                  const pageEngine =
                    enginesRef.current.get(nodeId)?.engine || engine;
                  const pageDoc =
                    pageEngine?.getDocument?.() ||
                    snapshotsRef.current.get(nodeId)?.doc;
                  const target =
                    pageEngine?.getSelected?.() ||
                    pageDoc?.nodes?.find((n) => n.kind === "image");
                  if (isEffect && target) {
                    const starter = starterEffect(kind);
                    pageEngine?.updateNode(target.id, {
                      effects: { ...(target.effects ?? {}), [kind]: starter },
                    });
                    pageEngine?.commit?.();
                  } else if (target && target.kind !== "region") {
                    const starter = starterAdjustment(kind);
                    pageEngine?.updateNode(target.id, {
                      adjustments: {
                        ...(target.adjustments ?? {}),
                        [kind]: starter,
                      },
                    });
                    pageEngine?.commit?.();
                    requestOpenEffectPopover({ kind, isEffect: false });
                  } else {
                    const starter = starterAdjustment(kind);
                    const name = t(adjustmentLabelKey(kind));
                    pageEngine?.addAdjustmentLayer(
                      kind,
                      { [kind]: starter },
                      name,
                    );
                    requestOpenEffectPopover({ kind, isEffect: false });
                  }
                }}
                onApplyPreset={(preset) => {
                  const pageEngine =
                    enginesRef.current.get(nodeId)?.engine || engine;
                  const pageDoc =
                    pageEngine?.getDocument?.() ||
                    snapshotsRef.current.get(nodeId)?.doc;
                  const target =
                    pageEngine?.getSelected?.() ||
                    pageDoc?.nodes?.find((n) => n.kind === "image");
                  if (target && pageEngine) {
                    const presetAdjustments = preset?.adjustments
                      ? structuredClone(preset.adjustments)
                      : structuredClone(preset);
                    pageEngine.updateNode(target.id, {
                      adjustments: {
                        ...(target.adjustments ?? {}),
                        ...presetAdjustments,
                      },
                    });
                    pageEngine.commit?.();
                  }
                }}
                getBitmap={getNodeBitmap}
              />
            ))}
          </div>
        )}

        {/* Rulers + guides overlay. Sits above the canvas but below panels and
            toasts (z-20); only its 20px strips and guide hit bands take pointer
            events, so drawing/selecting on the canvas is unchanged. */}
        {rulersVisible ? (
          <CameraPositionedOverlay
            component={EditorRulers}
            layout={focusedLayout}
            cameraActive={showRulers || documentGuides.length > 0}
            showRulers={showRulers}
            showGuides={showGuides}
            guides={documentGuides}
            selectedGuideId={selectedGuideId}
            zoom={cameraZoom}
            onSelectGuide={setSelectedGuideId}
            onCreateGuide={handleCreateGuide}
            onMoveGuide={handleMoveGuide}
            onRemoveGuide={handleRemoveGuide}
            t={t}
          />
        ) : null}

        {/* Pins keep page coordinates; the list owns the shared inspector slot. */}
        {commentsVisible ? (
          <CameraPositionedOverlay
            component={EditorComments}
            layout={focusedLayout}
            followPan
            cameraActive={
              (commentsOpen && panelsVisible) ||
              commentMode ||
              documentComments.length > 0
            }
            open={commentsOpen && panelsVisible} launcherVisible={visible} swapSide={inspectorSwap}
            addMode={commentMode}
            comments={documentComments}
            zoom={cameraZoom}
            onOpen={() => setCommentsOpen(true)}
            onClose={closeComments}
            onToggleAddMode={toggleCommentMode}
            onCreate={handleCreateComment}
            onReply={handleReplyComment}
            onResolve={handleResolveComment}
            onDelete={handleDeleteComment}
            t={t}
          />
        ) : null}

        {/* Centre-of-canvas AI progress: a model run (auto mask, object
            selection, lasso cutout, repaint, upscale) is seconds-long and silent
            otherwise, so it gets a spinner, a phase label and a progress
            bar instead of a dead-looking canvas. A running repaint owns the
            label when it has one: its phases (booting the local backend,
            degrading to the next candidate) are the only news there. */}
        {maskBusy ||
        lassoBusy ||
        repaintBusy ||
        selectionRepaintBusy ||
        upscaleBusy ? (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 backdrop-blur-[2px]">
            <LoadingModal
              label={aiProgressLabel(
                repaintStatus || maskProgress || upscaleProgress,
              )}
              progress={aiProgressPct(
                repaintStatus || maskProgress || upscaleProgress,
              )}
              onCancel={cancelAiGeneration}
            />
          </div>
        ) : null}

        {returnCanvasId && returnCanvasId !== focusedId ? (
          <button
            type="button"
            data-testid="editor-return-to-instance"
            onClick={returnToCanvasInstance}
            className={`absolute z-40 rounded-lg bg-neutral-800 px-3 py-2 text-[10px] font-mono text-neutral-200 shadow-pop transition-all hover:bg-neutral-700 ${
              layersPanelShown && !swapPanels
                ? "left-64 top-4"
                : "left-4 top-16"
            }`}
          >
            {t("editor.instance.back")}
          </button>
        ) : null}
        {navigationError ? (
          <div
            role="alert"
            data-testid="editor-instance-navigation-error"
            className={`absolute z-40 rounded-lg bg-neutral-800 px-3 py-2 text-[10px] text-rose-400 shadow-pop transition-all ${
              layersPanelShown && !swapPanels
                ? "left-64 top-16"
                : "left-4 top-28"
            }`}
          >
            {t("editor.instance.missingSource")}
          </div>
        ) : null}
        {exitPrompt ? (
          <>
            {/* A dimmed scrim makes the dialog the only thing asking for the
                pointer; clicking it is the same as Keep editing. */}
            <div
              aria-hidden
              onClick={() => setExitPrompt(false)}
              className="absolute inset-0 z-40 bg-black/50 backdrop-blur-[2px]"
            />
            <div
              role="dialog"
              aria-label={t("editor.exit.confirmTitle")}
              className="absolute left-1/2 top-1/2 z-50 w-[340px] -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-black/95 p-4 shadow-panel backdrop-blur-md font-mono"
            >
              <h2 className="mb-1 text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                {dirtyIds.length > 1
                  ? `${dirtyIds.length} ${t("editor.exit.confirmPages")}`
                  : t("editor.exit.confirmTitle")}
              </h2>
              <p className="mb-3 text-[11px] leading-relaxed text-neutral-300">
                {t("editor.exit.confirmBody")}
              </p>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setExitPrompt(false);
                    void handleSaveAndExit();
                  }}
                  className="rounded-full bg-white px-3 py-1.5 text-[11px] font-mono font-medium text-black transition-all hover:bg-neutral-200 disabled:opacity-50"
                >
                  {t("editor.exit.saveAndExit")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExitPrompt(false);
                    closeImageEditor();
                  }}
                  className="rounded-full bg-neutral-800 px-3 py-1.5 text-[11px] font-mono text-white transition-all hover:bg-neutral-700"
                >
                  {t("editor.exit.discard")}
                </button>
                <button
                  type="button"
                  onClick={() => setExitPrompt(false)}
                  className="rounded-full px-3 py-1.5 text-[11px] font-mono text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
                >
                  {t("editor.exit.keepEditing")}
                </button>
              </div>
            </div>
          </>
        ) : null}

        {fileDragOver ? (
          <div
            data-testid="editor-drop-overlay"
            className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl bg-emerald-500/10 shadow-panel backdrop-blur"
          >
            <span className="rounded-full bg-surface-raised px-4 py-2 text-[12px] font-mono text-neutral-100 shadow-pop">
              {t("editor.dropHint")}
            </span>
          </div>
        ) : null}

        {exportOpen && presentationId ? (
          <Suspense fallback={null}>
            <PresentationExportDialog
            busy={presentation.busy}
            warnings={presentation.warnings}
            error={presentation.error}
            onExport={presentation.exportDeck}
            onClose={() => {
              presentation.cancelExport();
              cancelExport();
            }}
          />
          </Suspense>
        ) : exportOpen ? (
          <Suspense fallback={null}>
            <EditorExportDialog
              doc={exportDocument}
              exportName={exportTargetName(pageTitle(), (["fig", "mp4", "webm"].includes(exportFormat) || (exportFormat === "zip" && exportRange === "slices")) ? "frame" : exportRange, exportDocument?.nodes, selectedIds)}
              format={exportFormat}
              quality={exportQuality}
              scale={exportScale}
              documentWidth={exportPage?.width ?? exportDocument?.width}
              documentHeight={exportPage?.height ?? exportDocument?.height}
              selectedCount={selectedIds.length}
              slicesCount={
                exportDocument?.nodes?.filter(
                  (n) => n.kind === "region" && n.visible !== false,
                ).length ?? 0
              }
              selectionBounds={exportSelectionBounds}
              exportRange={exportRange}
              onExportRange={exportFormat === "fig" ? null : setExportRange}
              busy={busy}
              exportProgress={exportProgress}
              onFormat={setExportFormat}
              onQuality={setExportQuality}
              audioTrack={exportAudioTrack}
              onAudioTrack={setExportAudioTrack}
              onScale={setExportScale}
              onExport={(options) => {
                if (exportFormat === "fig") void exportProjectFormat("fig");
                else void exportImage({ ...options, audioTrack: exportAudioTrack });
              }}
              onClose={cancelExport}
            />
          </Suspense>
        ) : null}

        {presentation.preview ? (
          <Suspense fallback={null}>
            <PresentationViewer
            pages={presentation.preview.pages}
            title={presentation.preview.title}
            initialPageId={presentation.preview.initialPageId}
            onClose={presentation.closePreview}
            renderSlide={(page, index) => (
              <PresentationSlide key={page.id} page={page} index={index} />
            )}
          />
          </Suspense>
        ) : null}
        {presentation.error && !exportOpen ? (
          <p
            role="alert"
            className="absolute bottom-16 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-rose-500/10 px-3 py-2 text-[11px] text-rose-400"
          >
            {presentation.error}
          </p>
        ) : null}

        {!commentsOpen && propertiesOpen && nestedNode && nestedEngine ? (
          nestedNode.kind === "canvasInstance" ? (
            <PropertiesPanelShell
              testId="editor-properties-panel"
              swapSide={inspectorSwap}
              onToggleSide={toggleSwapPanels}
            onClosePanels={() => setPanelsHidden(true)}
              mobileExpanded={mobilePropertiesExpanded}
              onMobileToggleExpanded={toggleMobilePropertiesExpanded}
              onPointerEnter={keepHoveredPanels}
              onPointerLeave={scheduleHideHoveredPanels}
            >
              <Suspense fallback={null}>
                <EditorCanvasInstanceProperties
                  node={nestedNode}
                  engine={nestedEngine}
                  sourceDoc={resolveCanvas(nestedNode.sourceCanvasId)}
                  onPatch={(patch) =>
                    nestedEngine.updateNode(nestedNode.id, patch)
                  }
                  onPreview={(patch) =>
                    nestedEngine.updateNode(nestedNode.id, patch, {
                      commit: false,
                    })
                  }
                  onCommit={() =>
                    nestedEngine.commit("editor.history.entry.layer")
                  }
                  onOpenSource={() =>
                    openCanvasSource(nestedNode.sourceCanvasId, nestedNode.id)
                  }
                  onResetInstanceCamera={() => {
                    const current = nestedEngine
                      .getDocument()
                      ?.nodes.find((item) => item.id === nestedNode.id);
                    if (current)
                      nestedEngine.updateNode(current.id, {
                        instance: clearInstanceCamera(current.instance),
                      });
                  }}
                  onToggleInstanceViewLock={() => {
                    const current = nestedEngine
                      .getDocument()
                      ?.nodes.find((item) => item.id === nestedNode.id);
                    if (current)
                      nestedEngine.updateNode(current.id, {
                        instance: setInstanceViewLocked(
                          current.instance,
                          current.instance?.overrides?.viewLocked !== true,
                        ),
                      });
                  }}
                />
              </Suspense>
            </PropertiesPanelShell>
          ) : (
            <EditorProperties
              resolveCanvas={resolveCanvas}
              engine={nestedEngine}
              object={nestedNode}
              docSize={nestedDoc}
              tool={TOOL.SELECT}
              mobileExpanded={mobilePropertiesExpanded}
              onMobileToggleExpanded={toggleMobilePropertiesExpanded}
              onMutate={(patch) =>
                nestedEngine.updateNode(nestedNode.id, patch, { commit: false })
              }
              onCommit={() => nestedEngine.commit("editor.history.entry.layer")}
            />
          )
        ) : !commentsOpen && propertiesOpen && propertyObject?.kind === "canvasInstance" ? (
          <PropertiesPanelShell
            testId="editor-properties-panel"
            swapSide={inspectorSwap}
            onToggleSide={toggleSwapPanels}
            onClosePanels={() => setPanelsHidden(true)}
            mobileExpanded={mobilePropertiesExpanded}
            onMobileToggleExpanded={toggleMobilePropertiesExpanded}
            onPointerEnter={keepHoveredPanels}
            onPointerLeave={scheduleHideHoveredPanels}
          >
            <Suspense fallback={null}>
              <EditorCanvasInstanceProperties
                node={propertyObject}
                engine={engine}
                sourceDoc={resolveCanvas(propertyObject.sourceCanvasId)}
                onPatch={(patch) =>
                  engine?.updateNode(propertyObject.id, patch)
                }
                onPreview={(patch) =>
                  engine?.updateNode(propertyObject.id, patch, {
                    commit: false,
                  })
                }
                onCommit={() => engine?.commit("editor.history.entry.layer")}
                onOpenSource={() =>
                  openCanvasSource(
                    propertyObject.sourceCanvasId,
                    propertyObject.id,
                  )
                }
                onDetach={() => handleDetachInstance(propertyObject.id)}
                onAdjustView={
                  getCanvasType(
                    resolveCanvas(propertyObject.sourceCanvasId),
                  ) === "3d" &&
                  propertyObject.instance?.overrides?.viewLocked !== true
                    ? () => beginInstanceCameraAdjustment(propertyObject.id)
                    : null
                }
                onResetInstanceCamera={() => {
                  const current = engine
                    ?.getDocument()
                    ?.nodes.find((item) => item.id === propertyObject.id);
                  if (!current) return;
                  engine.updateNode(current.id, {
                    instance: clearInstanceCamera(current.instance),
                  });
                }}
                onToggleInstanceViewLock={() => {
                  const current = engine
                    ?.getDocument()
                    ?.nodes.find((item) => item.id === propertyObject.id);
                  if (!current) return;
                  engine.updateNode(current.id, {
                    instance: setInstanceViewLocked(
                      current.instance,
                      current.instance?.overrides?.viewLocked !== true,
                    ),
                  });
                }}
              />
            </Suspense>
          </PropertiesPanelShell>
        ) : !commentsOpen && propertiesOpen ? (
          <EditorProperties
            resolveCanvas={resolveCanvas}
            isMainComponent={(instanceCounts.get(doc?.canvasId) ?? 0) > 0}
            engine={engine}
            object={propertyObject}
            onDeleteCanvas={
              nodeIds.length > 1 && !doc?.isCanvasRoot
                ? () => {
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(
                        new CustomEvent("editor:request-delete-canvas", {
                          detail: { nodeId: focusedId },
                        }),
                      );
                    }
                  }
                : null
            }
            onCreateComponent={
              canCreateComponent ? handleCreateComponent : null
            }
            onDetachInstance={handleDetachInstance}
            onRemoveBackground={() => void removeBackground()}
            removeBackgroundBusy={maskBusy}
            imageAiActions={{
              onOutpaint: () => {
                if (typeof window !== "undefined" && propertyObject?.id) {
                  window.dispatchEvent(
                    new CustomEvent("editor:request-outpaint", {
                      detail: { nodeId: propertyObject.id },
                    }),
                  );
                }
              },
              onUpscale: (scale) => void upscaleImage(scale),
              upscaleBusy,
              onAutoEnhance: () => runAutoEnhance(focusedId),
              onPortraitRetouch: (strengths) =>
                runPortraitRetouch(focusedId, strengths),
              portraitRetouchBusy: retouchBusy,
              onSplitLayers: splitLayers,
              splitLayersBusy,
              onVectorize: vectorizeLocal,
              vectorizeBusy: vectorizingLocal,
              vectorizeProgress: vectorizingProgress,
              onImageTo3d: () => void runDirectImageTo3d(),
              onImageTo3dSettings: openImageTo3dSettings,
              imageTo3dBusy,
            }}
            parentLayout={parentLayout}
            parentIsFrame={parentIsFrame}
            parentNode={parentNode}
            colorVariableActions={colorVariableActions}
            styleActions={styleActions}
            index={activeIndex}
            selectionCount={
              isFrameSelected ? 1 : selectedGroup ? 1 : selectedIds.length
            }
            selectedNodes={
              isFrameSelected && frameObject
                ? [frameObject]
                : !selectedGroup && selectedIds.length > 1
                  ? layers.filter((node) => selectedIds.includes(node.id))
                  : []
            }
            tool={tool}
            onTransformMode={(mode) => engine?.setTool(mode)}
            puppetPinId={puppetPinId}
            puppetPins={selected?.puppetPins ?? []}
            puppetRotation={puppetRotation}
            onRotatePuppetPin={(deg) =>
              engine?.setPuppetPinRotation?.(puppetPinId, deg)
            }
            onMovePuppetPinDepth={(dir) =>
              engine?.movePuppetPinDepth?.(puppetPinId, dir)
            }
            onTogglePuppetPinFixed={() =>
              engine?.togglePuppetPinFixed?.(puppetPinId)
            }
            toolProps={{
              color,
              onColor: (next) => {
                if (tool === TOOL.GRADIENT && engine?.getGradientToolState?.()) {
                  engine.setGradientToolStopColor(next);
                }
                engine?.setColor(next);
              },
              onPickColor: () => engine?.setTool(TOOL.DROPPER),
              onAddFramePreset: (preset) => {
                if (!engine) return;
                const point = engine.toDocPoint?.(window.innerWidth / 2, window.innerHeight / 2) ?? { x: 100, y: 100 };
                const node = engine.addFrameAt?.(
                  { x: Math.round(point.x - preset.w / 2), y: Math.round(point.y - preset.h / 2) },
                  { width: preset.w, height: preset.h, name: preset.name || "Frame" },
                );
                if (node?.id) {
                  engine.selectExactly?.([node.id]);
                  engine.commit?.("editor.pointer.draw");
                  engine.setTool?.(TOOL.SELECT);
                }
              },
              backgroundColor: engine?.getToolBackgroundColor?.() ?? "#000000",
              onBackgroundColor: (next) => engine?.setToolBackgroundColor?.(next),
              swapColorsRef,
              brushWidth:
                tool === TOOL.REGION && engine?.getRegionMode?.() === "remove"
                  ? (engine?.getRemoveBrushSize?.() ?? 48)
                  : engine?.getBrushWidth(),
              onBrushWidth: (next) => {
                // Region Remove paints with its own brush — size that one,
                // never the annotation brush.
                if (
                  tool === TOOL.REGION &&
                  engine?.getRegionMode?.() === "remove"
                ) {
                  engine?.setRemoveBrushSize?.(next);
                  return;
                }
                engine?.setBrushWidth(next);
              },
              brushHardness: engine?.getBrushHardness(),
              onBrushHardness: (next) => engine?.setBrushHardness(next),
              brushOpacity: engine?.getBrushOpacity?.() ?? 1,
              onBrushOpacity: (next) => engine?.setBrushOpacity?.(next),
              brushMode: engine?.getBrushMode?.() ?? "normal",
              onTool: runTool,
              onBrushMode: (next) => engine?.setBrushMode?.(next),
              brushFlow: engine?.getBrushFlow?.() ?? 1,
              onBrushFlow: (next) => engine?.setBrushFlow?.(next),
              brushSmoothing: engine?.getBrushSmoothing?.() ?? 0,
              onBrushSmoothing: (next) => engine?.setBrushSmoothing?.(next),
              brushStrength: engine?.getBrushStrength?.() ?? 0.5,
              onBrushStrength: (next) => engine?.setBrushStrength?.(next),
              brushExposure: engine?.getBrushExposure?.() ?? 0.5,
              onBrushExposure: (next) => engine?.setBrushExposure?.(next),
              brushTonalRange: engine?.getBrushTonalRange?.() ?? "midtones",
              onBrushTonalRange: (range) => engine?.setBrushTonalRange?.(range),
              brushProtectLuminosity:
                engine?.getBrushProtectLuminosity?.() ?? false,
              onBrushProtectLuminosity: (next) =>
                engine?.setBrushProtectLuminosity?.(next),
              brushSaturating: engine?.getBrushSaturating?.() ?? true,
              onBrushSaturating: (next) => engine?.setBrushSaturating?.(next),
              brushPreset: engine?.getBrushPreset?.() ?? "medium_round",
              onBrushPreset: (next) => engine?.setBrushPreset?.(next),
              pressureSize: engine?.getPressureSize?.() ?? false,
              onPressureSize: (next) => engine?.setPressureSize?.(next),
              pressureOpacity: engine?.getPressureOpacity?.() ?? false,
              onPressureOpacity: (next) => engine?.setPressureOpacity?.(next),
              brushRoundness: engine?.getBrushRoundness?.() ?? 1,
              onBrushRoundness: (next) => engine?.setBrushRoundness?.(next),
              brushAngle: engine?.getBrushAngle?.() ?? 0,
              onBrushAngle: (next) => engine?.setBrushAngle?.(next),
              healingMode: engine?.getHealingMode?.() ?? "aiRepair",
              onHealingMode: (mode) => engine?.setHealingMode?.(mode),
              cloneAligned: engine?.getCloneAligned?.() ?? false,
              onCloneAligned: (next) => engine?.setCloneAligned?.(next),
              cloneSource: engine?.getCloneSource?.() ?? null,
              brushBlendMode: engine?.getBrushBlendMode?.() ?? "normal",
              onBrushBlendMode: (mode) => engine?.setBrushBlendMode?.(mode),
              penAnchorType: engine?.getPenAnchorType?.() ?? "corner",
              onPenAnchorType: (mode) => {
                engine?.setPenAnchorType?.(mode);
                if (engine?.penEdit) engine?.convertActiveAnchor?.(mode);
              },
              penMode: engine?.getPenMode?.() ?? "shape",
              onPenMode: (mode) => engine?.setPenMode?.(mode),
              penStrokeWidth: engine?.getPenStrokeWidth?.() ?? 1,
              onPenStrokeWidth: (next) => engine?.setPenStrokeWidth?.(next),
              penCurveTension: engine?.getPenCurveTension?.() ?? 1,
              onPenCurveTension: (next) => engine?.setPenCurveTension?.(next),
              wandTolerance: engine?.getWandTolerance?.() ?? 32,
              onWandTolerance: (next) => engine?.setWandTolerance?.(next),
              wandContiguous: engine?.getWandContiguous?.() ?? true,
              onWandContiguous: (next) => engine?.setWandContiguous?.(next),
              wandAntiAlias: engine?.getWandAntiAlias?.() ?? true,
              onWandAntiAlias: (next) => engine?.setWandAntiAlias?.(next),
              wandSampleAll: engine?.getWandSampleAll?.() ?? false,
              onWandSampleAll: (next) => engine?.setWandSampleAll?.(next),
              wandSampleSize: engine?.getWandSampleSize?.() ?? 0,
              onWandSampleSize: (next) => engine?.setWandSampleSize?.(next),
              dropperSampleSize: engine?.getDropperSampleSize?.() ?? 0,
              onDropperSampleSize: (next) =>
                engine?.setDropperSampleSize?.(next),
              dropperSource: engine?.getDropperSource?.() ?? "current",
              onDropperSource: (next) => engine?.setDropperSource?.(next),
              showSampleRing: engine?.getShowSampleRing?.() ?? true,
              onShowSampleRing: (next) => engine?.setShowSampleRing?.(next),
              selectionMode: engine?.getSelectionMode?.() ?? "replace",
              onSelectionMode: (mode) => engine?.setSelectionMode?.(mode),
              regionTarget: engine?.getRegionTarget?.() ?? "all",
              onRegionTarget: (mode) => engine?.setRegionTarget?.(mode),
              regionMode: engine?.getRegionMode?.() ?? "object",
              hasSelection: Boolean(
                engine?.getPixelSelection?.()?.contours?.length,
              ),
              selectionFeather:
                engine?.getSelectionFeather?.() ??
                engine?.getPixelSelection?.()?.feather ??
                0,
              onFeatherSelection: (radius) => {
                engine?.setSelectionFeather?.(radius);
              },
              onModifySelection: (amount, operation) => {
                if (!(amount > 0)) return;
                if (operation === "expand")
                  void engine?.modifyPixelSelection?.(amount, { expand: true });
                else if (operation === "contract")
                  void engine?.modifyPixelSelection?.(amount, {
                    expand: false,
                  });
                else if (operation === "border")
                  void engine?.borderPixelSelection?.(amount);
                else if (operation === "smooth")
                  void engine?.smoothPixelSelection?.(amount);
              },
              onRefineEdge: () => {
                if (localMattingSupported) void runLassoCutout();
              },
              onSelectSubject: () => {
                void selectSubject();
              },
              onInvertSelection: () => {
                void engine?.invertPixelSelection?.();
              },
              onClearSelection: () => {
                engine?.clearPixelSelection?.();
              },
              onTransformSelection: () => {
                engine?.beginSelectionTransform?.();
              },
              onFillSelection: () => {
                // Stage-1 UI path: the same table-driven command the agent
                // tools send through editor_command_bridge.
                void executeEditorCommand("fill_selection", engine, {
                  targetNodeId: focusedId,
                }).catch((err) => {
                  if (err?.code !== "NO_SELECTION") {
                    console.error("fill selection failed", err);
                  }
                });
              },
              onAiRepaintSelection: (prompt) => {
                void runSelectionRepaint(prompt);
              },
              aiRepainting: selectionRepaintBusy,
              selectionTransforming: Boolean(engine?.getSelectionTransform?.()),
              onApplyTransformSelection: () => {
                void engine?.applySelectionTransform?.();
              },
              onCancelTransformSelection: () => {
                engine?.cancelSelectionTransform?.();
              },
              marqueeRatio: engine?.getMarqueeRatio?.() ?? null,
              onMarqueeRatio: (ratio) => engine?.setMarqueeRatio?.(ratio),
              marqueeMode: engine?.getMarqueeMode?.() ?? "rect",
              onMarqueeMode: (mode) => engine?.setMarqueeMode?.(mode),
              magneticLassoSettings: engine?.getMagneticLassoSettings?.() ?? {
                width: 64,
                contrast: 50,
                frequency: 57,
              },
              onMagneticLassoSetting: (name, value) => {
                const setters = {
                  width: engine?.setMagneticLassoWidth,
                  contrast: engine?.setMagneticLassoContrast,
                  frequency: engine?.setMagneticLassoFrequency,
                };
                setters[name]?.(value);
              },
              onSelectMode: (mode) => {
                const item = marqueeItemForMode(mode);
                if (!item) return;
                if (item.toolId === TOOL.MARQUEE) {
                  engine?.setMarqueeMode?.(mode);
                }
                engine?.setTool?.(item.toolId);
              },
              cropRatio: engine?.getCropRatio?.() ?? null,
              onCropRatio: (ratio) => engine?.setCropRatio?.(ratio),
              onResetCrop: () => engine?.resetCrop?.(),
              cropMode: engine?.getCropMode?.() ?? "free",
              imageCropMode: Boolean(engine?.isImageCrop?.()),
              onCropMode: (mode) => engine?.setCropMode?.(mode),
              cropWidth: engine?.getCropSize?.()?.width ?? 0,
              cropHeight: engine?.getCropSize?.()?.height ?? 0,
              onCropSize: (width, height) =>
                engine?.setCropSize?.(width, height),
              cropAngle: engine?.getCropAngle?.() ?? 0,
              onCropAngle: (angle) => engine?.setCropAngle?.(angle),
              onAutoCrop: runSmartCrop,
              onApplyCrop: () => {
                engine?.applyCrop?.();
                engine?.setTool?.(TOOL.SELECT);
              },
              onApplyDestructiveCrop: () => {
                engine?.applyDestructiveCrop?.();
                engine?.setTool?.(TOOL.SELECT);
              },
              onCancelCrop: () => {
                engine?.cancelCrop?.();
                engine?.setTool?.(TOOL.SELECT);
              },
              arrowSize: selected?.arrowSize ?? (engine?.getArrowSize?.() ?? 24),
              onArrowSize: (size) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { arrowSize: size });
                else engine?.setArrowSize?.(size);
              },
              arrowStart: selected?.arrowStart ?? (engine?.getArrowStart?.() ?? false),
              onArrowStart: (val) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { arrowStart: val });
                else engine?.setArrowStart?.(val);
              },
              arrowEnd: selected?.arrowEnd ?? engine?.getArrowEnd?.() ?? true,
              onArrowEnd: (val) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { arrowEnd: val });
                engine?.setArrowEnd?.(val);
              },
              strokeWidth: selected?.strokeWidth ?? (engine?.getStrokeWidth?.() ?? 0),
              onStrokeWidth: (val) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { strokeWidth: val });
                engine?.setStrokeWidth?.(val);
              },
              shapeStrokeColor: engine?.getShapeStrokeColor?.() ?? "#FFFFFF",
              onShapeStrokeColor: (val) => engine?.setShapeStrokeColor?.(val),
              shapeOpacity: engine?.getShapeOpacity?.() ?? 1,
              onShapeOpacity: (val) => engine?.setShapeOpacity?.(val),
              strokeStyle: selected
                ? (selected.strokeDash && selected.strokeDash !== "solid" ? "dashed" : "solid")
                : (engine?.getShapeStrokeDash?.() === "dashed" ? "dashed" : "solid"),
              onStrokeStyle: (style) => {
                if (selected?.id) {
                  (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, {
                    strokeDash: style === "dashed" ? [6, 4] : "solid",
                  });
                } else {
                  engine?.setShapeStrokeDash?.(style);
                }
              },
              cornerRadius: selected?.cornerRadius ?? selected?.radius ?? 0,
              onCornerRadius: (val) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { cornerRadius: val });
              },
              cornerType: selected?.cornerType || "round",
              onCornerType: (type) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { cornerType: type });
              },
              sides: selected?.spikes ?? selected?.sides ?? 5,
              onSides: (val) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { spikes: val, sides: val });
              },
              starRatio: selected?.ratio ?? 0.5,
              onStarRatio: (val) => {
                if (selected?.id) (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { ratio: val });
              },
              // Text Tool properties (Affinity Style). Without a selected text
              // layer these edit the pending style used by the next text node.
              fontFamily: selected?.fontFamily ?? engine?.getDefaultFontFamily?.() ?? "Inter",
              onFontFamily: (family) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { fontFamily: family });
                else engine?.setDefaultFontFamily?.(family);
              },
              fontWeight: selected?.fontWeight ?? engine?.getDefaultFontWeight?.() ?? "normal",
              onFontWeight: (weight) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { fontWeight: weight });
                else engine?.setDefaultFontWeight?.(weight);
              },
              fontSize: selected?.fontSize ?? engine?.getDefaultFontSize?.() ?? 32,
              onFontSize: (sz) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { fontSize: sz });
                else engine?.setDefaultFontSize?.(sz);
              },
              italic: selected?.italic ?? engine?.getDefaultItalic?.() ?? false,
              onItalic: (val) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { italic: val });
                else engine?.setDefaultItalic?.(val);
              },
              underline: selected?.underline ?? engine?.getDefaultUnderline?.() ?? false,
              onUnderline: (val) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { underline: val });
                else engine?.setDefaultUnderline?.(val);
              },
              align: selected?.align ?? engine?.getDefaultAlign?.() ?? "left",
              onAlign: (val) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { align: val });
                else engine?.setDefaultAlign?.(val);
              },
              lineHeight: selected?.lineHeight ?? engine?.getDefaultLineHeight?.() ?? 1.25,
              onLineHeight: (val) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { lineHeight: val });
                else engine?.setDefaultLineHeight?.(val);
              },
              letterSpacing: selected?.letterSpacing ?? engine?.getDefaultLetterSpacing?.() ?? 0,
              onLetterSpacing: (val) => {
                if (selected?.id && selected.kind === "text") (engine?.updateNodeCoalesced ?? engine?.updateNode)?.(selected.id, { letterSpacing: val });
                else engine?.setDefaultLetterSpacing?.(val);
              },
              // Gradient & Fill properties (Affinity Style)
              gradientType: engine?.getGradientToolState?.()?.type ?? "linear",
              onGradientType: (type) => engine?.setGradientToolType?.(type),
              gradientStops: engine?.getGradientToolState?.()?.stops ?? null,
              onGradientStops: (stops) => engine?.setGradientToolStops?.(stops),
              gradientAngle: engine?.getGradientToolState?.()?.angle ?? 135,
              onGradientAngle: (angle) => engine?.setGradientToolAngle?.(angle),
              gradientActiveStop: engine?.getGradientToolState?.()?.activeStopIndex ?? 0,
              onGradientActiveStop: (index) => engine?.setGradientToolActiveStop?.(index),
              onApplyGradientTool: () => engine?.applyGradientTool?.(),
              fillOpacity: engine?.getFillOpacity?.() ?? 1,
              onFillOpacity: (value) => engine?.setFillOpacity?.(value),
              gradientOpacity: engine?.getGradientOpacity?.() ?? 1,
              onGradientOpacity: (value) => engine?.setGradientOpacity?.(value),
              fillTolerance: engine?.getFillTolerance?.() ?? 32,
              onFillTolerance: (val) => engine?.setFillTolerance?.(val),
              fillContiguous: engine?.getFillContiguous?.() ?? true,
              onFillContiguous: (val) => engine?.setFillContiguous?.(val),
              fillSampleAll: engine?.getFillSampleAll?.() ?? false,
              onFillSampleAll: (val) => engine?.setFillSampleAll?.(val),
              onReverseGradient: () => engine?.reverseGradient?.(),
              lassoSaved: lasso?.pending,
              lassoBusy,
              localMattingSupported,
              onLassoCutout: () => {
                if (localMattingSupported) void runLassoCutout();
              },
              onLassoEraseInside: () => void runLasso("eraseInside"),
              onLassoKeepInside: () => void runLasso("keepInside"),
              onLassoCancel: () => engine?.cancelLasso(),
              grayscaleOnly: Boolean(maskEdit),
            }}
            penEditing={Boolean(engine?.penEdit)}
            onConvertAnchor={(mode) => engine?.convertActiveAnchor?.(mode)}
            onDeleteAnchor={() => engine?.deleteActiveAnchor?.()}
            swapSide={sidePanelSwap}
            onToggleSide={toggleSwapPanels}
            onClosePanels={() => setPanelsHidden(true)}
            mobileExpanded={mobilePropertiesExpanded}
            onMobileToggleExpanded={toggleMobilePropertiesExpanded}
            onLayout={
              engine?.layoutSelection && (selected || selectedIds.length >= 1)
                ? (layout, argument) =>
                    engine?.layoutSelection(layout, argument)
                : null
            }
            onCombine={
              canCombineSelection
                ? (operation) => engine?.combineSelected(operation)
                : null
            }
            docSize={canvasBackgroundSelected ? null : doc}
            isBackground={canvasBackgroundSelected}
            backgroundColor={canvasBackgroundColor}
            onSetDocumentSize={applyPageResize}
            framePosition={layoutById.get(focusedId) ?? null}
            onSetFramePosition={(x, y) => {
              const layout = layoutById.get(focusedId);
              if (layout) setEditorArtboardLayout(focusedId, { ...layout, x, y });
            }}
            onSetBackgroundColor={setCanvasBackgroundColor}
            maskActions={
              selected &&
              selected.kind !== "region" &&
              selected.kind !== "adjustment" &&
              selected.kind !== "group"
                ? {
                    busy: maskBusy,
                    error: maskError,
                    progress: maskProgress,
                    supported: autoMaskSupported,
                    hasMask: Boolean(selected.maskId),
                    editing: maskEdit?.nodeId === selected.id ? maskEdit : null,
                    onAddMask: () => engine?.addMaskToSelected(),
                    onRemove: removeBackground,
                    onClear: () => engine?.clearMask(selected.id),
                    onEditToggle: () => {
                      if (maskEdit?.nodeId === selected.id) {
                        engine?.endMaskEdit();
                      } else {
                        engine?.beginMaskEdit(selected.id);
                        engine?.setTool(TOOL.BRUSH);
                      }
                    },
                    onMode: (mode) => engine?.setMaskMode(mode),
                    onSize: (size) => engine?.setMaskBrushSize(size),
                    onFeather: (radius) =>
                      void engine?.featherMask(selected.id, radius),
                    onRefine: (op, amount) =>
                      void engine?.refineMask(selected.id, op, amount),
                    onQuickMask: () => void engine?.quickMaskFromSelection(),
                    hasSelection:
                      engine?.getPixelSelection?.()?.nodeId === selected.id,
                    onInvert: () => void engine?.invertMask(selected.id),
                  }
                : null
            }
            compareActions={
              selected?.kind === "image"
                ? {
                    pressed: comparing,
                    onPress: () => {
                      setComparing(true);
                      engine?.setBypassAdjustments(true);
                    },
                    onRelease: () => {
                      setComparing(false);
                      engine?.setBypassAdjustments(false);
                    },
                  }
                : null
            }
            transformActions={
              selected?.kind === "image"
                ? {
                    pending: engine?.isTransformPending(selected.id) ?? false,
                    onTransform: (kind) =>
                      engine?.transformNodeBitmap(selected.id, kind),
                  }
                : null
            }
            getBitmap={
              selected?.kind === "image" ||
              selected?.kind === "video" ||
              selected?.kind === "model3d"
                ? getNodeBitmap
                : null
            }
            onMutate={(patch) => {
              if (selectedGroup) {
                if (
                  selectedGroup.isFrame &&
                  engine?.updateFrameNode &&
                  ["x", "y", "width", "height"].some((key) => key in patch)
                ) {
                  engine.updateFrameNode(selectedGroup.id, patch, { commit: false });
                  return;
                }
                engine?.updateNode(selectedGroup.id, patch, { commit: false });
                return;
              }
              if (isFrameSelected) {
                handleMutateFrame(patch, { commit: false });
                return;
              }
              if (!selected) return;
              // The engine owns frame geometry and descendant constraints as one edit.
              if (selected.isFrame && selectedIds.length === 1 && engine?.updateFrameNode &&
                  ["x", "y", "width", "height"].some((key) => key in patch)) {
                engine.updateFrameNode(selected.id, patch, { commit: false });
                return;
              }
              // With several layers selected an edit reaches every selected
              // layer of the same kind (plan 1.9): a text-style patch must
              // not land on an image layer in a mixed selection.
              const ids =
                selectedIds.length > 1
                  ? layers
                      .filter(
                        (node) =>
                          selectedIds.includes(node.id) &&
                          node.kind === selected.kind,
                      )
                      .map((node) => node.id)
                  : [selected.id];
              // A resize patch from Transform includes the primary node's
              // absolute x/y. Broadcasting it verbatim stacks every selected
              // layer at one point, so other layers keep their own origin and
              // only receive the size change.
              for (const id of ids) {
                const nextPatch =
                  ids.length > 1
                    ? patchForMultiResize(patch, { primary: id === selected.id })
                    : patch;
                engine?.updateNode(id, nextPatch, { commit: false });
              }
            }}
            onCommit={() => {
              if (isFrameSelected) {
                engine?.commit?.("editor.frame.update");
                return;
              }
              engine?.commit("editor.history.entry.layer");
            }}
          />
        ) : null}

                {otherMediaErrorText ? (
          <p
            role="alert"
            className="absolute left-1/2 top-16 z-[65] max-w-[min(32rem,90vw)] -translate-x-1/2 rounded-xl bg-rose-500/10 px-3 py-2 text-[11px] text-rose-400 shadow-pop"
          >
            {otherMediaErrorText}
          </p>
        ) : null}
        {mediaImportBusy || mediaImportError ? (
          <p
            role={mediaImportError ? "alert" : "status"}
            className={`absolute left-1/2 top-16 z-[66] max-w-[min(32rem,90vw)] -translate-x-1/2 rounded-xl px-3 py-2 text-[11px] shadow-pop ${mediaImportError ? "bg-rose-500/10 text-rose-400" : "bg-neutral-900 text-neutral-200"}`}
          >
            {mediaImportError || t("editor.media.importing")}
          </p>
        ) : null}

        {layersPanelShown ? (
          <EditorLayers
            onPointerEnter={keepHoveredPanels}
            onPointerLeave={scheduleHideHoveredPanels}
            assetEngine={engine}
            canvasPages={canvasPages}
            selectedCanvasIds={selectedCanvasIds}
            activeCanvasId={focusedId}
            onFocusCanvas={handleFocusCanvas}
            onSelectCanvasLayer={handleSelectCanvasLayer}
            onOpenCanvasInstance={openCanvasSource}
            resolveCanvas={resolveCanvas}
            selectedInstanceChild={selectedInstanceChild}
            onSelectInstanceChild={selectInstanceChild}
            objects={layers}
            activeIndex={activeIndex}
            selectedIds={selectedIds}
            selectedGroupId={selectedGroup?.id ?? null}
            backgroundColor={canvasBackgroundColor}
            isBackgroundSelected={canvasBackgroundSelected}
            isolationGroupId={isolationGroupId}
            swapSide={swapPanels}
            onToggleSide={toggleSwapPanels}
            onClosePanels={() => setPanelsHidden(true)}
            mobileExpanded={mobileLayersExpanded}
            onMobileToggleExpanded={toggleMobileLayersExpanded}
            onSelect={(index) => {
              setCanvasBackgroundSelected(false);
              setSelectedInstanceChild(null);
              const layer = layers[index];
              if (!layer) return;
              engine?.selectExactly([layer.id]);
              if (
                isNarrow &&
                (layer.kind === "frame" || layer.isFrame || layer.frame)
              ) {
                engine?.zoomToSelection?.([layer]);
              }
            }}
            onToggleSelect={(index) => {
              setCanvasBackgroundSelected(false);
              setSelectedInstanceChild(null);
              const layer = layers[index];
              if (!layer) return;
              if (isFolderSelectionRow(layer)) {
                engine?.toggleSelect(layer.id);
              } else {
                engine?.toggleExactly(layer.id);
              }
            }}
            onSelectExactly={(ids) => {
              setCanvasBackgroundSelected(false);
              setSelectedInstanceChild(null);
              engine?.selectExactly(ids);
            }}
            onSelectBackground={() => {
              setSelectedInstanceChild(null);
              setCanvasBackgroundSelected(true);
              engine?.selectExactly?.([]);
            }}
            onSelectGroup={(id) => {
              setCanvasBackgroundSelected(false);
              setSelectedInstanceChild(null);
              engine?.selectGroup(id);
            }}
            onEnterGroup={(id) => engine?.enterGroup?.(id)}
            onToggle={(index) =>
              engine?.updateNode(layers[index].id, {
                visible: !layers[index].visible,
              })
            }
            onToggleLock={(index) => engine?.toggleLockNode(layers[index].id)}
            onToggleLockTransparency={(index) =>
              engine?.setLockTransparency(
                layers[index].id,
                !layers[index].lockTransparency,
              )
            }
            onToggleLockPosition={(index) =>
              engine?.setLockPosition(
                layers[index].id,
                !layers[index].lockPosition,
              )
            }
            onToggleLockImagePixels={(index) =>
              engine?.setLockImagePixels(
                layers[index].id,
                !layers[index].lockImagePixels,
              )
            }
            onReorder={(id, targetIndex, primaryId) =>
              engine?.reorderNodeTo(id, targetIndex, primaryId)
            }
            onReorderGroup={(id, targetIndex) =>
              engine?.reorderGroupTo(id, targetIndex)
            }
            onRemove={(index) => engine?.removeNode(layers[index].id)}
            onRemoveMask={(id) => engine?.clearMask(id)}
            onDeleteSelected={() => engine?.deleteSelected()}
            onRename={(index, name) =>
              engine?.updateNode(layers[index].id, { name: name ?? undefined })
            }
            onLayerToFront={(index) => engine?.moveToFront(layers[index].id)}
            onLayerToBack={(index) => engine?.moveToBack(layers[index].id)}
            onRasterize={(index) => engine?.rasterizeNode(layers[index].id)}
            onConvertToPath={(id) => engine?.convertSelectedToPath?.(id)}
            onDuplicateLayer={(index) => {
              if (!engine) return;
              const layer = layers[index];
              if (!layer) return;
              if (isFolderSelectionRow(layer)) {
                engine.selectGroup(layer.id);
              } else {
                engine.selectExactly([layer.id]);
              }
              engine.duplicateSelected();
            }}
            onMutate={(id, patch) =>
              engine?.updateNode(id, patch, { commit: false })
            }
            onCommit={() => engine?.commit("editor.history.entry.layer")}
            onGroupSelected={() => engine?.groupSelection()}
            canGroupSelected={engine?.canGroupSelection() ?? false}
            onCombineSelected={(operation) =>
              engine?.combineSelected(operation)
            }
            canCombineSelected={engine?.canCombineSelection?.() ?? false}
            onClipInto={(sourceId, targetId) =>
              engine?.clipNodeInto(sourceId, targetId)
            }
            onMoveIntoGroup={(id, groupId) =>
              engine?.moveIntoGroup(id, groupId)
            }
            onMoveNodeToRoot={(id, rootIndex) =>
              engine?.moveNodeToRoot(id, rootIndex)
            }
            getBitmap={getNodeBitmap}
            getNodeMask={getNodeMask}
            maskEdit={maskEdit}
            onBeginMaskEdit={(id) => {
              engine?.beginMaskEdit(id);
              engine?.setTool(TOOL.BRUSH);
            }}
            onEndMaskEdit={() => engine?.endMaskEdit()}
            onAddAdjustmentLayer={(kind) => {
              const starter = starterAdjustment(kind);
              const selected = engine?.getSelected?.();
              if (selected && selected.kind !== "region") {
                engine?.updateNode(selected.id, {
                  adjustments: {
                    ...(selected.adjustments ?? {}),
                    [kind]: starter,
                  },
                });
                engine?.commit?.();
              } else {
                const name = t(adjustmentLabelKey(kind));
                engine?.addAdjustmentLayer(kind, { [kind]: starter }, name);
              }
              requestOpenEffectPopover({ kind, isEffect: false });
            }}
            onAddLayer={() => {
              const name = t("editor.layer.defaultName", {
                index: layers.length + 1,
              });
              engine?.addNewLayer(name);
            }}
            onAddMask={() => {
              engine?.addMaskToSelected();
            }}
          />
        ) : null}

        {historyPanelOpen && !commentsOpen ? (
          <Suspense fallback={null}>
            <EditorHistoryPanel
              onPointerEnter={keepHoveredPanels}
              onPointerLeave={scheduleHideHoveredPanels}
              canUndo={engine?.canUndo() ?? false}
              canRedo={engine?.canRedo() ?? false}
              entries={engine?.getHistoryEntries?.() ?? []}
              currentIndex={engine?.getCurrentHistoryIndex?.() ?? -1}
              onJumpTo={(idx) => void engine?.jumpToHistory?.(idx)}
              swapSide={sidePanelSwap}
              onToggleSide={toggleSwapPanels}
            onClosePanels={() => setPanelsHidden(true)}
              mobileExpanded={mobilePropertiesExpanded}
              onMobileToggleExpanded={toggleMobilePropertiesExpanded}
              onUndo={presentationHistory.undo}
              onRedo={presentationHistory.redo}
              documentId={useDesignStore.getState().filePath || useDesignStore.getState().fileName || "untitled-doc"}
              onCaptureSnapshot={async () => {
                const res = await buildProjectVooFile({
                  store: useDesignStore.getState(),
                  enginesRef,
                  snapshotsRef,
                });
                return {
                  vooFile: res.vooFile,
                  preview: res.primaryPreview,
                  layerCount: res.primaryDoc?.nodes?.length ?? 0,
                };
              }}
              onRestoreSnapshot={async (vooFile) => {
                if (!vooFile) return;
                const label = useDesignStore.getState().fileName || "Restored version";
                const name = /\.voo$/i.test(label) ? label : label + ".voo";
                const bytes = vooFile instanceof Uint8Array ? vooFile : encodeVooBinary(vooFile);
                await openVooDocument(new File([bytes], name));
              }}
            />
          </Suspense>
        ) : null}

        {(
          <EditorToolbar
            variant={workbench.toolbar === "motion" ? "motion" : "design"}
            tool={tool}
            onTool={runTool}
            onPlaceMedia={openMediaPicker}
            commentsEnabled={!isNarrow}
            onRemoveBackground={() => void removeBackground()}
            removeBackgroundBusy={maskBusy}
            onImageTo3d={() => void runDirectImageTo3d()}
            selectedNode={engine?.getSelected()}
            selectedNodes={engine?.getSelectedNodes?.() ?? []}
            snapping={snappingEnabled}
            onToggleSnapping={toggleSnapping}
            onFlipHorizontal={() => {
              void engine?.flipHorizontal?.();
              bump();
            }}
            onFlipVertical={() => {
              void engine?.flipVertical?.();
              bump();
            }}
            onRotateClockwise={() => {
              void engine?.rotateClockwise?.();
              bump();
            }}
            onRotateCounterClockwise={() => {
              void engine?.rotateCounterClockwise?.();
              bump();
            }}
            canCombine={canCombineSelection || engine?.getSelected()?.kind === "boolean"}
            onCombine={(op) => {
              engine?.combineSelected?.(op);
              bump();
            }}
            selectedBooleanOp={engine?.getSelected()?.kind === "boolean" ? engine.getSelected().operation : null}
            onAlign={(type) => {
              engine?.layoutSelection?.(alignNodes, type);
              bump();
            }}
            onDistribute={(axis) => {
              engine?.layoutSelection?.(distributeNodes, axis);
              bump();
            }}
            onMoveToFront={() => {
              const ids = engine?.getSelectedIds?.() ?? (engine?.getSelected() ? [engine.getSelected().id] : []);
              if (ids.length) {
                engine?.moveToFront?.(ids);
                bump();
              }
            }}
            onMoveForward={() => {
              const ids = engine?.getSelectedIds?.() ?? (engine?.getSelected() ? [engine.getSelected().id] : []);
              if (ids.length) {
                for (const id of ids) engine?.reorderNode?.(id, "up");
                bump();
              }
            }}
            onMoveBackward={() => {
              const ids = engine?.getSelectedIds?.() ?? (engine?.getSelected() ? [engine.getSelected().id] : []);
              if (ids.length) {
                for (const id of ids) engine?.reorderNode?.(id, "down");
                bump();
              }
            }}
            onMoveToBack={() => {
              const ids = engine?.getSelectedIds?.() ?? (engine?.getSelected() ? [engine.getSelected().id] : []);
              if (ids.length) {
                engine?.moveToBack?.(ids);
                bump();
              }
            }}
            canConvertToCurves={Boolean(engine?.getSelected() && !["path", "image", "group", "frame"].includes(engine.getSelected().kind))}
            onConvertToCurves={() => {
              engine?.convertSelectedToPath?.();
              bump();
            }}
            regionMode={engine?.getRegionMode() ?? "object"}
            onRegionMode={(mode) => engine?.setRegionMode(mode)}
            healingMode={engine?.getHealingMode() ?? "aiRepair"}
            onHealingMode={(mode) => engine?.setHealingMode(mode)}
            marqueeMode={engine?.getMarqueeMode() ?? "rect"}
            onMarqueeMode={(mode) => engine?.setMarqueeMode(mode)}
            brushMode={engine?.getBrushMode?.() ?? "normal"}
            onBrushMode={(mode) => engine?.setBrushMode?.(mode)}
          />
        )}

        {workbench.pieMenu && pieMenu ? (
          <EditorPieMenu
            family={pieMenu.family}
            triggerCode={pieMenu.triggerCode}
            position={pieMenu.position}
            tool={tool}
            marqueeMode={engine?.getMarqueeMode() ?? "rect"}
            brushMode={engine?.getBrushMode() ?? "normal"}
            healingMode={engine?.getHealingMode() ?? "aiRepair"}
            onTool={runTool}
            onMarqueeMode={(mode) => engine?.setMarqueeMode(mode)}
            onBrushMode={(mode) => engine?.setBrushMode(mode)}
            onHealingMode={(mode) => engine?.setHealingMode(mode)}
            onPlaceMedia={openMediaPicker}
            onClose={() => setPieMenu(null)}
          />
        ) : null}

        {motionOpen && engine && doc && (
          <Suspense fallback={null}>
            <EditorMotionTimeline
              key={focusedId}
              engine={engine}
              doc={doc}
              selectedNode={selected}
              playing={motionPlaying}
              onPlayingChange={setMotionPlaying}
              onClose={() => {
                setMotionPlaying(false);
                setMotionOpen(false);
              }}
            />
          </Suspense>
        )}
        {framePreviewId && engine && doc && (
          <Suspense fallback={null}>
            <PrototypeRunner
              doc={doc}
              engine={engine}
              startFrameId={framePreviewId}
              inline
              resolveCanvas={resolveCanvas}
              onClose={() => setFramePreviewId(null)}
            />
          </Suspense>
        )}
        <EditorContextualTaskBarSlot
          focused={Boolean(focusedId && doc)}
          engine={engine}
          doc={doc}
          selected={selected}
          selectedIds={selectedIds}
          tool={tool}
          onRepaintNode={(target, prompt, options) => {
            if (target) void runRepaint(target, prompt, options);
          }}
          onRepaintSelection={(prompt) => void runSelectionRepaint(prompt)}
          repaintBusy={repaintBusy || selectionRepaintBusy}
          onOutpaintSubmit={(target, grownRect) => {
            if (target) void runOutpaint(target, grownRect);
          }}
          onAutoMask={removeBackground}
          autoMaskBusy={maskBusy}
          onAddAdjustmentLayer={(kind, isEffect) => {
            const target =
              engine?.getSelected?.() ||
              doc?.nodes?.find((item) => item.kind === "image");
            if (isEffect && target) {
              const starter = starterEffect(kind);
              engine?.updateNode(target.id, {
                effects: { ...(target.effects ?? {}), [kind]: starter },
              });
              engine?.commit?.();
            } else if (target && target.kind !== "region") {
              const starter = starterAdjustment(kind);
              engine?.updateNode(target.id, {
                adjustments: { ...(target.adjustments ?? {}), [kind]: starter },
              });
              engine?.commit?.();
              requestOpenEffectPopover({ kind, isEffect: false });
            } else {
              const starter = starterAdjustment(kind);
              engine?.addAdjustmentLayer(kind, { [kind]: starter }, t(adjustmentLabelKey(kind)));
              requestOpenEffectPopover({ kind, isEffect: false });
            }
          }}
          onApplyPreset={(preset) => {
            const target =
              engine?.getSelected?.() ||
              doc?.nodes?.find((item) => item.kind === "image");
            if (!target || !engine) return;
            const presetAdjustments = preset?.adjustments
              ? structuredClone(preset.adjustments)
              : structuredClone(preset);
            engine.updateNode(target.id, {
              adjustments: { ...(target.adjustments ?? {}), ...presetAdjustments },
            });
            engine.commit?.();
          }}
          getBitmap={getNodeBitmap}
          onUpscale={(scale) => void upscaleImage(scale)}
          upscaleBusy={upscaleBusy}
          onAutoEnhance={() => runAutoEnhance(focusedId)}
          onPortraitRetouch={(strengths) => runPortraitRetouch(focusedId, strengths)}
          portraitRetouchBusy={retouchBusy}
          onSplitLayers={splitLayers}
          splitLayersBusy={splitLayersBusy}
          onVectorize={vectorizeLocal}
          vectorizeBusy={vectorizingLocal}
          onImageTo3d={() => void runDirectImageTo3d()}
          onImageTo3dSettings={openImageTo3dSettings}
          imageTo3dBusy={imageTo3dBusy}
        />
        <div
          data-testid="editor-zoom-position"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-0"
        >
          <div
            data-testid="editor-status-bar"
            className="pointer-events-none absolute bottom-1 left-2 z-10 flex max-w-[45vw] items-center gap-3 overflow-hidden font-mono text-[10px] leading-none text-neutral-400"
          >
            <span
              ref={cursorReadoutRef}
              data-testid="editor-cursor-position"
              aria-label={t("editor.status.cursor")}
              title={t("editor.status.cursor")}
              className="tabular-nums"
            >
              –
            </span>
            <span data-testid="editor-selection-status" className="truncate">
              {selectedIds.length > 1
                ? t("editor.props.multiSelected", { count: selectedIds.length })
                : selected
                  ? selected.name || selected.kind
                  : t("editor.status.noSelection")}
            </span>
            <span
              data-testid="editor-save-status"
              role="status"
              aria-live="polite"
              className={documentDirty ? "text-amber-300" : ""}
            >
              {documentDirty ? t("editor.pages.unsaved") : t("common.saved")}
            </span>
          </div>
          <div className="pointer-events-auto relative h-0">
            <EditorZoom
              onAddCanvas={
                canvasType === "3d" && !multi ? () => handleAddCanvas() : null
              }
              zoom={multi ? cameraZoom : zoom}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={presentationHistory.undo}
              onRedo={presentationHistory.redo}
              onZoomIn={
                multi ? () => zoomSharedStep(1) : () => engine?.zoomStep(1)
              }
              onZoomOut={
                multi ? () => zoomSharedStep(-1) : () => engine?.zoomStep(-1)
              }
              onZoomReset={
                multi ? zoomSharedHundred : () => engine?.zoomToHundred?.()
              }
              onFit={multi ? fitAll : () => engine?.zoomToFit()}
              grid={grid}
              gridSize={grid?.size ?? lastGridSizeRef.current}
              snapToGrid={snapToGrid}
              onToggleSnapToGrid={toggleSnapToGrid}
              onSetGridSize={(size) => {
                lastGridSizeRef.current = size;
                if (typeof setSetting === "function") void setSetting(GRID_SIZE_SETTING, size);
                const next = { enabled: grid ? grid.enabled !== false : true, size };
                if (multi) {
                  for (const entry of enginesRef.current.values()) {
                    entry.engine?.setGrid?.(next);
                  }
                } else {
                  engine?.setGrid?.(next);
                }
                bump();
              }}
              onToggleGrid={() => {
                if (grid?.size) lastGridSizeRef.current = grid.size;
                const next = {
                  ...grid,
                  enabled: !grid || grid.enabled === false,
                  size: grid?.size ?? lastGridSizeRef.current,
                };
                if (multi) {
                  for (const entry of enginesRef.current.values()) {
                    entry.engine?.setGrid?.(next);
                  }
                } else {
                  engine?.setGrid?.(next);
                }
                bump();
              }}
              snapping={snappingEnabled}
              showRulers={showRulers}
              rulersAvailable={rulersVisible}
              onToggleRulers={toggleRulers}
              showGuides={showGuides}
              onToggleGuides={toggleGuides}
              canClearGuides={documentGuides.length > 0}
              onClearGuides={handleClearGuides}
              onImportMedia={openMediaPicker}
              panelsHidden={panelsHidden}
              onTogglePanels={togglePanels}
              onToggleSnapping={toggleSnapping}
            />
          </div>
        </div>

        <EditorStatusNotices
          savedNotice={savedNotice} exportNotice={exportNotice} applyError={applyError} importNotice={importNotice}
          persistQuota={persistQuota} setPersistQuota={setPersistQuota} imageActionError={imageActionError}
          imageActionPending={imageActionPending}
          aiErrorText={aiErrorText} setAiErrorText={setAiErrorText} splitLayersError={splitLayersError}
          aiRepairDownload={aiRepairDownload} engine={engine} mattingDownload={mattingDownload}
          downloadMattingModel={downloadMattingModel} cancelMattingModelDownload={cancelMattingModelDownload} regionHint={regionHint}
          regionHintTone={regionHintTone} regionHintFading={regionHintFading} t={t}
        />

        <SharedDocumentLoading />

        <div
          data-testid="canvas-notice-column"
          // Sit at the top-right, left of the properties/comments panel so the
          // bottom-left page switcher and comments toggle never cover a room
          // or offline notice.
          className="pointer-events-none absolute right-[20rem] top-4 z-40 flex flex-col gap-2 max-w-[min(360px,calc(100%-21rem))]"
        >
          <OfflineSessionNotice />
          <RoomProjectNotice />
        </div>

        <input
          ref={mediaInputRef}
          type="file"
          multiple
          accept={EDITOR_MEDIA_ACCEPT}
          // Rendered but invisible: a display:none file input does not raise
          // a picker when clicked, and the menu drives it programmatically.
          data-testid="editor-media-file-input"
          className="pointer-events-none absolute bottom-0 left-0 h-px w-px overflow-hidden opacity-0"
          aria-label={t("editor.menu.importMedia")}
          // The menu drives the picker programmatically; an invisible input
          // must not become a keyboard Tab stop.
          tabIndex={-1}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            importMediaFiles(files);
          }}
        />

        {contextMenu ? (
          <DeferredEditorSurface open onClose={closeCanvasContextMenu} position={contextMenu}>
          <EditorContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            returnFocusTo={contextMenu.invoker}
            suppressInitialClick={contextMenu.suppressInitialClick}
            engine={engine}
            selectedCount={engine ? engine.getSelectedIds().length : 0}
            onClose={closeCanvasContextMenu}
            onDeleteCanvas={multi ? () => handleDeleteCanvas(focusedId) : null}
            onDuplicateCanvas={
              multi ? () => handleDuplicateCanvas(focusedId) : null
            }
            onEditSvg={handleOpenSvgEdit}
            onCreateComponent={
              canCreateComponent ? handleCreateComponent : null
            }
            onDetachInstance={handleDetachInstance}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onImportMedia={openMediaPicker}
          />
          </DeferredEditorSurface>
        ) : null}

        <DeferredEditorSurface open={shortcutsOpen} onClose={() => setShortcutsOpen(false)}>
          <ShortcutReferenceModal
          isOpen={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
          titleKey="editor.shortcuts.title"
          groups={DESIGN_SHORTCUT_GROUPS}
        />
        </DeferredEditorSurface>

        <DeferredEditorSurface open={svgEditModal.isOpen} onClose={() => setSvgEditModal((prev) => ({ ...prev, isOpen: false }))}>
        <SvgEditModal
          isOpen={svgEditModal.isOpen}
          onClose={() =>
            setSvgEditModal((prev) => ({ ...prev, isOpen: false }))
          }
          initialSvg={svgEditModal.svgString}
          onApply={handleApplySvgEdit}
        />
        </DeferredEditorSurface>

        <DeferredEditorSurface open={iconPickerOpen} onClose={() => setIconPickerOpen(false)}>
        <EditorIconPickerModal
          open={iconPickerOpen}
          onClose={() => setIconPickerOpen(false)}
          onSelectIcon={handleSelectIcon}
        />
        </DeferredEditorSurface>

        <DeferredEditorSurface open={commandPaletteOpen} onClose={closeCommandPalette}>
        <EditorCommandPalette
          open={commandPaletteOpen}
          actions={paletteActions}
          onRun={runPaletteCommand}
          onClose={closeCommandPalette}
        />
        </DeferredEditorSurface>

        <DeferredEditorSurface open={findReplaceOpen} onClose={closeFindReplace}>
        <EditorFindReplace
          open={findReplaceOpen}
          doc={engine?.getDocument?.() ?? null}
          onClose={closeFindReplace}
          onFocusMatch={focusFindMatch}
          onApplyDoc={applyFindReplaceDoc}
        />
        </DeferredEditorSurface>

        {imageTo3dBusy ? (
          <div
            role="status"
            data-testid="hy3d-direct-progress"
            className="pointer-events-auto fixed bottom-16 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-neutral-900/95 px-3 py-1.5 text-[11px] text-neutral-200 shadow-pop backdrop-blur-md"
          >
            <span className="size-1.5 animate-pulse rounded-full bg-[#E5B2FF]" aria-hidden="true" />
            <span>
              {t("hy3d.action")}
              {Number.isFinite(imageTo3dProgress?.percent)
                ? ` ${Math.round(imageTo3dProgress.percent)}%`
                : "…"}
            </span>
            <button
              type="button"
              onClick={() => void cancelDirectImageTo3d()}
              className="rounded-md px-1.5 py-0.5 text-[10px] text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              {t("common.cancel")}
            </button>
          </div>
        ) : null}

        <DeferredEditorSurface open={imageTo3dOpen} onClose={() => setImageTo3dOpen(false)}>
        <ImageTo3dModal
          open={imageTo3dOpen}
          onClose={() => setImageTo3dOpen(false)}
          engine={engine}
          selectedImage={selected?.kind === "image" ? selected : null}
          getBitmap={getNodeBitmap}
          onOpenSettings={() =>
            window.dispatchEvent(new CustomEvent("voo:open-settings", { detail: { tab: "local-models" } }))
          }
        />
        </DeferredEditorSurface>

        <DeferredEditorSurface open={Boolean(model3dPreviewTarget)} onClose={() => setModel3dPreviewTarget(null)}>
        <Model3dPreviewModal
          open={Boolean(model3dPreviewTarget)}
          target={model3dPreviewTarget}
          engine={engine}
          onClose={() => setModel3dPreviewTarget(null)}
        />
        </DeferredEditorSurface>
      </div>
    </div>
  );
}

ImageEditor.propTypes = {
  agentVisible: PropTypes.bool,
  visible: PropTypes.bool,
};

// Keep pan subscriptions local to overlays that need screen-space coordinates.
// An overlay with nothing camera-anchored on screen (hidden rulers, a closed
// comment launcher) must not rebuild its subtree for every pan frame, so the
// subscription is suspended until the camera actually matters to it.
function CameraPositionedOverlay({ component: Component, layout, cameraActive = true, followPan = false, ...props }) {
  if (typeof window !== "undefined" && window.location?.search?.includes("voo-test=1")) window.__vooTestOverlayRenders = (window.__vooTestOverlayRenders || 0) + 1;
  // Zoom is discrete and changes what the child lays out, so it stays in React.
  // Pan is continuous and, when followPan is set, moves the finished DOM layer.
  const zoom = useDesignStore((state) =>
    cameraActive ? state.editorCamera?.zoom ?? 1 : 1,
  );
  const camera = useDesignStore.getState().editorCamera;
  const panX = camera?.panX || 0;
  const panY = camera?.panY || 0;
  const panLayerRef = useRef(null);
  useCameraPanDelta(panLayerRef, panX, panY, followPan && cameraActive);
  const content = <Component {...props} zoom={zoom}
    offsetX={(layout?.x ?? 0) * zoom + panX}
    offsetY={(layout?.y ?? 0) * zoom + panY} />;
  if (!followPan) return content;
  return (
    <div ref={panLayerRef} className="pointer-events-none absolute inset-0 will-change-transform">
      {content}
    </div>
  );
}
