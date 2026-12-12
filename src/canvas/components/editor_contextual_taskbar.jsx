import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Code2, Download, Film, Languages, LayoutTemplate, Palette, PenLine, Rotate3d, Sparkle, Timer, Volume2, VolumeX } from "lucide-react";
import { IconBend, IconBox3, IconCheck, IconClose, IconCopy, IconExpand, IconFlipH, IconFlipV, IconFolder, IconFrame, IconImage, IconImageUpscale, IconLayers, IconLock, IconMask, IconMore, IconAdjust, IconPaint, IconPlay, IconSection, IconSparkles, IconSwap, IconTrash, IconUnlock, IconUnlink, IconWand, IconDiamond, IconEye, IconEyeOff, IconChevronUp, IconChevronDown, IconCrop } from "../icons.jsx";
import { isSectionNode } from "../editor/frame-selection-unit.js";
import { AI_ACTION, AI_CONTEXT, AI_CONTEXT_LABEL_KEYS, AI_PURPOSE_LABEL_KEYS, aiActionGroupsByPurpose, aiActionGroupsForContexts, isMixedSelection, quickAiActionIds, resolveAiContexts, MAX_QUICK_AI_ACTIONS } from "../editor/ai_toolbar_catalog.js";
import { AI_ACTION_ICON_IDS, AiActionIcon, AiMoreMark } from "./ai_action_icons.jsx";
import { exportModel3dNodeGlb, snapshotModel3dNodeToImage } from "../editor/model3d_export.js";
import { OperationIcon } from "./editor_properties/combine_section.jsx";
import { BOOLEAN_OPERATIONS } from "../editor/scene_model.js";
import AddKindPicker from "./editor_properties/add_kind_picker.jsx";
import EditorTooltip from "./editor_tooltip.jsx";
import { clearActivePixelSelection, finishPenPathEditing } from "./editor_taskbar_actions.js";
import EditorContextualAiInput, { extractNodeContext, dispatchToAgent } from "./editor_contextual_ai_input.jsx";
import EditorMotionTimeline from "./editor_motion_timeline.jsx";
import StoryboardReview from "./storyboard_review.jsx";
import { compileStoryboardPrompt, createShot, replaceShot, setShotState, shotPromptSummary, storyboardReady, totalDuration, trimStoryboardShot, splitStoryboardShot, rippleDeleteStoryboardShot, moveStoryboardShot as moveShotModel } from "../storyboard/storyboard_model.js";
import { regenerateStoryboardShot, splitStoryboard } from "../storyboard/storyboard_ai.js";
import { assembleStoryboardMp4 } from "../storyboard/storyboard_assembly.js";
import { readAnimationFromTimeline } from "../storyboard/storyboard_animation.js";
import {
  consumeLocalAnimationTicket,
  failLocalAnimationRender,
  renderLlmAnimationMovie,
  settleLocalAnimationRender,
} from "../storyboard/storyboard_llm_animation.js";
import { videoAssetFromNode, videoNodeIds, watchForShotVideo, sha256Hex } from "../storyboard/storyboard_video_adapter.js";
import { boardFromLegacyProject, clearStoryboardMovie, clearStoryboardProject, persistStoryboardMovie, persistStoryboardVideo, readStoryboardBoard, restoreStoryboardMovie, restoreStoryboardProject, saveStoryboardBoard, saveStoryboardProject, shouldRestoreMovie, storyboardSignature } from "../storyboard/storyboard_project_store.js";
import { createBoard, boardReducer, boardView } from "../storyboard/storyboard_state.js";
import { clearShotAuthorizations, registerShotAuthorization, takeShotAuthorization } from "../storyboard/storyboard_authority.js";
import { confirmShot, submissionGate, submitStoryboardShot } from "../storyboard/storyboard_submit.js";
import { prepareStoryboardSubmission } from "../agent/storyboard_submission.js";
import { fetchRegisteredProviderJob, submitRegisteredProviderJob } from "../../shared/providers/provider_registry.js";
import { REMOTE_JOB_STATUS } from "../../shared/providers.js";
import { releaseMovieUrls, releaseShotAssetUrls } from "../storyboard/storyboard_asset_lifecycle.js";
import { DEFAULT_VIDEO_OUTPUT, fitVideoRect, videoOutputDimensions } from "../storyboard/video_output_presets.js";
import { drawCaption } from "../storyboard/storyboard_caption.js";
import { buildStoryboardSrt } from "../storyboard/storyboard_srt.js";
import { applyStoryboardOperation, canRunStoryboardOperation, validateStoryboardOperation } from "../storyboard/storyboard_operations.js";
import { audioMixKey, renderStoryboardAudio } from "../storyboard/storyboard_audio.js";
import { nearestShotFrame, shotIdsForSelection } from "../storyboard/storyboard_canvas_link.js";
import { useI18n } from "../use_i18n.js";
import { TOOL } from "../editor/editor_constants.js";
import { EDITOR_PAGE_TOOLBAR_GAP } from "./editor_panel_layout.js";
import { MOBILE_LAYOUT_QUERY } from "../../shared/viewport_breakpoints.js";
import { useMobileQuickbarPortal } from "./editor_hooks/use_mobile_quickbar_portal.js";
import { VectorizeAdvancedControls, VectorizeModeToggle } from "./editor_ai_taskbar_buttons.jsx";
import { useVectorizeDetail, useVectorizeMode, useVectorizeThreshold } from "../use_editor_setting.js";
import { useUnlimitedSvgCommand } from "./editor_hooks/use_unlimited_svg_command.js";
import { classifyVectorizeSource, vectorizeModeHintKey } from "../editor/vectorize_source_classify.js";
import { runQwenSvgPrompt, useQwenSvgEnabled } from "./editor_hooks/use_qwen_svg_command.js";
import { assetUrl } from "../asset_url.js";
import ChromeExtensionGuideModal from "./chrome_extension_guide_modal.jsx";
import ImageTo3dQuickPopover from "./image_to_3d_quick_popover.jsx";
import { bitmapToPngDataUrl } from "./hy3d_preferences.js";
import { generateImageWeb, isEditableWebDesignPrompt, resolveWebImageBridge } from "../agent/web_image_gen.js";
import { insertWebImageBatch } from "../agent/web_image_batch.js";
import { buildWebDesignPrompt } from "../agent/web_design_prompt.js";
import { getSetting } from "../../shared/settings.js";
import { buildSelectionContext } from "../agent/selection_context.js";
import { useActiveDesignBot, useDesignBotRoster } from "./agent-panel/use_active_design_bot.js";
import { useDesignStore } from "../../store/design_store.js";
import { LIGHTWEIGHT_WEB_PLATFORM_KEY, ONBOARDING_MODE_KEY } from "./onboarding/onboarding_state.js";
export { extractNodeContext, dispatchToAgent };
/** A decoded seek is usable after `seeked`; rVFC is only a refinement. */
export const SEEK_PRESENT_FALLBACK_MS = 50;
const BUTTON_BASE = "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4] disabled:opacity-40";
const BUTTON = `${BUTTON_BASE} text-neutral-300 hover:bg-white/10 hover:text-white`;
const AI_BUTTON = `${BUTTON_BASE} text-accent-purple hover:bg-white/10 hover:text-white`;
const ACTIVE_BUTTON = `${BUTTON_BASE} bg-white/15 text-white hover:bg-white/20`;
const AI_SPLIT_MAIN = "flex h-7 w-6 shrink-0 items-center justify-center text-accent-purple transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]";
const AI_SPLIT_CHEVRON = "flex h-7 w-6 shrink-0 items-center justify-center border-l border-white/10 text-accent-purple transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4]";

/** The AI input opens on the web account the user picked during onboarding. */
export function defaultAiInputMode() {
  if (getSetting(ONBOARDING_MODE_KEY) !== "lightweight") return "agent";
  const platform = getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY);
  const selected = Array.isArray(platform) ? platform : [platform];
  if (selected.includes("gemini")) return "gemini-web";
  if (selected.includes("chatgpt")) return "chatgpt-web";
  return "agent";
}

const AI_PROMPT_MODES = Object.freeze({
  "chatgpt-web": { triggerTestId: "editor-taskbar-chatgpt-web", placeholderKey: "editor.taskbar.chatgptWebPlaceholder" },
  "gemini-web": { triggerTestId: "editor-taskbar-gemini-web", placeholderKey: "editor.taskbar.geminiWebPlaceholder" },
  "web-design": { triggerTestId: "editor-taskbar-ai-web-design", placeholderKey: "editor.taskbar.webDesignPlaceholder" },
  "image-redesign": { triggerTestId: "editor-taskbar-ai-redesign", placeholderKey: "editor.taskbar.imageRedesignPlaceholder", intent: "image-redesign", allowEmpty: true },
  "text-rewrite": { triggerTestId: "editor-taskbar-ai-rewrite", placeholderKey: "editor.taskbar.aiRewritePlaceholder", intent: "text-rewrite" },
  "text-translate": { triggerTestId: "editor-taskbar-ai-translate", placeholderKey: "editor.taskbar.aiTranslatePlaceholder", intent: "text-translate" },
  "frame-redesign": { triggerTestId: "editor-taskbar-ai-redesign", placeholderKey: "editor.taskbar.aiRedesignPlaceholder", intent: "frame-redesign" },
  "frame-restyle": { triggerTestId: "editor-taskbar-ai-restyle", placeholderKey: "editor.taskbar.aiRestylePlaceholder", intent: "frame-restyle" },
  "shape-edit": { triggerTestId: "editor-taskbar-ai-edit-shape", placeholderKey: "editor.taskbar.aiEditShapePlaceholder", intent: "shape-edit" },
  "shape-restyle": { triggerTestId: "editor-taskbar-ai-restyle", placeholderKey: "editor.taskbar.aiRestylePlaceholder", intent: "shape-restyle" },
  "shape-render": { triggerTestId: "editor-taskbar-ai-render-shape", placeholderKey: "editor.taskbar.aiRenderShapePlaceholder", intent: "shape-render" },
  "group-redesign": { triggerTestId: "editor-taskbar-ai-redesign", placeholderKey: "editor.taskbar.aiRedesignPlaceholder", intent: "group-redesign" },
  "group-restyle": { triggerTestId: "editor-taskbar-ai-restyle", placeholderKey: "editor.taskbar.aiRestylePlaceholder", intent: "group-restyle" },
  "selection-to-image": { triggerTestId: "editor-taskbar-ai-gen-image", placeholderKey: "editor.taskbar.aiGenImagePlaceholder", defaultPromptKey: "editor.taskbar.aiGenImageDefaultPrompt", intent: "selection-to-image", allowEmpty: true },
  "selection-to-video": { triggerTestId: "editor-taskbar-ai-gen-video", placeholderKey: "editor.taskbar.aiGenVideoPlaceholder", defaultPromptKey: "editor.taskbar.aiGenVideoDefaultPrompt", intent: "selection-to-video", allowEmpty: true },
  "selection-to-html": { triggerTestId: "editor-taskbar-ai-gen-html", placeholderKey: "editor.taskbar.aiGenHtmlPlaceholder", defaultPromptKey: "editor.taskbar.aiGenHtmlDefaultPrompt", intent: "selection-to-html", allowEmpty: true },
  "selection-to-3d": { triggerTestId: "editor-taskbar-ai-gen-3d", placeholderKey: "editor.taskbar.aiGen3dPlaceholder", defaultPromptKey: "editor.taskbar.aiGen3dDefaultPrompt", intent: "selection-to-3d", allowEmpty: true },
  "video-edit": { triggerTestId: "editor-taskbar-video-to-video", placeholderKey: "editor.taskbar.videoToVideoPlaceholder", intent: "video-to-video" },
  "model3d-edit": { triggerTestId: "editor-taskbar-ai-edit-3d", placeholderKey: "editor.taskbar.aiEdit3dPlaceholder", intent: "model3d-edit" },
  "qwen-svg": { triggerTestId: "editor-taskbar-ai-vectorize-qwen", placeholderKey: "editor.qwenSvg.placeholder" },
});

/**
 * Which reference modality an action needs: a bitmap result keeps the rendered
 * image, a code/structure result gets the selected object tree instead.
 */
function selectionTargetForMode(mode) {
  return mode === "selection-to-html" || mode === "web-design"
    ? "code"
    : "raster";
}

/** Prompt prefix carrying the structured selection snapshot, if any. */
function selectionContextPrompt(context) {
  return context?.structure ? `[Selection context]\n${context.structure}` : "";
}

function WebAiBrandIcon({ providerId, size = 14 }) {
  const iconFile = providerId === "gemini" ? "brand-icons/gemini.svg" : "brand-icons/openai.svg";
  const url = assetUrl(iconFile);
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0"
      style={{
        width: size,
        height: size,
        backgroundColor: "currentColor",
        maskImage: `url(${url})`,
        WebkitMaskImage: `url(${url})`,
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
        maskSize: "contain",
        WebkitMaskSize: "contain",
      }}
    />
  );
}

function Divider() {
  return <span aria-hidden="true" className="mx-1 h-3.5 w-[1px] shrink-0 bg-white/15" />;
}
function QuickbarAiIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 48 48" fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M28.2308 19L24.5487 9.4267C24.22 8.572 23.0108 8.57201 22.682 9.4267L19 19L9.4267 22.682C8.572 23.0108 8.57201 24.22 9.4267 24.5487L19 28.2308L22.682 37.8041C23.0108 38.6588 24.22 38.6588 24.5487 37.8041L28.2308 28.2308L37.8041 24.5487C38.6588 24.22 38.6588 23.0108 37.8041 22.682L28.2308 19Z" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function Action({
  label,
  id,
  icon,
  shortcut,
  active,
  ai = false,
  ...props
}) {
  const cls = active ? ACTIVE_BUTTON : ai ? AI_BUTTON : BUTTON;
  return <EditorTooltip title={label} shortcut={shortcut}><button type="button" aria-label={label} data-testid={`editor-taskbar-${id}`} aria-pressed={active} className={cls} {...props}>{icon}</button></EditorTooltip>;
}
function MoreMenuItem({
  label,
  id,
  icon,
  shortcut,
  hint = null,
  disabled = false,
  tabIndex = -1,
  onClick,
}) {
  return (
    <button
      type="button"
      role="menuitem"
      id={id}
      data-testid={`editor-taskbar-${id}`}
      disabled={disabled}
      tabIndex={tabIndex}
      onClick={onClick}
      className="flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span className="mt-px flex h-3.5 w-3.5 shrink-0 items-center justify-center text-neutral-400">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint ? (
          <span className="mt-0.5 block truncate text-[10px] leading-snug text-neutral-500">{hint}</span>
        ) : null}
      </span>
      {shortcut ? (
        <span className="shrink-0 font-mono text-[10px] text-neutral-400">
          {shortcut}
        </span>
      ) : null}
    </button>
  );
}

/** Vectorize row: the action, its persisted Fill/Line choice and line knobs. */
export function VectorizeMenuItemRow({
  item,
  onSelect,
  mode,
  onModeChange,
  threshold,
  detail,
  onThresholdChange,
  onDetailChange,
  hint = null,
  disabled,
}) {
  return (
    <div className="flex flex-col gap-1" data-testid="editor-taskbar-vectorize-row">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <MoreMenuItem {...item} onClick={onSelect} />
        </div>
        <VectorizeModeToggle mode={mode} onChange={onModeChange} disabled={disabled} />
      </div>
      {mode === "line" ? (
        <VectorizeAdvancedControls
          threshold={threshold}
          detail={detail}
          onThresholdChange={onThresholdChange}
          onDetailChange={onDetailChange}
          disabled={disabled}
        />
      ) : null}
      {hint ? (
        <p
          data-testid="editor-taskbar-vectorize-hint"
          className="px-2.5 text-[10px] leading-snug text-neutral-400"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const VECTORIZE_SAMPLE_SIZE = 64;

/** Classifies one bitmap from a small canvas sample; null when it cannot be read. */
function classifyVectorizeBitmap(bitmap) {
  if (!bitmap || typeof document === "undefined") return null;
  const width = bitmap.naturalWidth ?? bitmap.width ?? 0;
  const height = bitmap.naturalHeight ?? bitmap.height ?? 0;
  if (!(width > 0) || !(height > 0)) return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = VECTORIZE_SAMPLE_SIZE;
    canvas.height = VECTORIZE_SAMPLE_SIZE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, VECTORIZE_SAMPLE_SIZE, VECTORIZE_SAMPLE_SIZE);
    const { data } = context.getImageData(0, 0, VECTORIZE_SAMPLE_SIZE, VECTORIZE_SAMPLE_SIZE);
    return classifyVectorizeSource({
      data,
      width: VECTORIZE_SAMPLE_SIZE,
      height: VECTORIZE_SAMPLE_SIZE,
    });
  } catch {
    // A bitmap that is not decoded yet, or a tainted canvas, simply means no hint.
    return null;
  }
}

/**
 * The source family of the first selected image, cached by selection and bitmap
 * identity so a still-decoding image is classified once it arrives.
 */
function useVectorizeSourceKind(engine, getBitmap, ids) {
  const key = ids.join(",");
  const first = key ? engine?.getNode?.(ids[0]) ?? null : null;
  const bitmap = first ? getBitmap?.(first) ?? null : null;
  const cache = useRef({ key: null, bitmap: null, value: null });
  if (cache.current.key !== key || cache.current.bitmap !== bitmap) {
    cache.current = { key, bitmap, value: classifyVectorizeBitmap(bitmap) };
  }
  return cache.current.value;
}

// Coordinates are in the editor overlay's viewport coordinate system.
export function clampQuickbar(docRect, width, viewportWidth) {
  const half = Math.min(width, viewportWidth - 16) / 2;
  return {
    left: Math.max(
      8 + half,
      Math.min(docRect.x + docRect.width / 2, viewportWidth - 8 - half),
    ),
    // Stay below the frame even when it extends beyond the visible viewport.
    top: docRect.y + docRect.height + EDITOR_PAGE_TOOLBAR_GAP,
  };
}

/** Roving focus target for the AI tools menu (wraps at both ends). */
export function nextAiMenuIndex(length, current, direction) {
  if (!length) return -1;
  if (direction === "first") return 0;
  if (direction === "last") return length - 1;
  if (direction === "prev") return current <= 0 ? length - 1 : current - 1;
  return current >= length - 1 ? 0 : current + 1;
}

/** Roving target for the action row's Left/Right/Home/End model. */
export function nextRovingActionIndex(length, current, key) {
  const direction = {
    ArrowRight: "next",
    ArrowLeft: "prev",
    Home: "first",
    End: "last",
  }[key];
  return direction ? nextAiMenuIndex(length, current, direction) : current;
}

/**
 * The action to focus after a selection change removed the focused one:
 * stay in the same segment when possible, otherwise prefer More, then the
 * first available action.
 */
export function chooseFallbackAction(items, previousSegmentId) {
  if (!items?.length) return null;
  const sameSegment = previousSegmentId
    ? items.find((item) =>
        item.closest?.(`[data-testid="${previousSegmentId}"]`),
      )
    : null;
  if (sameSegment) return sameSegment;
  return (
    items.find((item) => item.dataset?.testid === "editor-taskbar-more") ??
    items[0]
  );
}

/** Face buttons in roving order; menu items are handled by their own menu. */
export function rovingActionElements(lane) {
  if (!lane?.querySelectorAll) return [];
  return Array.from(lane.querySelectorAll("button:not([disabled])")).filter(
    (button) =>
      !button.disabled &&
      !button.closest?.('[role="menu"]') &&
      button.getAttribute?.("aria-hidden") !== "true",
  );
}

/**
 * Horizontal offset that keeps the AI menu inside the viewport when its
 * trigger sits near either edge (the 390px layout is the tight case).
 */
export function clampAiMenuLeft(triggerLeft, menuWidth, viewportWidth, gutter = 8) {
  const width = Math.min(menuWidth, Math.max(0, viewportWidth - gutter * 2));
  const maxLeft = Math.max(gutter, viewportWidth - gutter - width);
  const left = Math.min(Math.max(triggerLeft, gutter), maxLeft);
  return left - triggerLeft;
}

/** The AI quick actions that may share the action row with the P0 controls. */
export const MAX_FACE_AI_ACTIONS = MAX_QUICK_AI_ACTIONS;

/** Quick AI actions are 28px on a fine pointer, like the rest of the pill. */
export const TASKBAR_ACTION_WIDTH = 28;

/**
 * editor_mobile_control_targets.css raises every taskbar control to 48px on
 * the phone layout and on coarse pointers, so the limit has to reserve that
 * width in the same cases.
 */
export const TASKBAR_TOUCH_ACTION_WIDTH = 48;
export const TASKBAR_TOUCH_TARGET_QUERY = `${MOBILE_LAYOUT_QUERY}, (hover: none) and (pointer: coarse)`;

export function quickAiItemWidth(touchTargets) {
  return touchTargets ? TASKBAR_TOUCH_ACTION_WIDTH : TASKBAR_ACTION_WIDTH;
}

/**
 * How many 28px AI quick actions fit in the space left after the P0 controls.
 * A negative or unknown width yields none, so the menus stay the only home.
 */
export function quickAiActionLimit(availableWidth, itemWidth = TASKBAR_ACTION_WIDTH, gap = 2) {
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return 0;
  const fit = Math.floor((availableWidth + gap) / (itemWidth + gap));
  return Math.max(0, Math.min(MAX_FACE_AI_ACTIONS, fit));
}

export function reorderSelection(engine, ids, direction) {
  if (direction > 0 && engine?.bringForward) return engine.bringForward();
  if (direction < 0 && engine?.sendBackward) return engine.sendBackward();
  if (engine?.reorderNodes) return engine.reorderNodes(ids, direction);
  if (!engine?.reorderNode || !Array.isArray(ids) || ids.length === 0) return;
  const nodes = engine.getDoc?.()?.nodes ?? [];
  const indexes = new Map(nodes.map((entry, index) => [entry.id, index]));
  const orderedIds = [...ids].sort((first, second) => {
    const firstIndex = indexes.get(first) ?? -1;
    const secondIndex = indexes.get(second) ?? -1;
    return direction > 0 ? secondIndex - firstIndex : firstIndex - secondIndex;
  });
  orderedIds.forEach((id) => engine.reorderNode(id, direction));
}
function EditorContextualTaskBar({
  engine,
  tool = null,
  selected = null,
  selectedIds = null,
  hasSelection = false,
  initialAiOpen = false,
  initialMoreOpen = false,
  removeBackground,
  maskBusy = false,
  onRepaint,
  repaintBusy = false,
  onOutpaint,
  onUpscale,
  upscaleBusy,
  onAutoEnhance,
  onPortraitRetouch,
  portraitRetouchBusy,
  onSplitLayers,
  splitLayersBusy,
  onVectorize,
  vectorizeBusy,
  vectorizeProgress = null,
  onImageTo3d,
  onImageTo3dSettings,
  imageTo3dBusy,
  onAddAdjustmentLayer,
  onApplyPreset,
  getBitmap,
  docRect = null,
  docked = false,
  onCreateComponent,
  onDetachInstance,
  onDispatch
}) {
  const {
    t
  } = useI18n();
  const [aiInputOpen, setAiInputOpen] = useState(initialAiOpen);
  const [aiInputMode, setAiInputMode] = useState(defaultAiInputMode);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(initialMoreOpen);
  const [aiToolsOpen, setAiToolsOpen] = useState(false);
  const [storyboard, setStoryboard] = useState(null);
  const storyboardRef = useRef(storyboard);
  storyboardRef.current = storyboard;
  const [storyboardMode, setStoryboardMode] = useState(null);
  const storyboardModeRef = useRef(storyboardMode);
  storyboardModeRef.current = storyboardMode;
  const storyboardBoardRef = useRef(null);
  const setStoryboardBoardInStore = useDesignStore((state) => state.setStoryboardBoard);
  const [renderedMovie, setRenderedMovie] = useState(null);
  const renderedMovieRef = useRef(renderedMovie);
  renderedMovieRef.current = renderedMovie;
  const releasedAssetUrlsRef = useRef(new Set());
  const [renderProgress, setRenderProgress] = useState(null);
  const renderAbortRef = useRef(null);
  // The bridge effect below closes over the first render functions; a ref keeps
  // export on the newest board/mode instead of the state at mount.
  const renderStoryboardRef = useRef(null);
  const [outputPreset, setOutputPreset] = useState(DEFAULT_VIDEO_OUTPUT);
  const [storyboardBusy, setStoryboardBusy] = useState(false);
  const [storyboardError, setStoryboardError] = useState(null);
  const [reviewRequest, setReviewRequest] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const storyboardRequestRef = useRef(null);
  const pendingShotRef = useRef(null);
  // One in-flight dispatch per shot: a double click or two concurrent bridge
  // submits must not create a second ticket before the first receipt lands.
  const submittingShotsRef = useRef(new Set());
  const encodedShotCacheRef = useRef(null);
  const audioCacheRef = useRef(new Map());
  const storyboardPastRef = useRef([]);
  const storyboardFutureRef = useRef([]);
  const [model3dOrbitActive, setModel3dOrbitActive] = useState(false);
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [hoverOpened, setHoverOpened] = useState(false);
  const hoverCloseTimerRef = useRef(null);
  const [position, setPosition] = useState(null);
  const [aiMenuOffset, setAiMenuOffset] = useState(0);
  const [quickAiLimit, setQuickAiLimit] = useState(MAX_FACE_AI_ACTIONS);
  const [imageTo3dOpen, setImageTo3dOpen] = useState(false);
  const [extensionGuide, setExtensionGuide] = useState({ open: false, platform: "chatgpt" });
  const [webGenBusy, setWebGenBusy] = useState(false);
  const [webGenStatus, setWebGenStatus] = useState(null);
  const [aiCaretLeft, setAiCaretLeft] = useState(null);
  const webGenRequest = useRef(null);
  const lastWebDesignRef = useRef({ documentId: null, html: "" });
  const webGenBusyRef = useRef(false);
  webGenBusyRef.current = webGenBusy;
  useEffect(() => () => webGenRequest.current?.abort(), [engine]);
  // The action lane reports whether it can scroll; a merge dropped these two
  // states while keeping their setters, crashing the taskbar on selection.
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const barRef = useRef(null);
  const actionsRef = useRef(null);
  const rovingActionIdRef = useRef(null);
  const focusedActionRef = useRef(null);
  const aiPopoverRef = useRef(null);
  const moreMenuRef = useRef(null);
  const [moreMenuLayout, setMoreMenuLayout] = useState(null);
  const fileRef = useRef(null);
  const node = selected ?? engine?.getSelected?.();
  const [activeBot, selectBot] = useActiveDesignBot();
  const designBots = useDesignBotRoster("menu");
  const pickIds = list => (Array.isArray(list) && list.length ? list : null);
  const engineIds = pickIds(selectedIds) ?? pickIds(engine?.getSelectedIds?.()) ?? pickIds(engine?.getSelectedNodes?.()?.map(n => n?.id).filter(Boolean));
  const ids = engineIds?.length ? engineIds : node ? [node.id] : [];
  const count = Math.max(ids.length, node ? 1 : 0);
  const selectionKey = ids.join(",");
  useEffect(() => {
    setAiInputOpen(false);
    setAiInputMode(defaultAiInputMode());
    setAdjustOpen(false);
    setMoreOpen(false);
    setImageTo3dOpen(false);
    setTimelineExpanded(false);
    setTimelinePlaying(false);
    releaseStoryboardAssets();
    cancelPendingShot();
    dropMovie();
    storyboardPastRef.current = [];
    storyboardFutureRef.current = [];
    setStoryboard(null);
    setStoryboardMode(null);
    setReviewRequest(null);
    storyboardRequestRef.current = null;
  }, [selectionKey, hasSelection]);
  const storyboardProjectId =
    engine?.getDocument?.()?.canvasId ?? engine?.sourceWorkflowNodeId ?? "default";
  useEffect(() => {
    let cancelled = false;
    restoreStoryboardProject(storyboardProjectId)
      .then(async (shots) => {
        if (cancelled) return;
        const board =
          useDesignStore.getState().storyboardBoard ??
          readStoryboardBoard(storyboardProjectId) ??
          boardFromLegacyProject({ shots, mode: null }, { id: storyboardProjectId });
        if (!board?.shots?.length) return;
        storyboardBoardRef.current = board;
        storyboardModeRef.current = board.mode;
        setStoryboardMode(board.mode);
        setStoryboard(board.shots);
        setAiInputOpen(true);
        const movie = await restoreStoryboardMovie(storyboardProjectId);
        if (cancelled || !movie) return;
        const movieOutput = {
          aspect: movie.aspect ?? DEFAULT_VIDEO_OUTPUT.aspect,
          quality: movie.quality ?? DEFAULT_VIDEO_OUTPUT.quality,
        };
        if (shouldRestoreMovie(movie, shots, movieOutput)) {
          setOutputPreset(movieOutput);
          dropMovie();
          setRenderedMovie({
            ...movie,
            srtUrl: movie.srt
              ? URL.createObjectURL(new Blob([movie.srt], { type: "application/x-subrip" }))
              : null,
          });
        } else {
          if (movie.url?.startsWith("blob:")) URL.revokeObjectURL(movie.url);
          await clearStoryboardMovie(storyboardProjectId);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [storyboardProjectId]);
  useEffect(() => {
    if (storyboard) {
      const board = storyboardBoardRef.current;
      if (board) setStoryboardBoardInStore(board);
      saveStoryboardProject(storyboardProjectId, storyboard, {
        mode: storyboardMode,
        modeChosen: storyboardMode != null,
      });
    }
  }, [storyboard, storyboardMode, storyboardProjectId, setStoryboardBoardInStore]);
  const transforming = Boolean(engine?.getSelectionTransform?.());
  const pen = [TOOL.PEN, TOOL.CURVATURE_PEN, TOOL.FREE_PEN].includes(tool) || Boolean(engine?.penEdit);
  const selectionTool = tool === TOOL.MARQUEE || tool === TOOL.LASSO;
  const active = Boolean(node || count || hasSelection || transforming || pen || selectionTool);
  const mobilePortal = useMobileQuickbarPortal(barRef, active, docked);
  const type = count > 1 ? "multi" : isSectionNode(node) ? "section" : node?.isFrame || ["frame", "artboard"].includes(node?.kind) || node?.type === "imageEditor" ? "frame" : node?.kind === "group" ? "group" : node?.kind === "image" ? "image" : node?.kind === "video" ? "video" : node?.kind === "model3d" ? "model3d" : node?.kind === "text" ? "text" : node?.kind === "canvasInstance" ? "instance" : node?.kind === "adjustment" ? "adjustment" : "shape";
  const [vectorizeMode, setVectorizeMode] = useVectorizeMode();
  const [vectorizeThreshold, setVectorizeThreshold] = useVectorizeThreshold();
  const [vectorizeDetail, setVectorizeDetail] = useVectorizeDetail();
  const { run: runUnlimitedSvg, running: unlimitedSvgBusy } = useUnlimitedSvgCommand(
    engine,
    type === "image" ? node?.id : null,
  );
  const vectorizeSourceKind =
    useVectorizeSourceKind(engine, getBitmap, type === "image" || type === "multi" ? ids : [])?.kind ?? null;
  const vectorizeHintKey = vectorizeModeHintKey(vectorizeMode, vectorizeSourceKind);
  const vectorizeHint = vectorizeHintKey ? t(vectorizeHintKey) : null;
  const qwenSvgEnabled = useQwenSvgEnabled();
  useEffect(() => {
    setModel3dOrbitActive(false);
    if (node?.kind !== "model3d") return undefined;
    const onOrbitState = (event) => {
      if (event.detail?.nodeId === node.id) {
        setModel3dOrbitActive(Boolean(event.detail.active));
      }
    };
    window.addEventListener("voo:model3d-orbit-state", onOrbitState);
    return () => window.removeEventListener("voo:model3d-orbit-state", onOrbitState);
  }, [node?.id, node?.kind]);
  useEffect(() => () => {
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
  }, []);
  const label = key => t(`editor.taskbar.${key}`);
  const edit = patch => {
    if (node?.id) engine?.updateNode?.(node.id, patch);
  };
  const editAll = patch => ids.forEach(id => engine?.updateNode?.(id, patch));
  useEffect(() => {
    const close = event => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "pointerdown" && !barRef.current?.contains(event.target)) {
        // A click outside means the user left the toolbar; do not pull focus
        // back after the next selection change.
        focusedActionRef.current = null;
      }
      if (event.type === "pointerdown" && (barRef.current?.contains(event.target) || event.target.closest?.("[data-editor-adjustment-picker]"))) return;
      setAdjustOpen(false);
      setMoreOpen(false);
      setImageTo3dOpen(false);
      if (event.type === "keydown") webGenRequest.current?.abort();
      if (event.type === "keydown" || !webGenBusyRef.current) {
        setAiInputOpen(false);
        setAiInputMode(defaultAiInputMode());
      }
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, []);

  const updateScrollState = useCallback(() => {
    const el = actionsRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScroll > 2 && el.scrollLeft < maxScroll - 2);
  }, []);

  // Reading scrollWidth forces layout. Doing that after every render made
  // selection changes expensive; observe the action list instead and only
  // re-read when its content, size or scroll offset can actually change.
  useEffect(() => {
    const el = actionsRef.current;
    if (!el) return undefined;
    updateScrollState();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateScrollState);
    resize?.observe(el);
    const mutation = typeof MutationObserver === "undefined" ? null : new MutationObserver(updateScrollState);
    mutation?.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    return () => {
      resize?.disconnect();
      mutation?.disconnect();
      el.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
    };
  }, [type, updateScrollState]);

  const scrollByAmount = (delta) => {
    const el = actionsRef.current;
    if (el) {
      el.scrollLeft += delta;
      updateScrollState();
    }
  };

  useLayoutEffect(() => {
    const lane = actionsRef.current;
    if (!lane || typeof window === "undefined") return undefined;
    const measure = () => {
      const widthOf = (selector) =>
        lane.querySelector(selector)?.getBoundingClientRect?.().width ?? 0;
      // P0 stays on the row: identity, the AI input, edit actions and More.
      // Quick AI actions only use what is left, so a narrow bar keeps More.
      const reserved =
        widthOf('[data-testid="editor-taskbar-identity"]') +
        widthOf('[data-testid="editor-taskbar-ai-tools"]') +
        widthOf('[data-testid="editor-taskbar-edit-segment"]') +
        widthOf('[data-testid="editor-taskbar-more"]') +
        48;
      // Touch targets expand every button to 48px; reserve the real size so
      // the quick-action count cannot reintroduce overflow.
      const touchTargets =
        typeof window.matchMedia === "function" &&
        window.matchMedia(TASKBAR_TOUCH_TARGET_QUERY).matches;
      setQuickAiLimit(
        quickAiActionLimit(lane.clientWidth - reserved, quickAiItemWidth(touchTargets)),
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(lane);
    return () => observer.disconnect();
  }, [selectionKey, type, hasSelection, timelineExpanded]);
  useLayoutEffect(() => {
    if (!docRect || !active || docked) return;
    const place = () => {
      const bar = barRef.current;
      const parent = bar?.offsetParent?.getBoundingClientRect();
      const origin = {
        x: parent?.left || 0,
        y: parent?.top || 0
      };
      const next = clampQuickbar({
        ...docRect,
        x: docRect.x + origin.x,
        y: docRect.y + origin.y
      }, bar?.offsetWidth || 400, window.innerWidth);
      setPosition({
        left: next.left - origin.x,
        top: next.top - origin.y
      });
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (barRef.current) observer?.observe(barRef.current);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [docRect, active, docked, selectionKey, aiInputOpen, type, mobilePortal]);
  // The More menu is always mounted, so its placement is measured when it
  // opens: near the top of the window it drops below the bar, otherwise it
  // grows upward, never taller than the space on the chosen side. Reopening
  // starts at the first group again.
  useLayoutEffect(() => {
    if (!moreOpen) return;
    if (moreMenuRef.current) moreMenuRef.current.scrollTop = 0;
    if (typeof window === "undefined") return;
    const rect = barRef.current?.getBoundingClientRect?.();
    if (!rect) return;
    const above = Math.max(0, rect.top - 16);
    const below = Math.max(0, window.innerHeight - rect.bottom - 16);
    // In the docked mobile layout the AI panel owns the bottom of the screen,
    // so a downward menu would be covered even when it is technically inside
    // the viewport.
    const belowChosen = docked ? false : below >= above;
    setMoreMenuLayout({
      below: belowChosen,
      maxHeight: Math.max(160, Math.floor(belowChosen ? below : above)),
    });
  }, [moreOpen, docked]);

  const effectiveAiMode = aiInputMode === "qwen-svg" ? "qwen-svg" : hasSelection && typeof onRepaint === "function" ? "repaint" : aiInputMode;
  useLayoutEffect(() => {
    if (!aiInputOpen) {
      setAiCaretLeft(null);
      return;
    }
    const bar = barRef.current;
    const popover = aiPopoverRef.current;
    if (!bar || !popover) return;
    const modeSpec = AI_PROMPT_MODES[effectiveAiMode];
    const targetTestId = modeSpec
      ? modeSpec.triggerTestId
      : effectiveAiMode === "repaint"
        ? hasSelection
          ? "editor-taskbar-ai-sparkle"
          : "editor-taskbar-ai-repaint-btn"
        : "editor-taskbar-ai-sparkle";
    const trigger = bar.querySelector(`[data-testid="${targetTestId}"]`);
    if (!trigger) {
      setAiCaretLeft(null);
      return;
    }
    const triggerRect = trigger.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    if (!popRect.width) return;
    const raw = triggerRect.left + triggerRect.width / 2 - popRect.left;
    setAiCaretLeft(Math.max(24, Math.min(popRect.width - 24, raw)));
  }, [aiInputOpen, effectiveAiMode, hasSelection, selectionKey, type]);
  useLayoutEffect(() => {
    if (!aiToolsOpen) {
      setAiMenuOffset(0);
      return;
    }
    if (typeof window === "undefined") return;
    const bar = barRef.current;
    const trigger = bar?.querySelector?.('[data-testid="editor-taskbar-ai-tools"]');
    const menu = bar?.querySelector?.('[data-testid="editor-taskbar-ai-tools-menu"]');
    if (!trigger || !menu) return;
    const triggerRect = trigger.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 240;
    setAiMenuOffset(
      clampAiMenuLeft(triggerRect.left, menuWidth, window.innerWidth),
    );
  }, [aiToolsOpen, selectionKey, type]);
  // One tab stop for the face actions; arrow keys move it. The menus keep
  // their own roving model, so their items are excluded.
  useLayoutEffect(() => {
    if (!moreOpen) return;
    const menu = barRef.current?.querySelector?.(
      '[data-testid="editor-taskbar-more-menu"]',
    );
    menu?.querySelector?.('[role="menuitem"]:not([disabled])')?.focus?.();
  }, [moreOpen]);
  // A selection change can remove the action that had focus. Move focus to a
  // predictable neighbour instead of dropping it on <body>, but only when the
  // user was still in the toolbar (a click elsewhere clears the record).
  useLayoutEffect(() => {
    const previous = focusedActionRef.current;
    if (!previous?.element || previous.element.isConnected) return;
    focusedActionRef.current = null;
    const lane = actionsRef.current;
    if (!lane) return;
    const active =
      typeof document === "undefined" ? null : document.activeElement;
    if (active && active !== document.body && !lane.contains(active)) return;
    const fallback = chooseFallbackAction(
      rovingActionElements(lane),
      previous.segment,
    );
    fallback?.focus?.();
    if (fallback) rovingActionIdRef.current = fallback.dataset?.testid ?? null;
  }, [selectionKey, type, hasSelection]);
  useLayoutEffect(() => {
    const items = rovingActionElements(actionsRef.current);
    if (!items.length) return;
    let index = items.findIndex(
      (item) => item.dataset?.testid === rovingActionIdRef.current,
    );
    if (index < 0) index = 0;
    items.forEach((item, itemIndex) => {
      item.tabIndex = itemIndex === index ? 0 : -1;
    });
  });
  useEffect(() => {
    if (!active || typeof window === "undefined") return undefined;
    // v2 board view is the published contract; shot detail fields stay for the
    // timeline and preview consumers. Never expose tickets or authorization
    // ids: the agent may read a status, not spending authority.
    const currentBoard = () =>
      storyboardBoardRef.current ??
      createBoard({
        id: storyboardProjectId,
        mode: storyboardModeRef.current,
        shots: storyboardRef.current ?? [],
      });
    const read = () => {
      const board = currentBoard();
      const view = boardView(board, {
        srt: buildStoryboardSrt(board.shots ?? [], {
          fps: engine?.getDocument?.()?.timeline?.fps ?? 30,
        }),
      });
      return {
        ...view,
        // The bridge is readable by the agent: expose outcomes, never the
        // short-lived authorization id that could claim a provider submit.
        receipts: (board.receipts ?? []).map(({ authorizationId, ...receipt }) => receipt),
        pricing: { ...board.pricing, total: view.estimate.total },
        canUndo: storyboardPastRef.current.length > 0,
        canRedo: storyboardFutureRef.current.length > 0,
        shots: view.shots.map((entry, index) => {
          const shot = board.shots[index] ?? {};
          return {
            ...entry,
            inPoint: shot.inPoint,
            outPoint: shot.outPoint,
            fit: shot.fit,
            transitionIn: shot.transitionIn,
            transitionDuration: shot.transitionDuration,
            captionText: shot.captionText,
            subtitleIn: shot.subtitleIn,
            subtitleOut: shot.subtitleOut,
            volume: shot.volume,
            muted: shot.muted,
            fadeIn: shot.fadeIn,
            fadeOut: shot.fadeOut,
            keyframeId: shot.keyframeId ?? null,
            thumbnail: shot.thumbnail ?? null,
          };
        }),
      };
    };
    const bridge = {
      read,
      // The agent asks for a review; only a human click in the panel below
      // creates a ticket, and the ticket never travels back through this call.
      async requestReview(request = {}) {
        const board = storyboardBoardRef.current;
        const shot = board?.shots?.find((item) => item.id === request.shotId);
        if (!board || !shot) return { gate: { ok: false, reason: "storyboardShotMissing" }, submitted: false };
        const gate = submissionGate(board, shot.id);
        if (!gate.ok) return { gate, submitted: false };
        let submission;
        try {
          submission = await prepareStoryboardSubmission({ board, shotId: shot.id });
        } catch (error) {
          return { gate: { ...gate, ok: false, reason: error?.code ?? "preflightFailed" }, submitted: false };
        }
        setReviewRequest({
          shotId: shot.id,
          index: board.shots.indexOf(shot),
          versionHash: shot.versionHash,
          mode: board.mode,
          providerId: submission.providerId,
          modelId: submission.modelId,
          quote: submission.quote,
        });
        setAiInputOpen(true);
        return { gate, submitted: false };
      },
      async edit(operation) {
        if (operation.op === "set_mode") {
          changeStoryboardMode(operation.mode);
          return read();
        }
        // Approval and submission are human acts. A model or script may edit
        // the board, but it may never grant approval or spend money through
        // the bridge: the review panel's trusted click is the only path.
        if (operation.op === "approve" || operation.op === "unapprove" || operation.op === "submit") {
          throw Object.assign(new Error("storyboardHumanConfirmationRequired"), {
            code: "storyboardHumanConfirmationRequired",
          });
        }
        if (operation.op === "cancel") {
          cancelPendingShot();
          commitBoard({ type: "cancel", index: operation.index ?? 0 });
          return read();
        }
        const invalid = validateStoryboardOperation(operation);
        if (invalid) throw Object.assign(new Error(invalid), { code: invalid });
        if (operation.op === "read") return read();
        if (operation.op === "undo") {
          undoStoryboard();
          return read();
        }
        if (operation.op === "redo") {
          redoStoryboard();
          return read();
        }
        if (operation.op === "export") {
          return (async () => {
          const movie = await (renderStoryboardRef.current?.() ?? null);
          if (!movie) return { ...read(), exported: false };
          const limit = 24 * 1024 * 1024;
          let mp4Base64 = null;
          let mp4TooLarge = false;
          if (movie.blob.size <= limit) {
            const bytes = new Uint8Array(await movie.blob.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 8192) {
              binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
            }
            mp4Base64 = btoa(binary);
          } else {
            mp4TooLarge = true;
          }
          return {
            ...read(),
            exported: true,
            movie: {
              filename: movie.filename,
              srtFilename: movie.srtFilename,
              srt: movie.srt,
              duration: movie.duration,
              frames: movie.frames,
              width: movie.width,
              height: movie.height,
              partial: movie.partial,
              mp4Base64,
              mp4TooLarge,
            },
          };
          })();
        }
        if (!canRunStoryboardOperation(storyboardRef.current, operation)) {
          throw Object.assign(new Error("STORYBOARD_EMPTY"), { code: "STORYBOARD_EMPTY" });
        }
        if (operation.op === "add" && operation.videoUrl) {
          // A seeded clip is real media: bind its content hash so two different
          // clips never share a still/approval identity just because both have
          // no extracted thumbnail yet.
          const assetHash = await fetch(operation.videoUrl)
            .then((response) => response.blob())
            .then((blob) => sha256Hex(blob))
            .catch(() => null);
          commitStoryboard((shots) => {
            const next = applyStoryboardOperation(shots, operation);
            const added = next.at(-1);
            return next.map((shot) =>
              shot.id === added?.id
                ? {
                    ...shot,
                    action: operation.action ?? shot.action,
                    imagePrompt: operation.imagePrompt ?? shot.imagePrompt,
                    motionPrompt: operation.motionPrompt ?? shot.motionPrompt,
                    captionText: operation.caption ?? shot.captionText,
                    assetHash,
                    videoAsset: { ...shot.videoAsset, assetHash },
                  }
                : shot,
            );
          });
        } else {
          commitStoryboard((shots) => applyStoryboardOperation(shots, operation));
        }
        return read();
      },
    };
    window.__vooStoryboard = bridge;
    return () => {
      if (window.__vooStoryboard === bridge) delete window.__vooStoryboard;
    };
  }, [engine, active]);

  if (!active) return null;
  const action = (id, icon, onClick, extra = {}) => <Action key={id} id={id} label={label(id)} icon={icon} onClick={onClick} {...extra} />;
  const dispatch = (prompt, context, intentOverride = null, attachments = null) => {
    const payload = {
      prompt,
      intent: intentOverride || prompt,
      context: context || extractNodeContext(node),
      ...(Array.isArray(attachments) && attachments.length ? { attachments } : {}),
      autoSend: true
    };
    dispatchToAgent(payload);
    onDispatch?.(payload);
    setAiInputOpen(false);
    setAiInputMode(defaultAiInputMode());
  };
  const isRepaintInput = effectiveAiMode === "repaint" && typeof onRepaint === "function";
  const webPlatforms = getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY);
  const isWebRedesign = effectiveAiMode === "image-redesign" && getSetting(ONBOARDING_MODE_KEY) === "lightweight" &&
    (webPlatforms === "gemini" || (Array.isArray(webPlatforms) && webPlatforms.includes("gemini")));
  const isWebAiInput =
    effectiveAiMode === "chatgpt-web" ||
    effectiveAiMode === "gemini-web" ||
    effectiveAiMode === "web-design" ||
    isWebRedesign;
  const isStoryboardMode = effectiveAiMode === "selection-to-video" || effectiveAiMode === "video-edit";
  function cancelPendingShot() {
    const shotId = pendingShotRef.current?.shotId;
    if (shotId) clearShotAuthorizations(shotId);
    pendingShotRef.current?.cancel?.();
    pendingShotRef.current = null;
  }
  function dropMovie() {
    const movie = renderedMovieRef.current;
    if (!movie) return;
    releaseMovieUrls(movie, releasedAssetUrlsRef.current);
    renderedMovieRef.current = null;
    setRenderedMovie(null);
  }
  const applyStoryboardBoard = (board) => {
    storyboardBoardRef.current = board;
    storyboardModeRef.current = board.mode;
    storyboardRef.current = board.shots;
    setStoryboardMode(board.mode);
    setStoryboard(board.shots);
    setStoryboardBoardInStore(board);
    saveStoryboardBoard(storyboardProjectId, board);
  };
  const commitBoard = (action) => {
    const current =
      storyboardBoardRef.current ??
      createBoard({
        id: storyboardProjectId,
        mode: storyboardModeRef.current,
        shots: storyboardRef.current ?? [],
      });
    const next = boardReducer(current, action);
    if (next === current) return;
    // Any edit to the board makes the last MP4 describe an older cut.
    dropMovie();
    storyboardPastRef.current.push(current);
    if (storyboardPastRef.current.length > 50) storyboardPastRef.current.shift();
    storyboardFutureRef.current = [];
    applyStoryboardBoard(next);
  };
  const commitStoryboard = (updater) => {
    const current = storyboardRef.current;
    const next = typeof updater === "function" ? updater(current) : updater;
    if (next === current) return;
    commitBoard({ type: "shots_replace", shots: next ?? [] });
  };
  const changeStoryboardMode = (mode) => {
    if (mode !== "llm_animation" && mode !== "video_model") return;
    if (storyboardModeRef.current === mode) return;
    // The reducer retires every approval (v2 version invalidation) while the
    // existing clips stay on the shots and remain playable.
    commitBoard({ type: "set_mode", mode });
  };
  const undoStoryboard = () => {
    const previous = storyboardPastRef.current.pop();
    if (previous === undefined) return;
    storyboardFutureRef.current.push(storyboardBoardRef.current);
    applyStoryboardBoard(previous);
  };
  const redoStoryboard = () => {
    const next = storyboardFutureRef.current.pop();
    if (next === undefined) return;
    storyboardPastRef.current.push(storyboardBoardRef.current);
    applyStoryboardBoard(next);
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // One provider job per ticket: poll the task, then settle the exact receipt.
  // The reducer records a late answer as stale when the shot version moved.
  const followShotVideoJob = async ({ receiptId, shotId, providerId, modelId, taskId }) => {
    if (!taskId) {
      commitBoard({ type: "generation_failed", receiptId });
      return;
    }
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      await wait(1000);
      let state;
      try {
        state = await fetchRegisteredProviderJob({ providerId, mediaType: "video", taskId });
      } catch (error) {
        if (error?.code === "providerTimeout" || error?.code === "providerNetworkError") continue;
        commitBoard({ type: "generation_failed", receiptId });
        return;
      }
      if (state?.status === REMOTE_JOB_STATUS.FAILED) {
        commitBoard({ type: "generation_failed", receiptId });
        return;
      }
      if (state?.status !== REMOTE_JOB_STATUS.COMPLETED) continue;
      const url = (state.urls ?? []).find(Boolean) ?? null;
      if (!url) {
        commitBoard({ type: "generation_failed", receiptId });
        return;
      }
      let assetId = null;
      let assetHash = null;
      try {
        const blob = await (await fetch(url)).blob();
        assetHash = await sha256Hex(blob);
        assetId = await persistStoryboardVideo(storyboardProjectId, shotId, blob);
      } catch {
        // The URL still plays in this session when persistence fails.
      }
      commitBoard({
        type: "generation_result",
        receiptId,
        taskId,
        asset: { url, assetId, model: modelId, generatedAt: Date.now() },
        assetHash,
        model: modelId,
      });
      return;
    }
    commitBoard({ type: "generation_failed", receiptId });
  };
  // The single human-confirmed submit path used by the review panel.
  // `expected` is the exact review the human saw; a changed shot version,
  // model or quote refuses instead of spending on something not reviewed.
  const quoteSignature = (quote) =>
    JSON.stringify({
      available: Boolean(quote?.available),
      amount: quote?.amount ?? null,
      currency: quote?.currency ?? null,
    });
  const submitShot = async (index, expected = null) => {
    const board = storyboardBoardRef.current;
    const shot = board?.shots?.[index];
    if (!board || !shot) {
      throw Object.assign(new Error("storyboardShotMissing"), { code: "storyboardShotMissing" });
    }
    if (submittingShotsRef.current.has(shot.id)) {
      throw Object.assign(new Error("storyboardGenerationInFlight"), { code: "storyboardGenerationInFlight" });
    }
    submittingShotsRef.current.add(shot.id);
    try {
    const submission = await prepareStoryboardSubmission({ board, shotId: shot.id });
    if (
      expected &&
      (shot.id !== expected.shotId ||
        shot.versionHash !== expected.versionHash ||
        board.mode !== expected.mode ||
        submission.providerId !== expected.providerId ||
        submission.modelId !== expected.modelId ||
        quoteSignature(submission.quote) !== quoteSignature(expected.quote))
    ) {
      throw Object.assign(new Error("storyboardReviewOutdated"), { code: "storyboardReviewOutdated" });
    }
    if (board.mode === "llm_animation") {
      await renderLlmAnimationShot({ board, shot });
      return { submitted: true, localOnly: true };
    }
    const ticket = confirmShot({
      board,
      shotId: shot.id,
      providerId: submission.providerId,
      modelId: submission.modelId,
      request: submission.request,
      quote: submission.quote,
    });
    registerShotAuthorization(ticket, { boardId: board.id });
    const authorized = takeShotAuthorization(shot.id, {
      versionHash: shot.versionHash,
      boardId: board.id,
    });
    if (!authorized) {
      throw Object.assign(new Error("storyboardConfirmationRequired"), { code: "storyboardConfirmationRequired" });
    }
    try {
      const result = await submitStoryboardShot({
        board,
        shotId: shot.id,
        ticket: authorized,
        providerId: submission.providerId,
        modelId: submission.modelId,
        request: submission.request,
        dispatch: async ({ board: nextBoard, shot: nextShot, receipt }) => {
          // Publish the in-flight receipt before the network wait so an edit
          // during the request is compared against the real shot version.
          applyStoryboardBoard(nextBoard);
          const provider = await submitRegisteredProviderJob({
            providerId: submission.providerId,
            mediaType: "video",
            request: submission.request,
            authorizationId: receipt.authorizationId,
          });
          void followShotVideoJob({
            receiptId: receipt.id,
            shotId: nextShot.id,
            providerId: submission.providerId,
            modelId: submission.modelId,
            taskId: provider?.taskId ?? null,
          });
          return provider;
        },
      });
      return { submitted: true, taskId: result?.taskId ?? null, receiptId: result?.receipt?.id ?? null };
    } catch (error) {
      if (error?.board) applyStoryboardBoard(error.board);
      throw error;
    }
    } finally {
      submittingShotsRef.current.delete(shot.id);
    }
  };
  const confirmReview = async () => {
    const request = reviewRequest;
    if (!request) return;
    setReviewBusy(true);
    setStoryboardError(null);
    try {
      await submitShot(request.index, request);
      setReviewRequest(null);
    } catch (error) {
      // A stale quote or shot must be reviewed again, never silently re-priced.
      if (error?.code === "storyboardReviewOutdated") setReviewRequest(null);
      setStoryboardError(error?.code ?? error?.message ?? "storyboardSubmitFailed");
    } finally {
      setReviewBusy(false);
    }
  };
  function releaseStoryboardAssets(shots = storyboardRef.current) {
    releaseShotAssetUrls(shots, releasedAssetUrlsRef.current);
  }
  const closeAiInput = () => {
    renderAbortRef.current?.abort();
    cancelPendingShot();
    releaseStoryboardAssets();
    dropMovie();
    audioCacheRef.current.clear();
    storyboardPastRef.current = [];
    storyboardFutureRef.current = [];
    setAiInputOpen(false);
    setAiInputMode(defaultAiInputMode());
    setStoryboard(null);
    setStoryboardError(null);
    setReviewRequest(null);
    storyboardRequestRef.current = null;
  };
  const toggleAiTools = () => {
    setAiToolsOpen(false);
    setMoreOpen(false);
    setAdjustOpen(false);
    setImageTo3dOpen(false);
    setTimelineExpanded(false);
    setTimelinePlaying(false);
    if (aiInputOpen) {
      closeAiInput();
      return;
    }
    setAiInputMode(defaultAiInputMode());
    setHoverOpened(false);
    setAiInputOpen(true);
  };
  const toggleAiMenu = () => {
    setMoreOpen(false);
    setAdjustOpen(false);
    setImageTo3dOpen(false);
    setTimelineExpanded(false);
    setTimelinePlaying(false);
    if (aiInputOpen) closeAiInput();
    setAiToolsOpen((open) => !open);
  };
  const openAiPromptMode = (mode) => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    if (aiInputOpen && effectiveAiMode === mode) {
      closeAiInput();
      return;
    }
    setMoreOpen(false);
    setAiToolsOpen(false);
    setAdjustOpen(false);
    setImageTo3dOpen(false);
    setTimelineExpanded(false);
    setTimelinePlaying(false);
    setWebGenStatus(null);
    setHoverOpened(false);
    setAiInputMode(mode);
    setAiInputOpen(true);
    // Reopening the video prompt must show the board that is already saved for
    // this project, not an empty prompt: closing the popover only releases the
    // preview assets, it does not delete the storyboard.
    const savedBoard = storyboardBoardRef.current;
    if ((mode === "selection-to-video" || mode === "video-edit") && savedBoard?.shots?.length) {
      setStoryboard(savedBoard.shots);
      setStoryboardMode(savedBoard.mode ?? null);
    }
  };
  const collectStoryboardCandidates = () => {
    const selectedNodes = engine?.getSelectedNodes?.();
    const raw = Array.isArray(selectedNodes) && selectedNodes.length
      ? selectedNodes
      : node
        ? [node]
        : [];
    const docNodes = engine?.getDocument?.()?.nodes ?? [];
    const expanded = [];
    for (const item of raw) {
      if (!item) continue;
      if (isSectionNode(item) && docNodes.length) {
        const children = docNodes.filter(
          (candidate) => candidate.parentId === item.id && candidate.visible !== false,
        );
        if (children.length > 0) {
          expanded.push(...children);
          continue;
        }
      }
      expanded.push(item);
    }
    return expanded.sort((a, b) => {
      const rowDiff = Math.round((a?.y ?? 0) / 64) - Math.round((b?.y ?? 0) / 64);
      if (rowDiff !== 0) return rowDiff;
      return (a?.x ?? 0) - (b?.x ?? 0);
    });
  };
  const extractSelectedReferenceImages = (limit = 4, candidates = collectStoryboardCandidates()) => {
    const results = [];
    for (const item of candidates) {
      if (!item || results.length >= limit) continue;
      const dataUrl =
        bitmapToPngDataUrl(getBitmap?.(item)) ||
        (item.id ? engine?.exportNodePng?.(item.id) : null) ||
        (typeof item.dataUrl === "string" && item.dataUrl.startsWith("data:") ? item.dataUrl : null) ||
        (typeof item.src === "string" && item.src.startsWith("data:") ? item.src : null);
      if (dataUrl) results.push({ dataUrl, name: item.name || item.kind || `Frame ${results.length + 1}` });
    }
    return results;
  };
  /** Selection snapshot for the AI: rendered pixels and/or the object tree. */
  const readSelectionReferenceContext = (target, limit = 6, { keepImages = false } = {}) => {
    const candidates = collectStoryboardCandidates();
    const rendered =
      target === "raster" || keepImages
        ? extractSelectedReferenceImages(limit, candidates)
        : [];
    const context = buildSelectionContext(
      {
        nodes: candidates,
        documentNodes: engine?.getDocument?.()?.nodes ?? [],
        images: rendered,
      },
      target,
    );
    return { context, rendered };
  };
  const referenceAttachments = (entries = []) =>
    entries.map((entry, index) => ({
      kind: "image",
      name: entry.name || `Frame ${index + 1}`,
      dataUrl: entry.dataUrl,
      mimeType: "image/png",
    }));
  const extractSelectionBundleContext = (baseContext) => {
    const candidates = collectStoryboardCandidates();
    const items = candidates.map((item) => extractNodeContext(item)).filter(Boolean);
    const frameCount = items.filter((item) => item.layerType === "frame").length;
    const imageCount = items.filter((item) => item.layerType === "image").length;
    return {
      ...(baseContext || extractNodeContext(node)),
      ...(isSectionNode(node) ? { sectionId: node.id, layerType: "section" } : {}),
      selectedIds: ids,
      selectedCount: count || items.length,
      frameCount,
      imageCount,
      items,
    };
  };
  const openWebAiPlatform = (platform, { hover = false } = {}) => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    if (webGenRequest.current) return;
    const nextMode = platform === "gemini" ? "gemini-web" : "chatgpt-web";
    if (aiInputOpen && effectiveAiMode === nextMode) {
      if (!hover) closeAiInput();
      return;
    }
    setMoreOpen(false);
    setAdjustOpen(false);
    setImageTo3dOpen(false);
    setTimelineExpanded(false);
    setTimelinePlaying(false);
    setWebGenStatus(null);
    setHoverOpened(hover);
    setAiInputMode(nextMode);
    setAiInputOpen(true);
  };
  const runWebAiPrompt = async (prompt) => {
    if (webGenRequest.current) return;
    const platform =
      effectiveAiMode === "gemini-web" ||
      effectiveAiMode === "web-design" ||
      isWebRedesign
        ? "gemini"
        : "chatgpt";
    const provider = platform === "gemini" ? "Gemini" : "ChatGPT";
    const htmlJob =
      effectiveAiMode === "web-design" ||
      isWebRedesign ||
      (type === "image" &&
        isEditableWebDesignPrompt(prompt) &&
        (platform === "gemini" || platform === "chatgpt"));
    const activeDocumentId = useDesignStore.getState().activeDocumentId;
    const previousDesignHtml =
      effectiveAiMode === "web-design" &&
      lastWebDesignRef.current.documentId === activeDocumentId
        ? lastWebDesignRef.current.html
        : "";
    const nextPrompt =
      effectiveAiMode === "web-design"
        ? buildWebDesignPrompt(prompt, previousDesignHtml)
        : prompt;
    const contextTarget = htmlJob ? "code" : "raster";
    const { context: referenceContext, rendered } = readSelectionReferenceContext(
      contextTarget,
      4,
      { keepImages: isWebRedesign },
    );
    const images = rendered.map((entry) => entry.dataUrl);
    const contextPrompt = selectionContextPrompt(referenceContext);
    const promptWithContext = contextPrompt
      ? `${contextPrompt}\n\n${nextPrompt}`
      : nextPrompt;
    const controller = new AbortController();
    const canCommit = () => !controller.signal.aborted && useDesignStore.getState().activeDocumentId === activeDocumentId;
    webGenRequest.current = controller;
    setWebGenBusy(true);
    setWebGenStatus({ text: t("editor.taskbar.webImage.opening", { provider }) });
    try {
      const bridge = await resolveWebImageBridge();
      controller.signal.throwIfAborted();
      if (!bridge) {
        setExtensionGuide({ open: true, platform });
        return;
      }
      // A redesign needs the selected image; a fresh HTML/SVG design does not.
      if (htmlJob && isWebRedesign && !images.length) throw Object.assign(new Error("noReference"), { code: "noReference" });
      const generate = (text, onProgress) => generateImageWeb({
        provider: platform,
        prompt: text,
        count: htmlJob ? 1 : 4,
        images,
        ...(htmlJob ? { medium: "html" } : {}),
      }, {
        bridge,
        signal: controller.signal,
        onProgress,
      });
      const result = await generate(
        htmlJob
          ? [images.length ? t("editor.taskbar.imageRedesignPrompt") : "", promptWithContext].filter(Boolean).join("\n")
          : t("editor.taskbar.webImage.generateFromBrief", { prompt: promptWithContext }),
        ({ stage }) => {
          if (stage === "login_required") {
            setWebGenStatus({ text: t("agent.error.loginRequired", { provider }) });
          }
          if (["submitting", "generating", "downloading"].includes(stage)) {
            const status = htmlJob && stage === "generating" ? "designing" : stage;
            setWebGenStatus({ text: t(`editor.taskbar.webImage.${status}`, { provider }) });
          }
        },
      );
      controller.signal.throwIfAborted();
      if (htmlJob) {
        const { importGeneratedDesign } = await import("./browser_drawer/generated_design_html.js");
        await importGeneratedDesign({ result, engine, node, title: t("editor.taskbar.webImage.designTitle"), canCommit });
        if (effectiveAiMode === "web-design" && result.html) {
          lastWebDesignRef.current = { documentId: activeDocumentId, html: result.html };
        }
      } else {
        const urls = (result.images ?? []).map((image) => image.dataUrl).filter(Boolean);
        if (!urls.length) throw Object.assign(new Error(result.error || "noImages"), { code: result.code || "noImages" });
        if (urls.length > 1) await insertWebImageBatch(engine, urls, canCommit);
        else if (!(await engine?.insertImage?.(urls[0]))) throw new Error("Image insertion failed");
      }
      closeAiInput();
    } catch (error) {
      if (!controller.signal.aborted) {
        const code = {
          needsDesktopApp: "extensionNotLinked",
          bridgeUnreachable: "extensionNotLinked",
          extensionReloaded: "extensionNotLinked",
          callTimeout: "timeout",
          jobTimeout: "timeout",
        }[error?.code] ?? error?.code;
        const key = ["loginRequired", "composerMissing", "timeout", "noImages"].includes(code)
          ? `agent.error.${code}`
          : ["platformBusy", "platformTabNotReady", "extensionNotLinked", "noHtml", "noReference", "editorChanged"].includes(code)
            ? `editor.taskbar.webImage.${code}`
            : "editor.ai.failed";
        setWebGenStatus({ text: t(key, { provider }), error: true });
      }
    } finally {
      webGenRequest.current = null;
      setWebGenBusy(false);
    }
  };
  const webAiMenuItems = [
    {
      id: "chatgpt-web",
      icon: <WebAiBrandIcon providerId="chatgpt" size={14} />,
      label: t("editor.taskbar.chatgptWeb"),
      onClick: () => openWebAiPlatform("chatgpt"),
    },
    {
      id: "gemini-web",
      icon: <WebAiBrandIcon providerId="gemini" size={14} />,
      label: t("editor.taskbar.geminiWeb"),
      onClick: () => openWebAiPlatform("gemini"),
    },
  ];
  const moreMenuAnchorY = docRect?.y ?? node?.y ?? 0;
  const moreMenuBelow = !docked && moreMenuAnchorY < 320;
  const moreMenuPlacement = moreMenuLayout?.below ?? moreMenuBelow;
  const moreButton = (
    action("more", (
      <span className="relative flex items-center justify-center">
        <IconMore size={14} strokeWidth={1.5} />
        <span
          aria-hidden="true"
          data-testid="editor-taskbar-more-ai-mark"
          className="absolute -right-1.5 -top-1.5 flex items-center justify-center text-accent-purple"
        >
          <AiMoreMark size={8} />
        </span>
      </span>
    ), () => {
      setMoreOpen(!moreOpen);
      setAiToolsOpen(false);
      setAdjustOpen(false);
      setImageTo3dOpen(false);
      closeAiInput();
    }, {
      label: t("editor.taskbar.moreAiHint"),
      active: moreOpen,
      "aria-haspopup": "menu",
      "aria-expanded": moreOpen
    })
  );
  const toolItem = (id, icon, labelText, hint, onClick, extra = {}) => ({
    id,
    icon,
    label: labelText,
    hint,
    onClick: () => {
      setAiToolsOpen(false);
      onClick();
    },
    ...extra,
  });
  const selectedNodes =
    engine?.getSelectedNodes?.() ?? (node ? [node] : []);
  const selectedShotIds = shotIdsForSelection(
    engine?.getDocument?.()?.nodes ?? [],
    ids,
  );
  const shotBoard = storyboardBoardRef.current;
  const selectedShotIndex =
    selectedShotIds.length === 1
      ? (shotBoard?.shots ?? []).findIndex((shot) => shot.id === selectedShotIds[0])
      : -1;
  const selectedShot =
    selectedShotIndex >= 0 ? shotBoard?.shots?.[selectedShotIndex] ?? null : null;
  const openShotEditor = () => {
    if (selectedShotIndex < 0) return;
    // The existing StoryboardReview already owns prompt, duration, camera and
    // keyframe editing; the shot selection only opens it on the right board.
    openAiPromptMode("selection-to-video");
  };
  const previewSelectedShot = () => {
    // Reuse the existing inline Frame preview: it plays the shot's content
    // without opening the generation settings or submitting anything.
    const nodes = engine?.getDocument?.()?.nodes ?? [];
    const frame = nearestShotFrame(nodes, ids[0]);
    if (!frame?.id || typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("voo:open-frame-preview", { detail: { nodeId: frame.id } }),
    );
  };
  const aiContexts = resolveAiContexts({
    node,
    count,
    mixed: isMixedSelection(selectedNodes),
    pixelSelection: hasSelection && typeof onRepaint === "function",
    maskEditing: Boolean(engine?.getMaskEdit?.()?.nodeId),
  });
  const aiContext = aiContexts[0];
  const aiContextLabel = selectedShot
    ? t("editor.taskbar.shotContext", {
        index: selectedShotIndex + 1,
        total: shotBoard?.shots?.length ?? 1,
      })
    : aiContexts
        .map((context) => t(AI_CONTEXT_LABEL_KEYS[context]))
        .join(" · ");
  const focusRovingMenuItem = (root, direction) => {
    const items = Array.from(
      root?.querySelectorAll?.('[role="menuitem"]:not([disabled])') ?? [],
    );
    if (!items.length) return;
    const current =
      typeof document === "undefined" ? -1 : items.indexOf(document.activeElement);
    const next = nextAiMenuIndex(items.length, current, direction);
    if (next >= 0) items[next]?.focus?.();
  };
  const focusRovingMenuItemSoon = (trigger, direction) => {
    const focus = () => {
      const menu = trigger?.parentElement?.querySelector?.('[role="menu"]');
      if (!menu || menu.hidden) return;
      focusRovingMenuItem(menu, direction);
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(focus);
    else if (typeof setTimeout === "function") setTimeout(focus, 0);
    else focus();
  };
  const setRovingAction = (button) => {
    const items = rovingActionElements(actionsRef.current);
    if (!items.length) return;
    rovingActionIdRef.current = button?.dataset?.testid ?? null;
    items.forEach((item) => {
      item.tabIndex = item === button ? 0 : -1;
    });
  };
  const handleActionRowFocus = (event) => {
    const button = event.target.closest?.("button");
    if (!button || button.closest?.('[role="menu"]')) return;
    setRovingAction(button);
    focusedActionRef.current = {
      id: button.dataset?.testid ?? null,
      segment:
        button.closest?.('[data-testid$="-segment"]')?.dataset?.testid ?? null,
      element: button,
    };
  };
  const handleActionRowBlur = (event) => {
    const next = event.relatedTarget;
    if (next && !actionsRef.current?.contains(next)) {
      focusedActionRef.current = null;
    }
  };
  const handleActionRowKeyDown = (event) => {
    const button = event.target.closest?.("button");
    if (!button || button.closest?.('[role="menu"]')) return;
    if (event.key === "ArrowDown") {
      if (button.getAttribute("aria-haspopup") !== "menu") return;
      event.preventDefault();
      button.click();
      focusRovingMenuItemSoon(button, "first");
      return;
    }
    const items = rovingActionElements(actionsRef.current);
    const current = items.indexOf(button);
    const next = nextRovingActionIndex(items.length, current, event.key);
    if (next === current) return;
    event.preventDefault();
    items[next]?.focus?.();
  };
  const handleAiMenuKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setAiToolsOpen(false);
      barRef.current
        ?.querySelector?.('[data-testid="editor-taskbar-ai-tools"]')
        ?.focus?.();
      return;
    }
    const direction = {
      ArrowDown: "next",
      ArrowUp: "prev",
      Home: "first",
      End: "last",
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    focusRovingMenuItem(event.currentTarget, direction);
  };
  const handleMoreMenuKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setMoreOpen(false);
      barRef.current
        ?.querySelector?.('[data-testid="editor-taskbar-more"]')
        ?.focus?.();
      return;
    }
    const direction = {
      ArrowDown: "next",
      ArrowUp: "prev",
      Home: "first",
      End: "last",
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    focusRovingMenuItem(event.currentTarget, direction);
  };
  const aiItemFactories = {
    [AI_ACTION.PIXEL_REPAINT]: () =>
      typeof onRepaint === "function"
        ? toolItem("ai-sparkle", <QuickbarAiIcon />, label("repaint"), t("editor.taskbar.aiToolHints.repaint"), () => {
            setAiInputMode("repaint");
            setAiInputOpen(true);
            setMoreOpen(false);
            setAdjustOpen(false);
          })
        : null,
    [AI_ACTION.REDESIGN]: () =>
      aiContext === AI_CONTEXT.IMAGE
        ? toolItem("ai-redesign", <LayoutTemplate size={14} strokeWidth={1.5} />, t("editor.taskbar.imageRedesign"), t("editor.taskbar.aiToolHints.imageRedesign"), () => openAiPromptMode("image-redesign"))
        : aiContext === AI_CONTEXT.FRAME
          ? toolItem("ai-redesign", <IconSparkles size={14} strokeWidth={1.5} />, t("editor.taskbar.aiRedesign"), t("editor.taskbar.aiToolHints.redesign"), () => openAiPromptMode("frame-redesign"))
          : toolItem("ai-redesign", <IconSparkles size={14} strokeWidth={1.5} />, t("editor.taskbar.aiRedesign"), t("editor.taskbar.aiToolHints.redesign"), () => openAiPromptMode("group-redesign")),
    [AI_ACTION.WEB_DESIGN]: () =>
      toolItem("ai-web-design", <Code2 size={14} strokeWidth={1.5} />, t("editor.taskbar.webDesign"), t("editor.taskbar.aiToolHints.webDesign"), () => openAiPromptMode("web-design")),
    [AI_ACTION.LAYOUT]: () =>
      aiContext === AI_CONTEXT.FRAME
        ? toolItem("ai-layout", <LayoutTemplate size={14} strokeWidth={1.5} />, t("editor.taskbar.aiSmartLayout"), t("editor.taskbar.aiToolHints.layout"), () => {
            dispatch(t("editor.taskbar.aiSmartLayoutPrompt"), extractNodeContext(node), "frame-layout");
          })
        : toolItem("ai-layout", <LayoutTemplate size={14} strokeWidth={1.5} />, t("editor.taskbar.aiSmartLayout"), t("editor.taskbar.aiToolHints.layout"), () => {
            dispatch(t("editor.taskbar.aiSmartLayoutPrompt"), extractSelectionBundleContext(), "group-layout");
          }),
    [AI_ACTION.RESTYLE]: () =>
      aiContext === AI_CONTEXT.SHAPE || aiContext === AI_CONTEXT.PATH
        ? toolItem("ai-restyle", <Palette size={14} strokeWidth={1.5} />, t("editor.taskbar.aiRestyle"), t("editor.taskbar.aiToolHints.restyle"), () => openAiPromptMode("shape-restyle"))
        : aiContext === AI_CONTEXT.FRAME
          ? toolItem("ai-restyle", <Palette size={14} strokeWidth={1.5} />, t("editor.taskbar.aiRestyle"), t("editor.taskbar.aiToolHints.restyle"), () => openAiPromptMode("frame-restyle"))
          : toolItem("ai-restyle", <Palette size={14} strokeWidth={1.5} />, t("editor.taskbar.aiRestyle"), t("editor.taskbar.aiToolHints.restyle"), () => openAiPromptMode("group-restyle")),
    [AI_ACTION.EDIT_SHAPE]: () =>
      toolItem("ai-edit-shape", <IconSparkles size={14} strokeWidth={1.5} />, t("editor.taskbar.aiEditShape"), t("editor.taskbar.aiToolHints.editShape"), () => openAiPromptMode("shape-edit")),
    [AI_ACTION.RENDER_SHAPE]: () =>
      toolItem("ai-render-shape", <IconWand size={14} strokeWidth={1.5} />, t("editor.taskbar.aiRenderShape"), t("editor.taskbar.aiToolHints.renderShape"), () => openAiPromptMode("shape-render")),
    [AI_ACTION.REWRITE]: () =>
      toolItem("ai-rewrite", <PenLine size={14} strokeWidth={1.5} />, t("editor.taskbar.aiRewrite"), t("editor.taskbar.aiToolHints.rewrite"), () => openAiPromptMode("text-rewrite")),
    [AI_ACTION.POLISH]: () =>
      toolItem("ai-polish", <IconWand size={14} strokeWidth={1.5} />, t("editor.taskbar.aiPolish"), t("editor.taskbar.aiToolHints.polish"), () => {
        dispatch(t("editor.taskbar.aiPolishPrompt"), extractNodeContext(node), "text-polish");
      }),
    [AI_ACTION.TRANSLATE]: () =>
      toolItem("ai-translate", <Languages size={14} strokeWidth={1.5} />, t("editor.taskbar.aiTranslate"), t("editor.taskbar.aiToolHints.translate"), () => openAiPromptMode("text-translate")),
    [AI_ACTION.REMOVE_BG]: () =>
      aiContext === AI_CONTEXT.IMAGE || removeBackground
        ? toolItem("ai-remove-bg", <IconMask size={14} strokeWidth={1.5} />, label("matting"), t("editor.taskbar.aiToolHints.matting"), () => { void removeBackground?.(); }, { disabled: maskBusy || !removeBackground })
        : null,
    [AI_ACTION.REPAINT]: () =>
      onRepaint
        ? toolItem("ai-repaint-btn", <IconPaint size={14} strokeWidth={1.5} />, label("repaint"), t("editor.taskbar.aiToolHints.repaint"), () => {
            if (aiInputOpen && isRepaintInput) {
              closeAiInput();
              return;
            }
            setAiInputMode("repaint");
            setAiInputOpen(true);
            setMoreOpen(false);
            setAdjustOpen(false);
            setImageTo3dOpen(false);
          }, { disabled: repaintBusy })
        : null,
    [AI_ACTION.OUTPAINT]: () =>
      onOutpaint
        ? toolItem("ai-outpaint", <IconExpand size={14} strokeWidth={1.5} />, label("outpaint"), t("editor.taskbar.aiToolHints.outpaint"), () => { void onOutpaint(); }, { disabled: repaintBusy })
        : null,
    [AI_ACTION.UPSCALE]: () =>
      onUpscale
        ? toolItem("ai-upscale", <IconImageUpscale size={14} strokeWidth={1.5} />, t("editor.upscale.2x"), t("editor.taskbar.aiToolHints.upscale"), () => { void onUpscale(2); }, { disabled: upscaleBusy })
        : null,
    [AI_ACTION.ENHANCE]: () =>
      onAutoEnhance
        ? toolItem("ai-enhance", <IconWand size={14} strokeWidth={1.5} />, label("autoEnhance"), t("editor.taskbar.aiToolHints.enhance"), () => { void onAutoEnhance(); })
        : null,
    [AI_ACTION.VECTORIZE]: () =>
      onVectorize || runUnlimitedSvg
        ? toolItem("ai-vectorize", <IconBend size={14} strokeWidth={1.5} />, unlimitedSvgBusy ? t("editor.unlimitedSvg.cancel") : vectorizeBusy ? t("editor.vectorize.cancel") : label("vectorize"), vectorizeProgress ? `${t("editor.vectorize.progress")} ${vectorizeProgress.index + 1}/${vectorizeProgress.total}` : t("editor.taskbar.aiToolHints.vectorize"), () => {
            setMoreOpen(false);
            setAdjustOpen(false);
            setImageTo3dOpen(false);
            closeAiInput();
            if (onVectorize) void onVectorize(vectorizeMode, { threshold: vectorizeThreshold, detail: vectorizeDetail });
            else void runUnlimitedSvg();
          })
        : null,
    [AI_ACTION.IMAGE_TO_3D]: () =>
      onImageTo3d
        ? toolItem("ai-image-to-3d", <IconBox3 size={14} strokeWidth={1.5} />, t("hy3d.action"), t("editor.taskbar.aiToolHints.imageTo3d"), () => {
            setImageTo3dOpen(true);
            setMoreOpen(false);
            setAdjustOpen(false);
            closeAiInput();
          }, { disabled: imageTo3dBusy })
        : null,
    [AI_ACTION.IMAGE_TO_VIDEO]: () =>
      toolItem("image-to-video", <Film size={14} strokeWidth={1.5} />, t("editor.taskbar.imageToVideo"), t("editor.taskbar.aiToolHints.imageToVideo"), () => {
        dispatchToAgent({
          prompt: t("editor.taskbar.imageToVideoPrompt"),
          intent: "image-to-video",
          context: extractNodeContext(node),
          autoSend: true,
          headless: true,
        });
      }),
    [AI_ACTION.GEN_IMAGE]: () =>
      toolItem("ai-gen-image", <IconImage size={14} strokeWidth={1.5} />, t("editor.taskbar.aiGenImage"), t("editor.taskbar.aiToolHints.genImage"), () => openAiPromptMode("selection-to-image")),
    [AI_ACTION.GEN_VIDEO]: () =>
      toolItem("ai-gen-video", <Film size={14} strokeWidth={1.5} />, t("editor.taskbar.aiGenVideo"), t("editor.taskbar.aiToolHints.genVideo"), () => openAiPromptMode("selection-to-video")),
    [AI_ACTION.GEN_HTML]: () =>
      toolItem("ai-gen-html", <Code2 size={14} strokeWidth={1.5} />, t("editor.taskbar.aiGenHtml"), t("editor.taskbar.aiToolHints.genHtml"), () => openAiPromptMode("selection-to-html")),
    [AI_ACTION.GEN_3D]: () =>
      toolItem("ai-gen-3d", <IconBox3 size={14} strokeWidth={1.5} />, t("editor.taskbar.aiGen3d"), t("editor.taskbar.aiToolHints.gen3d"), () => openAiPromptMode("selection-to-3d")),
    [AI_ACTION.VIDEO_TO_VIDEO]: () =>
      toolItem("video-to-video", <Sparkle size={14} strokeWidth={1.5} />, t("editor.taskbar.videoToVideo"), t("editor.taskbar.aiToolHints.videoEdit"), () => openAiPromptMode("video-edit")),
    [AI_ACTION.EDIT_3D]: () =>
      toolItem("ai-edit-3d", <IconSparkles size={14} strokeWidth={1.5} />, t("editor.taskbar.aiEdit3d"), t("editor.taskbar.aiToolHints.edit3d"), () => openAiPromptMode("model3d-edit")),
  };
  const aiToolGroups = aiActionGroupsForContexts(aiContexts)
    .map(({ context, actionIds }) => ({
      context,
      items: actionIds.map((id) => aiItemFactories[id]?.()).filter(Boolean),
    }))
    .filter((group) => group.items.length > 0);
  const allAiTools = aiToolGroups.flatMap((group) =>
    group.items.map((item) => ({ ...item, context: group.context })),
  );
  const batchVectorizeItem = (() => {
    if (type !== "multi" || !onVectorize) return null;
    const ids = engine?.getSelectedIds?.() ?? [];
    const allImages = ids.length > 0 && ids.every((id) => {
      const entry = engine?.getNode?.(id) ?? engine?.getDocument?.()?.nodes?.find((candidate) => candidate.id === id);
      return entry?.kind === "image";
    });
    if (!allImages) return null;
    return toolItem("ai-vectorize", <IconBend size={14} strokeWidth={1.5} />, vectorizeBusy ? t("editor.vectorize.cancel") : label("vectorize"), vectorizeProgress ? `${t("editor.vectorize.progress")} ${vectorizeProgress.index + 1}/${vectorizeProgress.total}` : t("editor.taskbar.aiToolHints.vectorize"), () => {
      setMoreOpen(false);
      setAdjustOpen(false);
      setImageTo3dOpen(false);
      closeAiInput();
      void onVectorize(vectorizeMode, { threshold: vectorizeThreshold, detail: vectorizeDetail });
    });
  })();
  if (batchVectorizeItem && !allAiTools.some((item) => item.id === "ai-vectorize")) allAiTools.push(batchVectorizeItem);
  const qwenSvgItem = qwenSvgEnabled
    ? toolItem("ai-vectorize-qwen", <IconBend size={14} strokeWidth={1.5} />, t("editor.qwenSvg.action"), t("editor.qwenSvg.actionHint"), () => openAiPromptMode("qwen-svg"))
    : null;
  if (qwenSvgItem && !allAiTools.some((item) => item.id === "ai-vectorize-qwen")) allAiTools.push(qwenSvgItem);
  const aiIconIds = new Set(AI_ACTION_ICON_IDS);
  const withSharedIcon = (item) =>
    aiIconIds.has(item.id) ? { ...item, icon: <AiActionIcon id={item.id} /> } : item;
  // Every AI entry point (quick actions and More) shares one item factory and
  // one icon, so a command cannot drift between the two surfaces.
  const aiTools = allAiTools.map(withSharedIcon);
  const quickAiItems = quickAiActionIds({
    contexts: aiContexts,
    storyboard: Boolean(storyboard?.length),
  })
    .map((id) => aiTools.find((item) => item.id === id))
    .filter(Boolean);
  const shotQuickItems = selectedShot
    ? [
        {
          id: "shot-edit",
          icon: <AiActionIcon id="storyboard" />,
          label: t("editor.taskbar.shotEdit"),
          onClick: openShotEditor,
        },
        {
          id: "shot-preview",
          icon: <IconPlay size={14} strokeWidth={1.5} />,
          label: t("editor.taskbar.shotPreview"),
          onClick: previewSelectedShot,
        },
      ]
    : [];
  const faceAiItems = [...shotQuickItems, ...quickAiItems].slice(0, quickAiLimit);
  const primaryImageActions = faceAiItems.length ? (
    <div
      data-testid="editor-taskbar-quick-ai"
      data-face-ai-limit={quickAiLimit}
      className="flex items-center gap-0.5"
    >
      {faceAiItems.map((item) =>
        action(item.id, item.icon, item.onClick, {
          label: item.label,
          disabled: item.disabled,
          ai: true,
        }),
      )}
    </div>
  ) : null;
  const ai = aiTools.length ? (
    <div data-testid="editor-taskbar-ai-group" data-ai-contexts={aiContexts.join(" ")} className="flex items-center gap-0.5">
      <div className="relative flex items-center">
        <EditorTooltip title={t("editor.bottomBar.askAi")} className="shrink-0">
          <button
            type="button"
            id="ai-tools"
            data-testid="editor-taskbar-ai-tools"
            aria-label={t("editor.bottomBar.askAi")}
            title={t("editor.bottomBar.askAi")}
            aria-keyshortcuts="ArrowDown"
            onClick={toggleAiTools}
            className={`${AI_SPLIT_MAIN} ${aiInputOpen ? "bg-white/15 text-white" : ""}`}
          >
            <IconSparkles size={14} strokeWidth={1.5} />
          </button>
        </EditorTooltip>
      </div>
    </div>
  ) : null;
  const islandDoc = timelineExpanded ? engine?.getDocument?.() : null;
  const showEmbeddedTimeline = Boolean(timelineExpanded && engine && islandDoc);
  const isIslandExpanded = aiInputOpen || showEmbeddedTimeline;
  const updateStoryboardShot = (index, patch) => {
    commitStoryboard((shots) =>
      patch.inPoint !== undefined || patch.outPoint !== undefined
        ? trimStoryboardShot(shots, index, patch)
        : (shots ?? []).map((shot, i) => (i === index ? { ...shot, ...patch } : shot)),
    );
  };
  const removeStoryboardShot = (index) => {
    if ((storyboardRef.current?.length ?? 0) <= 1) return;
    const removed = storyboardRef.current?.[index];
    if (removed?.id && pendingShotRef.current?.shotId === removed.id) {
      cancelPendingShot();
    }
    if (removed?.videoAsset) {
      releaseShotAssetUrls([removed], releasedAssetUrlsRef.current);
    }
    commitStoryboard((shots) => rippleDeleteStoryboardShot(shots, index));
  };
  const addStoryboardShot = () => {
    commitStoryboard((shots) => [
      ...(shots ?? []),
      createShot({ duration: 5 }),
    ]);
  };
  const moveStoryboardShot = (from, to) => {
    commitStoryboard((shots) => moveShotModel(shots, from, to));
  };
  const splitStoryboardShotAt = (index, sourceTime) => {
    commitStoryboard((shots) => splitStoryboardShot(shots, index, sourceTime));
  };
  const completeStoryboardText = async (prompt) => {
    const { streamLayoutText } = await import("../store/layout_action_helpers.js");
    return streamLayoutText({ prompt });
  };
  const runStoryboardSplit = async (story, { shotCount, totalSeconds } = {}) => {
    if (!story?.trim()) return;
    setStoryboardBusy(true);
    setStoryboardError(null);
    try {
      const shots = await splitStoryboard({
        story,
        shotCount: shotCount ?? Math.max(2, Math.min(6, storyboard?.length || 4)),
        totalSeconds: totalSeconds ?? Math.max(5, Math.round(totalDuration(storyboard ?? []) || 20)),
        complete: completeStoryboardText,
      });
      if (shots.length) commitStoryboard(shots);
    } catch {
      setStoryboardError(t("storyboard.error.split"));
    } finally {
      setStoryboardBusy(false);
    }
  };
  const regenerateShot = async (index) => {
    const shot = storyboard?.[index];
    if (!shot) return;
    setStoryboardBusy(true);
    setStoryboardError(null);
    try {
      const next = await regenerateStoryboardShot({ shot, complete: completeStoryboardText });
      if (next) commitStoryboard((shots) => replaceShot(shots, shot.id, next));
    } catch {
      setStoryboardError(t("storyboard.error.split"));
    } finally {
      setStoryboardBusy(false);
    }
  };
  const renderLlmAnimationShot = async ({ board, shot }) => {
    let ticket;
    try {
      // localOnly: no provider, no model, no authorization id, no charge.
      ticket = confirmShot({ board, shotId: shot.id });
      registerShotAuthorization(ticket, { boardId: board.id });
    } catch (error) {
      setStoryboardError(error?.code ?? t("storyboard.error.split"));
      return;
    }
    const authorized = takeShotAuthorization(shot.id, {
      versionHash: shot.versionHash,
      boardId: board.id,
    });
    let consumed;
    try {
      // Consumes the local ticket exactly once before any frame is drawn.
      consumed = consumeLocalAnimationTicket({ board, shotId: shot.id, ticket: authorized });
    } catch (error) {
      setStoryboardError(error?.code ?? t("storyboard.error.split"));
      return;
    }
    applyStoryboardBoard(consumed.board);
    const controller = new AbortController();
    pendingShotRef.current = { shotId: shot.id, cancel: () => controller.abort() };
    setStoryboardBusy(true);
    setStoryboardError(null);
    try {
      const doc = engine?.getDocument?.() ?? null;
      const movie = await renderLlmAnimationMovie({
        board: { ...consumed.board, shots: [consumed.shot] },
        output: outputPreset,
        fps: 30,
        signal: controller.signal,
        resolveAnimation: () =>
          consumed.shot.keyframeId && doc
            ? readAnimationFromTimeline(doc, consumed.shot.keyframeId)
            : null,
      });
      const assetUrl = URL.createObjectURL(movie.blob);
      const assetHash = await sha256Hex(movie.blob);
      applyStoryboardBoard(
        settleLocalAnimationRender({
          board: consumed.board,
          receiptId: consumed.receipt.id,
          movie,
          assetUrl,
          assetHash,
        }),
      );
    } catch (error) {
      applyStoryboardBoard(
        failLocalAnimationRender({ board: consumed.board, receiptId: consumed.receipt.id }),
      );
      if (!controller.signal.aborted) {
        setStoryboardError(error?.code ?? t("storyboard.error.render"));
      }
    } finally {
      pendingShotRef.current = null;
      setStoryboardBusy(false);
    }
  };
  const generateStoryboardShot = async (index) => {
    const shot = storyboard?.[index];
    if (!shot || pendingShotRef.current || shot.state === "generating") return;
    const board = storyboardBoardRef.current;
    if (!board?.mode) {
      setStoryboardError(t("storyboard.mode.required"));
      return;
    }
    // The user-reviewed shot list and quote must still match the live board;
    // confirmShot re-checks the immutable version hash and consumes nothing.
    let submission;
    try {
      submission = await prepareStoryboardSubmission({ board, shotId: shot.id });
    } catch (error) {
      setStoryboardError(error?.code ?? t("storyboard.error.split"));
      return;
    }
    if (board.mode === "llm_animation") {
      // LLM animation is a local render: a localOnly ticket, never a provider.
      await renderLlmAnimationShot({ board, shot });
      return;
    }
    let ticket;
    try {
      ticket = confirmShot({
        board,
        shotId: shot.id,
        providerId: submission.providerId,
        modelId: submission.modelId,
        request: submission.request,
        quote: submission.quote,
      });
    } catch (error) {
      setStoryboardError(error?.code ?? t("storyboard.error.split"));
      return;
    }
    // Authority stays in trusted app memory; the agent prompt only carries the
    // shot id, and the provider owner consumes the ticket there.
    registerShotAuthorization(ticket, { boardId: board.id });
    const knownIds = videoNodeIds(engine?.getDocument?.());
    commitStoryboard((shots) =>
      (shots ?? []).map((item) =>
        item.id === shot.id
          ? {
              ...item,
              state: "generating",
              retryCount: (item.retryCount ?? 0) + 1,
              promptSummary: shotPromptSummary(item),
              videoAsset: null,
              assetHash: null,
            }
          : item,
      ),
    );
    const cancel = watchForShotVideo({
      getDocument: () => engine?.getDocument?.(),
      knownIds,
      resolveAsset: (videoNode) =>
        videoAssetFromNode(videoNode, {
          loadBlob: async (assetId) =>
            (await import("../store/db.js")).getImageBlob(assetId),
          loadMetadata: (url) =>
            new Promise((resolve) => {
              const video = document.createElement("video");
              video.preload = "metadata";
              video.src = url;
              video.onloadedmetadata = () => {
                resolve({
                  duration: video.duration,
                  width: video.videoWidth,
                  height: video.videoHeight,
                });
                video.removeAttribute("src");
                video.load();
              };
              video.onerror = () => resolve(null);
            }),
        }),
      onReady: async (asset) => {
        pendingShotRef.current = null;
        let assetId = asset.assetId;
        if (!assetId && asset.url) {
          try {
            const blob = await (await fetch(asset.url)).blob();
            assetId = await persistStoryboardVideo(storyboardProjectId, shot.id, blob);
          } catch {
            // The URL still works for this session.
          }
        }
        commitStoryboard((shots) =>
          (shots ?? []).map((item) =>
            item.id === shot.id
              ? {
                  ...item,
                  videoAsset: { ...asset, assetId },
                  assetHash: asset.assetHash ?? null,
                  generatedAt: asset.generatedAt ?? Date.now(),
                  model: asset.model ?? "unknown",
                  duration: asset.duration ?? item.duration,
                  width: asset.width ?? null,
                  height: asset.height ?? null,
                  state: "generated",
                }
              : item,
          ),
        );
      },
      onFailed: () => {
        pendingShotRef.current = null;
        commitStoryboard((shots) => setShotState(shots, shot.id, "failed"));
        setStoryboardError(t("storyboard.error.generate"));
      },
      timeoutMs: 120_000,
      pollMs: 500,
    });
    pendingShotRef.current = { shotId: shot.id, cancel };
    dispatch(
      compileStoryboardPrompt([shot]),
      storyboardRequestRef.current?.context ?? extractNodeContext(node),
      storyboardRequestRef.current?.intent ?? "selection-to-video",
    );
  };
  const approveStoryboardShot = (index) => {
    const board = storyboardBoardRef.current;
    const shot = board?.shots?.[index];
    if (!shot) return;
    if (board.approvals?.[shot.id]) commitBoard({ type: "unapprove", shotId: shot.id });
    else commitBoard({ type: "approve", index });
  };
  const useSelectionKeyframe = (index) => {
    if (!node?.id) return;
    const exported = engine?.exportSelectionPng?.([node.id]);
    const thumbnail = typeof exported === "string" ? exported : exported?.dataUrl;
    if (!thumbnail) return;
    commitStoryboard((shots) =>
      (shots ?? []).map((shot, i) =>
        i === index ? { ...shot, keyframeId: node.id, thumbnail } : shot,
      ),
    );
  };
  const replaceSelectedShotKeyframe = () => {
    if (selectedShotIndex < 0 || !node?.id) return;
    useSelectionKeyframe(selectedShotIndex);
    setMoreOpen(false);
  };
  const approveStoryboard = () => {
    if (!storyboard?.length || !storyboardReady(storyboard)) return;
    const request = storyboardRequestRef.current;
    dispatch(
      compileStoryboardPrompt(storyboard),
      request?.context ?? extractNodeContext(node),
      request?.intent ?? "selection-to-video",
    );
    closeAiInput();
  };
  const attachStoryboardVideo = async (index, asset) => {    const target = storyboardRef.current?.[index];
    if (!target?.id) return;
    if (pendingShotRef.current?.shotId === target.id) cancelPendingShot();
    const { blob, ...metadata } = asset;
    const assetHash = blob ? await sha256Hex(blob) : metadata.assetHash ?? null;
    const assetId = blob
      ? await persistStoryboardVideo(storyboardProjectId, target.id, blob).catch(() => null)
      : metadata.assetId ?? null;
    commitStoryboard((shots) =>
      (shots ?? []).map((shot, i) => {
        if (i !== index) return shot;
        if (shot.videoAsset) {
          releaseShotAssetUrls([shot], releasedAssetUrlsRef.current);
        }
        return {
          ...shot,
          videoAsset: { ...metadata, assetId, assetHash },
          assetHash,
          generatedAt: Date.now(),
          model: metadata.model ?? "manual",
          duration: metadata.duration ?? shot.duration,
          width: metadata.width ?? null,
          height: metadata.height ?? null,
          state: "generated",
        };
      }),
    );
  };
  const changeOutputPreset = (next) => {
    setOutputPreset(next);
    dropMovie();
    void clearStoryboardMovie(storyboardProjectId);
  };
  const finishStoryboardMovie = async (result) => {
    const timestamp = new Date()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace("T", "-")
      .slice(0, 15);
    const filename = `storyboard-${String(storyboardProjectId).slice(0, 8)}-${timestamp}.mp4`;
    const srt = buildStoryboardSrt(storyboard, { fps: result.fps });
    const srtFilename = filename.replace(/\.mp4$/i, ".srt");
    const metadata = {
      filename,
      srtFilename,
      srt,
      duration: result.duration,
      width: result.width,
      height: result.height,
      fps: result.fps,
      aspect: outputPreset.aspect,
      quality: outputPreset.quality,
      createdAt: Date.now(),
      shotsSignature: storyboardSignature(storyboard, outputPreset),
      completed: result.completedShots.length,
      captions: storyboard.filter((shot) => shot.captionText?.trim()).length,
      audioShots: storyboard.filter((shot) => !shot.muted && (shot.volume ?? 1) > 0).length,
      mutedShots: storyboard.filter((shot) => shot.muted || (shot.volume ?? 1) <= 0).length,
    };
    dropMovie();
    const url = URL.createObjectURL(result.blob);
    const srtUrl = srt
      ? URL.createObjectURL(new Blob([srt], { type: "application/x-subrip" }))
      : null;
    setRenderedMovie({ ...metadata, url, srtUrl, blob: result.blob });
    await persistStoryboardMovie(storyboardProjectId, result.blob, metadata);
    if (result.failedShot) setStoryboardError(t("storyboard.error.render"));
    return { ...metadata, url, srtUrl, blob: result.blob };
  };
  const renderLlmAnimationMp4 = async () => {
    if (!storyboard.every((shot) => shot.thumbnail)) {
      setStoryboardError(t("storyboard.error.missingVideo"));
      return;
    }
    const controller = new AbortController();
    renderAbortRef.current = controller;
    setStoryboardBusy(true);
    setStoryboardError(null);
    setRenderProgress({ fraction: 0, shotIndex: 1, shotCount: storyboard.length, frame: 0, totalFrames: 0, etaMs: null });
    dropMovie();
    try {
      const doc = engine?.getDocument?.() ?? null;
      const result = await renderLlmAnimationMovie({
        board: {
          id: storyboardProjectId,
          mode: "llm_animation",
          output: outputPreset,
          shots: storyboard,
        },
        output: outputPreset,
        fps: 30,
        signal: controller.signal,
        resolveAnimation: (shot) =>
          shot.keyframeId && doc ? readAnimationFromTimeline(doc, shot.keyframeId) : null,
        onProgress: (fraction, detail) => {
          if (renderAbortRef.current !== controller) return;
          setRenderProgress(detail ?? { fraction });
        },
      });
      return await finishStoryboardMovie(result);
    } catch (error) {
      if (!controller.signal.aborted) setStoryboardError(t("storyboard.error.render"));
    } finally {
      if (renderAbortRef.current === controller) renderAbortRef.current = null;
      setRenderProgress(null);
      setStoryboardBusy(false);
    }
  };
  const renderStoryboardMp4 = async () => {
    if (renderAbortRef.current) return;
    if (!storyboard?.length) return;
    if (storyboardModeRef.current === "llm_animation") return renderLlmAnimationMp4();
    if (!storyboardReady(storyboard)) return;
    if (storyboard.some((shot) => !shot.videoAsset?.url)) {
      setStoryboardError(t("storyboard.error.missingVideo"));
      return;
    }
    const controller = new AbortController();
    renderAbortRef.current = controller;
    const output = videoOutputDimensions(outputPreset.aspect, outputPreset.quality);
    setStoryboardBusy(true);
    setStoryboardError(null);
    setRenderProgress({ fraction: 0, shotIndex: 1, shotCount: storyboard.length, frame: 0, totalFrames: 0, etaMs: null });
    dropMovie();
    const videos = new Map();
    try {
      for (const shot of storyboard) {
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.src = shot.videoAsset.url;
        await new Promise((resolve, reject) => {
          video.onloadeddata = () => {
            if (video.videoWidth > 0 && video.videoHeight > 0) resolve();
            else {
              reject(
                Object.assign(new Error("SHOT_VIDEO_UNSUPPORTED"), {
                  code: "SHOT_VIDEO_UNSUPPORTED",
                }),
              );
            }
          };
          video.onerror = () => reject(new Error("shot video failed"));
        });
        videos.set(shot.id, video);
      }
      const seekVideo = (video, seconds) =>
        new Promise((resolve) => {
          const target = Math.min(Math.max(0, video.duration - 0.001), Math.max(0, seconds));
          if (Math.abs(video.currentTime - target) < 0.001) return resolve();
          let settled = false;
          let timer = 0;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            video.removeEventListener("seeked", onSeeked);
            resolve();
          };
          // `seeked` fires when the decoder has the frame, not necessarily when
          // the compositor has presented it. Waiting one presented frame keeps
          // repeated exports bit-identical instead of occasionally drawing the
          // previous frame.
          const onSeeked = () => {
            if (typeof video.requestVideoFrameCallback === "function") {
              video.requestVideoFrameCallback(() => done());
              // `seeked` already means the frame at currentTime is decoded.
              // The presentation callback is a refinement, not a requirement:
              // a hidden/headless page may never present, so do not wait 500ms.
              setTimeout(done, SEEK_PRESENT_FALLBACK_MS);
            } else {
              requestAnimationFrame(() => done());
            }
          };
          video.addEventListener("seeked", onSeeked, { once: true });
          video.currentTime = target;
          timer = setTimeout(done, 1200);
        });
      const result = await assembleStoryboardMp4({
        shots: storyboard,
        width: output.width,
        height: output.height,
        fps: 30,
        encodedCache: (() => {
          if (encodedShotCacheRef.current?.projectId !== storyboardProjectId) {
            encodedShotCacheRef.current = {
              projectId: storyboardProjectId,
              cache: createIndexedDbEncodedCache(storyboardProjectId),
            };
          }
          return encodedShotCacheRef.current.cache;
        })(),
        signal: controller.signal,
        onProgress: (fraction, detail) => {
          if (renderAbortRef.current !== controller) return;
          setRenderProgress(detail ?? { fraction });
        },
        drawFrame: async (ctx, shot, localFrame, _globalFrame, info) => {
          const video = videos.get(shot.id);
          if (!video) throw new Error("shot video missing");
          await seekVideo(video, (shot.inPoint ?? 0) + localFrame / info.fps);
          const fit = fitVideoRect(
            video.videoWidth,
            video.videoHeight,
            info.width,
            info.height,
            shot.fit ?? "cover",
          );
          ctx.drawImage(video, fit.x, fit.y, fit.width, fit.height);
          drawCaption(ctx, shot, info.width, info.height);
        },
        renderAudio: async (timelineEntries) => {
          const key = audioMixKey(timelineEntries);
          const cached = audioCacheRef.current.get(key);
          if (cached) return cached;
          const { buffer } = await renderStoryboardAudio({
            entries: timelineEntries,
            decode: async (context, source) => {
              const bytes = await (await fetch(source)).arrayBuffer();
              return context.decodeAudioData(bytes);
            },
          });
          if (!buffer) return null;
          audioCacheRef.current.set(key, buffer);
          if (audioCacheRef.current.size > 4) {
            audioCacheRef.current.delete(audioCacheRef.current.keys().next().value);
          }
          return buffer;
        },
      });
      return await finishStoryboardMovie(result);
    } catch (error) {
      if (!controller.signal.aborted) {
        const key =
          error?.code === "STORYBOARD_NO_VISUAL"
            ? "storyboard.error.noVisual"
            : error?.code === "SHOT_VIDEO_UNSUPPORTED"
              ? "storyboard.error.unsupportedVideo"
              : "storyboard.error.render";
        setStoryboardError(t(key));
      }
    } finally {
      for (const video of videos.values()) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      if (renderAbortRef.current === controller) renderAbortRef.current = null;
      setRenderProgress(null);
      setStoryboardBusy(false);
    }
  };
  renderStoryboardRef.current = renderStoryboardMp4;

  const timelineAction = node?.id && type !== "multi" ? (
    action("frame-timeline", <Timer size={14} strokeWidth={1.5} />, () => {
      setMoreOpen(false);
      setAdjustOpen(false);
      setImageTo3dOpen(false);
      closeAiInput();
      setTimelineExpanded((open) => {
        if (open) setTimelinePlaying(false);
        return !open;
      });
    }, {
      label: t("editor.motion.timeline"),
      active: timelineExpanded,
    })
  ) : null;
  const baseIdentityLabel = transforming
    ? t("editor.taskbar.transform")
    : pen
      ? t("editor.taskbar.aiContext.path")
      : hasSelection
        ? t("editor.taskbar.aiContext.pixel")
        : count > 1
          ? t("editor.bottomBar.layerCount", { count })
          : node
            ? node.name || t(AI_CONTEXT_LABEL_KEYS[aiContext])
            : null;
  const identityLabel = selectedShot
    ? `${t("editor.taskbar.shotContext", {
        index: selectedShotIndex + 1,
        total: shotBoard?.shots?.length ?? 1,
      })}${baseIdentityLabel ? ` · ${baseIdentityLabel}` : ""}`
    : baseIdentityLabel;
  const identityIcon = transforming ? (
    <IconCrop size={12} strokeWidth={1.5} />
  ) : pen ? (
    <IconBend size={12} strokeWidth={1.5} />
  ) : hasSelection ? (
    <IconMask size={12} strokeWidth={1.5} />
  ) : count > 1 ? (
    <IconLayers size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.IMAGE ? (
    <IconImage size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.FRAME ? (
    <IconFrame size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.SECTION ? (
    <IconSection size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.TEXT ? (
    <PenLine size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.PATH ? (
    <IconBend size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.VIDEO ? (
    <Film size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.MODEL3D ? (
    <IconBox3 size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.INSTANCE ? (
    <IconDiamond size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.ADJUSTMENT ? (
    <IconAdjust size={12} strokeWidth={1.5} />
  ) : aiContext === AI_CONTEXT.MIXED ? (
    <IconLayers size={12} strokeWidth={1.5} />
  ) : (
    <IconSparkles size={12} strokeWidth={1.5} />
  );
  const identityChip = identityLabel ? (
    <div
      data-testid="editor-taskbar-identity"
      title={identityLabel}
      className="flex max-w-[120px] shrink-0 items-center gap-1 px-1 text-[10px] uppercase tracking-wide text-neutral-400"
    >
      <span aria-hidden="true" className="flex shrink-0 items-center">
        {identityIcon}
      </span>
      <span className="truncate">{identityLabel}</span>
      {node?.locked ? (
        <span role="img" aria-label={t("editor.lock")} title={t("editor.lock")}>
          <IconLock size={10} />
        </span>
      ) : null}
      {node?.visible === false ? (
        <span role="img" aria-label={t("editor.hide")} title={t("editor.hide")}>
          <IconEyeOff size={10} />
        </span>
      ) : null}
    </div>
  ) : null;
  const segment = (key, content, groupLabel = null) =>
    content ? (
      <div
        role={groupLabel ? "group" : undefined}
        aria-label={groupLabel || undefined}
        data-testid={`editor-taskbar-${key}-segment`}
        className="flex shrink-0 items-center gap-0.5"
      >
        {content}
      </div>
    ) : null;
  const aiSegmentContent =
    transforming || pen ? null : (
      <>
        {ai}
        {primaryImageActions}
      </>
    );
  const editSegmentContent = transforming ? (
    <>
      {action("applyTransform", <IconCheck size={14} strokeWidth={1.5} />, () => engine?.applySelectionTransform?.())}
      {action("cancelTransform", <IconClose size={14} strokeWidth={1.5} />, () => engine?.cancelSelectionTransform?.())}
    </>
  ) : pen ? (
    action("finishPath", <IconCheck size={14} strokeWidth={1.5} />, () => finishPenPathEditing(engine), { label: t("editor.pen.closeEdit") })
  ) : hasSelection ? (
    <>
      {action("transform", <IconCrop size={14} strokeWidth={1.5} />, () => engine?.beginSelectionTransform?.())}
      {action("invert", <IconSwap size={14} strokeWidth={1.5} />, () => engine?.invertPixelSelection?.())}
      {action("deselect", <IconClose size={14} strokeWidth={1.5} />, () => clearActivePixelSelection(engine))}
    </>
  ) : (
    <>
      {!node && !count && selectionTool ? (
        <>
          {action("marquee", <IconCrop size={14} strokeWidth={1.5} />, () => engine?.setTool?.(TOOL.MARQUEE))}
          {action("lasso", <IconUnlink size={14} strokeWidth={1.5} />, () => engine?.setTool?.(TOOL.LASSO))}
        </>
      ) : null}
      {timelineAction}
      {type === "frame" ? action("frame-preview", <IconPlay size={14} strokeWidth={1.5} />, () => {
        window.dispatchEvent(new CustomEvent("voo:open-frame-preview", {
          detail: { nodeId: node?.id },
        }));
      }, { label: t("toolbar.preview") }) : null}
      {type === "video" ? action("mute-video", node?.media?.muted ? <VolumeX size={14} strokeWidth={1.5} /> : <Volume2 size={14} strokeWidth={1.5} />, () => {
        edit({
          media: {
            ...(node?.media ?? {}),
            muted: !node?.media?.muted,
          },
        });
      }, { label: t("editor.taskbar.muteVideo"), active: Boolean(node?.media?.muted) }) : null}
      {type === "model3d" ? (
        <>
          {action("rotate-3d", <Rotate3d size={14} strokeWidth={1.5} />, () => {
            window.dispatchEvent(new CustomEvent("voo:toggle-model3d-orbit", {
              detail: { nodeId: node?.id }
            }));
          }, { label: t("hy3d.orbitOnCanvas"), active: model3dOrbitActive })}
          {action("snapshot-3d", <Camera size={14} strokeWidth={1.5} />, () => {
            void snapshotModel3dNodeToImage(engine, node);
          }, { label: t("hy3d.snapshotToImage") })}
          {action("export-glb", <Download size={14} strokeWidth={1.5} />, () => {
            void exportModel3dNodeGlb(node);
          }, { label: t("hy3d.exportGlb") })}
        </>
      ) : null}
    </>
  );
  const moreSegmentContent = moreButton;
  const imageFileInput = type === "image" ? (
    <input ref={fileRef} hidden type="file" accept="image/*" aria-label={label("replace")} onChange={event => {
      const file = event.target.files?.[0];
      const id = node?.id;
      if (file && id && engine?.replaceNodeBitmap) {
        const reader = new FileReader();
        reader.onload = () => {
          void engine.replaceNodeBitmap(id, reader.result, {
            resetCrop: true
          });
        };
        reader.readAsDataURL(file);
      }
      event.target.value = "";
    }} />
  ) : null;
  const rowSegments = [
    identityChip ? { key: "identity", content: identityChip } : null,
    aiSegmentContent ? { key: "ai", content: segment("ai", aiSegmentContent, t("editor.bottomBar.aiGroup")) } : null,
    editSegmentContent ? { key: "edit", content: segment("edit", editSegmentContent, t("editor.bottomBar.editGroup")) } : null,
    moreSegmentContent ? { key: "more", content: segment("more", moreSegmentContent) } : null,
  ].filter(Boolean);
  const handleIslandMouseEnter = () => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };
  const handleIslandMouseLeave = () => {
    // Only a hover-opened popover closes on mouse leave. A click-opened one
    // (including one opened from a menu above the bar) waits for an explicit
    // close, otherwise the pointer leaving the bar dismisses it immediately.
    if (!aiInputOpen || !hoverOpened) return;
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = setTimeout(() => {
      hoverCloseTimerRef.current = null;
      if (webGenBusyRef.current || repaintBusy) return;
      const fields = barRef.current?.querySelectorAll?.("input[type='text'], textarea");
      if (fields) {
        for (const field of fields) {
          if (field.value && field.value.trim().length > 0) return;
        }
      }
      setAiInputOpen(false);
      setAiInputMode(defaultAiInputMode());
    }, 220);
  };
  const toolbar = <nav ref={barRef} data-testid="editor-contextual-taskbar" role="toolbar" aria-orientation="horizontal" aria-label={t("editor.bottomBar.actions")} onMouseEnter={handleIslandMouseEnter} onMouseLeave={handleIslandMouseLeave} style={docked ? {
    left: "50%",
    bottom: "3.25rem",
    maxWidth: "calc(100vw - 16px)"
  } : docRect ? {
    left: position?.left ?? docRect.x + docRect.width / 2,
    top: position?.top ?? docRect.y + docRect.height + EDITOR_PAGE_TOOLBAR_GAP,
    maxWidth: "calc(100vw - 16px)"
  } : {
    maxWidth: "calc(100vw - 16px)"
  }} className={`pointer-events-auto z-40 flex flex-col items-center rounded-xl bg-neutral-900/95 shadow-pop backdrop-blur-xl text-[11px] text-neutral-200 select-none transition-shadow duration-200 ease-out px-1.5 py-1 ${docked ? "absolute bottom-[3.25rem] left-1/2 -translate-x-1/2" : docRect ? "absolute -translate-x-1/2" : "relative"}`}>
    <div
      className={`grid w-full transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
        isIslandExpanded ? "mb-1 grid-rows-[1fr] opacity-100" : "mb-0 grid-rows-[0fr] opacity-0 pointer-events-none"
      }`}
    >
      <div className="overflow-hidden">
    {aiInputOpen ? (
      <div
        ref={aiPopoverRef}
        data-testid="editor-taskbar-ai-popover"
        className="flex w-full flex-col items-center gap-1"
      >
        {reviewRequest ? (
          <div
            data-testid="storyboard-review-request"
            className="flex w-[min(520px,calc(100vw-32px))] flex-col gap-1 rounded-xl border border-[#a7ffd4]/30 bg-neutral-900/95 p-2 text-[11px] text-neutral-200"
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="font-medium text-neutral-100">{t("storyboard.review")}</span>
              <span className="font-mono text-[10px] text-neutral-400">{reviewRequest.modelId}</span>
            </div>
            <div className="flex items-center justify-between gap-2 px-1 text-[10px] text-neutral-400">
              <span>{t("storyboard.reviewShot", { number: reviewRequest.index + 1 })}</span>
              <span className="font-mono">
                {reviewRequest.quote?.available
                  ? `${reviewRequest.quote.amount} ${reviewRequest.quote.currency}`
                  : t("storyboard.reviewPriceUnavailable")}
              </span>
            </div>
            <div className="flex items-center justify-end gap-1 px-1">
              <button
                type="button"
                onClick={() => setReviewRequest(null)}
                className="rounded-md px-1.5 py-0.5 text-neutral-400 hover:bg-white/10 hover:text-white"
              >
                {t("browser.cancel")}
              </button>
              <button
                type="button"
                data-testid="storyboard-review-confirm"
                disabled={reviewBusy}
                onClick={(event) => {
                  // Only a real human click may create spending authority:
                  // a synthetic click from a script is not user activation.
                  if (!event.isTrusted || navigator.userActivation?.isActive === false) return;
                  confirmReview();
                }}
                className="rounded-md bg-[#a7ffd4] px-2.5 py-0.5 font-medium text-black hover:opacity-90 disabled:opacity-40"
              >
                {reviewBusy ? t("storyboard.working") : t("storyboard.reviewConfirm")}
              </button>
            </div>
          </div>
        ) : null}
        {storyboard ? (
          <StoryboardReview
            shots={storyboard}
            onChange={updateStoryboardShot}
            onRemove={removeStoryboardShot}
            onAdd={addStoryboardShot}
            onApprove={approveStoryboard}
            onCancel={() => {
              const shots = storyboardRef.current;
              releaseStoryboardAssets(shots);
              void clearStoryboardProject(storyboardProjectId, shots);
              void clearStoryboardMovie(storyboardProjectId);
              dropMovie();
              void encodedShotCacheRef.current?.cache?.clear?.();
              encodedShotCacheRef.current = null;
              setStoryboard(null);
              setStoryboardError(null);
            }}
            onSplit={() =>
              runStoryboardSplit(
                storyboardRequestRef.current?.story ??
                  (storyboard ?? []).map((shot) => shot.action).join("\n"),
              )
            }
            onRegenerate={regenerateShot}
            onGenerate={generateStoryboardShot}
            onApproveShot={approveStoryboardShot}
            mode={storyboardMode}
            onModeChange={changeStoryboardMode}
            onUseSelection={useSelectionKeyframe}
            onRenderMp4={renderStoryboardMp4}
            onAttachVideo={attachStoryboardVideo}
            onMove={moveStoryboardShot}
            onSplitShot={splitStoryboardShotAt}
            movie={renderedMovie}
            renderProgress={renderProgress}
            onCancelRender={() => renderAbortRef.current?.abort()}
            output={outputPreset}
            onOutputChange={changeOutputPreset}
            onUndo={undoStoryboard}
            onRedo={redoStoryboard}
            canUndo={storyboardPastRef.current.length > 0}
            canRedo={storyboardFutureRef.current.length > 0}
            busy={storyboardBusy}
            error={storyboardError}
          />
        ) : (
        <EditorContextualAiInput
          embedded
          selectedNode={node}
          selectedCount={count}
          caretLeft={aiCaretLeft}
          autoFocus={!hoverOpened}
          busy={(isRepaintInput && repaintBusy) || (isWebAiInput && webGenBusy)}
          keepOpenOnSubmit={isWebAiInput || isStoryboardMode}
          allowEmptySubmit={Boolean(AI_PROMPT_MODES[effectiveAiMode]?.allowEmpty)}
          expandable={isWebAiInput}
          status={isWebAiInput ? webGenStatus : null}
          placeholder={
            isRepaintInput
              ? label("repaintPromptPlaceholder")
              : AI_PROMPT_MODES[effectiveAiMode]
                ? t(AI_PROMPT_MODES[effectiveAiMode].placeholderKey)
                : label("askPlaceholder")
          }
          inputTestId="editor-taskbar-ai-input"
          submitTestId="editor-taskbar-ai-submit"
          bot={activeBot}
          bots={designBots}
          onSelectBot={selectBot}
          suggestions={aiTools}
          onClose={() => {
            webGenRequest.current?.abort();
            closeAiInput();
          }}
          onDispatch={(prompt, context) => {
            if (isStoryboardMode && !storyboard) {
              const basePrompt =
                prompt.trim() ||
                t(AI_PROMPT_MODES[effectiveAiMode]?.defaultPromptKey ?? "editor.taskbar.aiGenVideoDefaultPrompt");
              storyboardRequestRef.current = {
                context,
                intent: AI_PROMPT_MODES[effectiveAiMode]?.intent ?? "selection-to-video",
                story: basePrompt,
              };
              setStoryboard([
                createShot({
                  action: basePrompt,
                  imagePrompt: basePrompt,
                  motionPrompt: basePrompt,
                  duration: 5,
                }),
              ]);
              const totalSeconds = Math.max(
                5,
                Math.round(engine?.getDocument?.()?.timeline?.duration ?? 20),
              );
              void runStoryboardSplit(basePrompt, {
                shotCount: Math.max(2, Math.min(6, Math.round(totalSeconds / 4) || 4)),
                totalSeconds,
              });
              return;
            }
            if (isStoryboardMode) return;
            if (isRepaintInput) {
              if (repaintBusy) return;
              void onRepaint(prompt);
              closeAiInput();
              return;
            }
            if (isWebAiInput) {
              if (webGenBusy) return;
              return runWebAiPrompt(prompt);
            }
            if (effectiveAiMode === "qwen-svg") {
              const artWidth = Math.max(64, Math.min(1024, node?.width || 512));
              const artHeight = Math.max(64, Math.min(1024, node?.height || 512));
              const point = node
                ? { x: node.x + (node.width || 0) + 40 + artWidth / 2, y: node.y + artHeight / 2 }
                : {};
              closeAiInput();
              void runQwenSvgPrompt({
                engine,
                prompt,
                x: point.x,
                y: point.y,
                width: artWidth,
                height: artHeight,
              });
              return;
            }
            if (effectiveAiMode === "image-redesign") {
              const { context: referenceContext } = readSelectionReferenceContext("raster", 6);
              const attachments = referenceAttachments(referenceContext.images);
              const basePrompt = t("editor.taskbar.imageRedesignPrompt");
              const finalPrompt = [
                prompt ? `${basePrompt}\n${prompt}` : basePrompt,
                selectionContextPrompt(referenceContext),
              ]
                .filter(Boolean)
                .join("\n");
              dispatch(finalPrompt, context, "image-redesign", attachments);
              return;
            }
            if (
              effectiveAiMode === "selection-to-image" ||
              effectiveAiMode === "selection-to-video" ||
              effectiveAiMode === "selection-to-html" ||
              effectiveAiMode === "selection-to-3d"
            ) {
              const modeCfg = AI_PROMPT_MODES[effectiveAiMode];
              const target = selectionTargetForMode(effectiveAiMode);
              const { context: referenceContext } = readSelectionReferenceContext(target, 6);
              const attachments =
                target === "raster" ? referenceAttachments(referenceContext.images) : null;
              const basePrompt = t(modeCfg.defaultPromptKey);
              const finalPrompt = [
                prompt ? `${basePrompt}\n${prompt}` : basePrompt,
                selectionContextPrompt(referenceContext),
              ]
                .filter(Boolean)
                .join("\n");
              dispatch(finalPrompt, extractSelectionBundleContext(context), modeCfg.intent, attachments);
              return;
            }
            dispatch(prompt, context, AI_PROMPT_MODES[effectiveAiMode]?.intent || null);
          }}
        />
        )}
      </div>
    ) : showEmbeddedTimeline ? (
      <div
        data-testid="editor-taskbar-timeline-panel"
        className="w-full"
      >
        <EditorMotionTimeline
          embedded
          engine={engine}
          doc={islandDoc}
          selectedNode={node}
          playing={timelinePlaying}
          onPlayingChange={setTimelinePlaying}
          onClose={() => {
            setTimelinePlaying(false);
            setTimelineExpanded(false);
          }}
        />
      </div>
    ) : null}
      </div>
    </div>
    <div className="flex w-full min-w-0 items-center justify-center gap-0.5 whitespace-nowrap">
    <div ref={actionsRef} onFocusCapture={handleActionRowFocus} onBlurCapture={handleActionRowBlur} onKeyDown={handleActionRowKeyDown} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden" data-testid={`editor-taskbar-${type}-actions`}>
      {imageFileInput}
      {rowSegments.map((item, index) => (
        <Fragment key={item.key}>
          {index > 0 ? <Divider /> : null}
          {item.content}
        </Fragment>
      ))}
    </div>
    </div>
    {adjustOpen && <div className="absolute bottom-full right-0 z-50 mb-2"><AddKindPicker isImage bitmap={getBitmap?.(node) ?? null} imageKey={node?.imageId ?? node?.src ?? null} adjustments={node?.adjustments ?? null} showEffects onPick={(kind, effect) => {
        onAddAdjustmentLayer?.(kind, effect);
        setAdjustOpen(false);
      }} onApplyPreset={preset => {
        onApplyPreset?.(preset);
        setAdjustOpen(false);
      }} onClose={() => setAdjustOpen(false)} side="top" /></div>}
    {imageTo3dOpen && onImageTo3d ? (
      <ImageTo3dQuickPopover
        node={node}
        engine={engine}
        getBitmap={getBitmap}
        busy={imageTo3dBusy}
        onGenerate={onImageTo3d}
        onOpenSettings={onImageTo3dSettings}
        onClose={() => setImageTo3dOpen(false)}
      />
    ) : null}
    <div ref={moreMenuRef} role="menu" data-testid="editor-taskbar-more-menu" hidden={!moreOpen} onKeyDown={handleMoreMenuKeyDown} style={moreMenuLayout ? { maxHeight: moreMenuLayout.maxHeight } : undefined} className={`absolute ${moreMenuPlacement ? "top-full mt-2" : "bottom-full mb-2"} right-0 z-50 max-h-[70vh] w-60 overflow-y-auto rounded-xl bg-neutral-900 p-2 shadow-pop`}>
      <div className="flex flex-col gap-0.5">
        {selectedShot ? <>
          <div data-testid="editor-taskbar-more-shot-group">
            <div className="px-2.5 pb-0.5 pt-1 text-[9px] uppercase tracking-wide text-neutral-500">
              {t("editor.taskbar.shotGroup")}
            </div>
            <MoreMenuItem
              id="shot-edit"
              label={t("editor.taskbar.shotEdit")}
              icon={<AiActionIcon id="storyboard" />}
              onClick={openShotEditor}
            />
            <MoreMenuItem
              id="shot-preview"
              label={t("editor.taskbar.shotPreview")}
              icon={<IconPlay size={14} strokeWidth={1.5} />}
              onClick={previewSelectedShot}
            />
            <MoreMenuItem
              id="shot-keyframe"
              label={t("editor.taskbar.shotKeyframe")}
              hint={!node?.id ? t("editor.taskbar.shotKeyframeUnavailable") : null}
              disabled={!node?.id}
              icon={<IconImage size={14} strokeWidth={1.5} />}
              onClick={replaceSelectedShotKeyframe}
            />
          </div>
          <div className="my-1 h-px bg-white/10" />
        </> : null}
        {aiTools.length ? <div data-testid="editor-taskbar-ai-tools-menu" role="group" aria-label={t("editor.bottomBar.aiMenu")}>
          <div className="px-2.5 pb-1 pt-1" data-testid="editor-taskbar-more-ai-header">
            <p className="text-[11px] font-medium text-neutral-100">{t("editor.taskbar.aiTools")}</p>
            <p className="mt-0.5 text-[10px] leading-snug text-neutral-500" data-testid="editor-taskbar-more-ai-context">{aiContextLabel}</p>
          </div>
          {aiActionGroupsByPurpose(aiTools.filter((item) => !(item.id === "ai-vectorize" && batchVectorizeItem)).map((item) => item.id)).map((group) => (
            <Fragment key={group.purpose}>
              <div role="presentation" data-testid={`editor-taskbar-more-ai-group-${group.purpose}`} className="px-2.5 pb-0.5 pt-1 text-[9px] uppercase tracking-wide text-neutral-500">
                {t(AI_PURPOSE_LABEL_KEYS[group.purpose])}
              </div>
              {group.actionIds.map((id) => {
                const item = aiTools.find((candidate) => candidate.id === id);
                if (!item) return null;
                return item.id === "ai-vectorize" ? (
                  <VectorizeMenuItemRow
                    key={id}
                    item={item}
                    onSelect={() => {
                      item.onClick();
                    }}
                    mode={vectorizeMode}
                    onModeChange={setVectorizeMode}
                    threshold={vectorizeThreshold}
                    detail={vectorizeDetail}
                    onThresholdChange={setVectorizeThreshold}
                    onDetailChange={setVectorizeDetail}
                    hint={vectorizeHint}
                    disabled={vectorizeBusy || type !== "image"}
                  />
                ) : (
                  <MoreMenuItem key={id} {...item} tabIndex={-1} />
                );
              })}
            </Fragment>
          ))}
          <div className="my-1 h-px bg-white/10" />
        </div> : null}
        {webAiMenuItems.length ? <>
          <div className="px-2.5 pb-0.5 pt-1 text-[9px] uppercase tracking-wide text-neutral-500">
            {t("editor.taskbar.webAiGroup")}
          </div>
          {webAiMenuItems.map((item) => (
            <MoreMenuItem key={item.id} {...item} tabIndex={-1} />
          ))}
          <div className="my-1 h-px bg-white/10" />
        </> : null}
        {vectorizeBusy && onVectorize && type !== "image" ? <>
          <MoreMenuItem
            id="vectorize-cancel"
            label={t("editor.vectorize.cancel")}
            hint={vectorizeProgress ? `${t("editor.vectorize.progress")} ${vectorizeProgress.index + 1}/${vectorizeProgress.total}` : null}
            icon={<IconBend size={14} strokeWidth={1.5} />}
            onClick={() => {
              void onVectorize(vectorizeMode, { threshold: vectorizeThreshold, detail: vectorizeDetail });
              setMoreOpen(false);
            }}
          />
          <div className="my-1 h-px bg-white/10" />
        </> : null}
        {batchVectorizeItem && !vectorizeBusy ? <>
          <VectorizeMenuItemRow
            item={batchVectorizeItem}
            onSelect={() => {
              batchVectorizeItem.onClick();
              setMoreOpen(false);
            }}
            mode={vectorizeMode}
            onModeChange={setVectorizeMode}
            threshold={vectorizeThreshold}
            detail={vectorizeDetail}
            onThresholdChange={setVectorizeThreshold}
            onDetailChange={setVectorizeDetail}
            hint={vectorizeHint}
            disabled={false}
          />
          <div className="my-1 h-px bg-white/10" />
        </> : null}
        {type === "image" ? <>
          <MoreMenuItem id="crop" label={label("crop")} icon={<IconCrop size={14} strokeWidth={1.5} />} onClick={() => { engine?.setTool?.(TOOL.CROP); setMoreOpen(false); }} />
          <MoreMenuItem id="replace" label={label("replace")} icon={<IconSwap size={14} strokeWidth={1.5} />} onClick={() => { fileRef.current?.click(); setMoreOpen(false); }} />
          <MoreMenuItem id="adjust" label={label("adjust")} icon={<IconAdjust size={14} strokeWidth={1.5} />} onClick={() => { setAdjustOpen(true); setMoreOpen(false); }} />
        </> : null}
        {type === "frame" ? (
          <MoreMenuItem id="autoLayout" label={label("autoLayout")} icon={<IconLayers size={14} strokeWidth={1.5} />} onClick={() => {
            edit({
              autoLayout: node?.autoLayout ? null : {
                direction: "vertical",
                gap: 8,
                padding: 0,
                alignItems: "start",
                justifyContent: "start",
                widthMode: "fixed",
                heightMode: "hug"
              }
            });
            setMoreOpen(false);
          }} />
        ) : null}
        {type === "shape" ? <>
          <MoreMenuItem id="flipH" label={label("flipH")} icon={<IconFlipH size={14} strokeWidth={1.5} />} onClick={() => { engine?.flipHorizontal?.(); setMoreOpen(false); }} />
          <MoreMenuItem id="flipV" label={label("flipV")} icon={<IconFlipV size={14} strokeWidth={1.5} />} onClick={() => { engine?.flipVertical?.(); setMoreOpen(false); }} />
        </> : null}
        {type === "group" ? (
          <MoreMenuItem id="ungroup" label={label("ungroup")} icon={<IconUnlink size={14} strokeWidth={1.5} />} onClick={() => { engine?.ungroupSelection?.(); setMoreOpen(false); }} />
        ) : null}
        {type === "multi" ? (
          <MoreMenuItem id="group" label={label("group")} icon={<IconFolder size={14} strokeWidth={1.5} />} onClick={() => { engine?.groupSelection?.(); setMoreOpen(false); }} />
        ) : null}
        {(type === "shape" || type === "multi") && engine?.canCombineSelection?.() ? BOOLEAN_OPERATIONS.map((op) => (
          <MoreMenuItem key={op} id={`boolean-${op}`} label={t(`editor.props.combine.${op}`)} icon={<OperationIcon operation={op} />} onClick={() => { engine?.combineSelected?.(op); setMoreOpen(false); }} />
        )) : null}
        <MoreMenuItem id="bringForward" label={label("bringForward")} icon={<IconChevronUp size={14} strokeWidth={1.5} />} onClick={() => { reorderSelection(engine, ids, 1); setMoreOpen(false); }} />
        <MoreMenuItem id="sendBackward" label={label("sendBackward")} icon={<IconChevronDown size={14} strokeWidth={1.5} />} onClick={() => { reorderSelection(engine, ids, -1); setMoreOpen(false); }} />
        <MoreMenuItem id="duplicate" label={label("duplicate")} shortcut={typeof navigator !== "undefined" && /Mac/.test(navigator.platform) ? "⌘D" : "Ctrl+D"} icon={<IconCopy size={14} strokeWidth={1.5} />} onClick={() => { engine?.duplicateSelected?.(); setMoreOpen(false); }} />
        <MoreMenuItem id={node?.locked ? "unlock" : "lock"} label={label(node?.locked ? "unlock" : "lock")} icon={node?.locked ? <IconUnlock size={14} strokeWidth={1.5} /> : <IconLock size={14} strokeWidth={1.5} />} onClick={() => { if (engine?.toggleLockNodes) engine.toggleLockNodes(ids); else ids.forEach(id => engine?.toggleLockNode?.(id)); setMoreOpen(false); }} />
        <MoreMenuItem id={node?.visible === false ? "show" : "hide"} label={label(node?.visible === false ? "show" : "hide")} icon={node?.visible === false ? <IconEyeOff size={14} strokeWidth={1.5} /> : <IconEye size={14} strokeWidth={1.5} />} onClick={() => { editAll({ visible: node?.visible === false }); setMoreOpen(false); }} />
        <MoreMenuItem id="delete" label={label("delete")} shortcut="⌫" icon={<IconTrash size={14} strokeWidth={1.5} />} onClick={() => { engine?.deleteSelected?.(); setMoreOpen(false); }} />
        {node?.kind === "canvasInstance" && onDetachInstance ? <MoreMenuItem id="detach-instance" label={t("editor.component.detach")} icon={<IconUnlink size={14} strokeWidth={1.5} />} onClick={() => { onDetachInstance(node.id); setMoreOpen(false); }} /> : onCreateComponent ? <MoreMenuItem id="create-component" label={t("editor.component.create")} icon={<IconDiamond size={14} strokeWidth={1.5} />} onClick={() => { onCreateComponent(); setMoreOpen(false); }} /> : null}
      </div>
    </div>
  </nav>;
  const guideModal = (
    <ChromeExtensionGuideModal
      open={extensionGuide.open}
      platform={extensionGuide.platform}
      onClose={() => setExtensionGuide((prev) => ({ ...prev, open: false }))}
      onRecheck={async () => {
        const bridge = await resolveWebImageBridge();
        if (!bridge) return false;
        setWebGenStatus(null);
        setExtensionGuide((prev) => ({ ...prev, open: false }));
        setAiInputMode(extensionGuide.platform === "gemini" ? "gemini-web" : "chatgpt-web");
        setAiInputOpen(true);
        return true;
      }}
    />
  );
  return (
    <>
      {mobilePortal ? createPortal(toolbar, mobilePortal) : toolbar}
      {guideModal}
    </>
  );
}
export default memo(EditorContextualTaskBar);
