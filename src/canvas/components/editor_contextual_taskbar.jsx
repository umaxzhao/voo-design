import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Code2, Download, Film, Languages, LayoutTemplate, Palette, PenLine, Rotate3d, Sparkles, Timer, Volume2, VolumeX } from "lucide-react";
import { IconBend, IconBox3, IconCheck, IconClose, IconCopy, IconExpand, IconFlipH, IconFlipV, IconFolder, IconImage, IconImageUpscale, IconLayers, IconLock, IconMask, IconMore, IconAdjust, IconPaint, IconSparkles, IconSwap, IconTrash, IconUnlock, IconUnlink, IconWand, IconDiamond, IconEye, IconEyeOff, IconChevronUp, IconChevronDown, IconCrop, IconChevronLeft, IconChevronRight } from "../icons.jsx";
import { isSectionNode } from "../editor/frame-selection-unit.js";
import { exportModel3dNodeGlb, snapshotModel3dNodeToImage } from "../editor/model3d_export.js";
import { OperationIcon } from "./editor_properties/combine_section.jsx";
import { BOOLEAN_OPERATIONS } from "../editor/scene_model.js";
import AddKindPicker from "./editor_properties/add_kind_picker.jsx";
import EditorTooltip from "./editor_tooltip.jsx";
import { clearActivePixelSelection, finishPenPathEditing } from "./editor_taskbar_actions.js";
import EditorContextualAiInput, { extractNodeContext, dispatchToAgent } from "./editor_contextual_ai_input.jsx";
import EditorMotionTimeline from "./editor_motion_timeline.jsx";
import { useI18n } from "../use_i18n.js";
import { TOOL } from "../editor/editor_constants.js";
import { EDITOR_PAGE_TOOLBAR_GAP } from "./editor_panel_layout.js";
import { useMobileQuickbarPortal } from "./editor_hooks/use_mobile_quickbar_portal.js";
import { useUnlimitedSvgCommand } from "./editor_hooks/use_unlimited_svg_command.js";
import { assetUrl } from "../asset_url.js";
import ChromeExtensionGuideModal from "./chrome_extension_guide_modal.jsx";
import ImageTo3dQuickPopover from "./image_to_3d_quick_popover.jsx";
import { bitmapToPngDataUrl } from "./hy3d_preferences.js";
import { generateImageWeb, isEditableWebDesignPrompt, resolveWebImageBridge } from "../agent/web_image_gen.js";
import { insertWebImageBatch } from "../agent/web_image_batch.js";
import { getSetting } from "../../shared/settings.js";
import { useDesignStore } from "../../store/design_store.js";
import { LIGHTWEIGHT_WEB_PLATFORM_KEY, ONBOARDING_MODE_KEY } from "./onboarding/onboarding_state.js";
export { extractNodeContext, dispatchToAgent };
const BUTTON_BASE = "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4] disabled:opacity-40";
const BUTTON = `${BUTTON_BASE} text-neutral-300 hover:bg-white/10 hover:text-white`;
const AI_BUTTON = `${BUTTON_BASE} text-accent-purple hover:bg-white/10 hover:text-white`;
const ACTIVE_BUTTON = `${BUTTON_BASE} bg-white/15 text-white hover:bg-white/20`;

const AI_PROMPT_MODES = Object.freeze({
  "chatgpt-web": { triggerTestId: "editor-taskbar-chatgpt-web", placeholderKey: "editor.taskbar.chatgptWebPlaceholder" },
  "gemini-web": { triggerTestId: "editor-taskbar-gemini-web", placeholderKey: "editor.taskbar.geminiWebPlaceholder" },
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
});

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
  disabled = false,
  onClick,
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-testid={`editor-taskbar-${id}`}
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-neutral-400">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {shortcut ? (
        <span className="shrink-0 font-mono text-[10px] text-neutral-400">
          {shortcut}
        </span>
      ) : null}
    </button>
  );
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
  const [aiInputMode, setAiInputMode] = useState("agent");
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [model3dOrbitActive, setModel3dOrbitActive] = useState(false);
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [hoverOpened, setHoverOpened] = useState(false);
  const hoverCloseTimerRef = useRef(null);
  const timelinePlayingRef = useRef(false);
  timelinePlayingRef.current = timelinePlaying;
  const [position, setPosition] = useState(null);
  const [vectorizeOpen, setVectorizeOpen] = useState(false);
  const [imageTo3dOpen, setImageTo3dOpen] = useState(false);
  const [extensionGuide, setExtensionGuide] = useState({ open: false, platform: "chatgpt" });
  const [webGenBusy, setWebGenBusy] = useState(false);
  const [webGenStatus, setWebGenStatus] = useState(null);
  const [aiCaretLeft, setAiCaretLeft] = useState(null);
  const webGenRequest = useRef(null);
  const webGenBusyRef = useRef(false);
  webGenBusyRef.current = webGenBusy;
  useEffect(() => () => webGenRequest.current?.abort(), [engine]);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const barRef = useRef(null);
  const actionsRef = useRef(null);
  const aiPopoverRef = useRef(null);
  const fileRef = useRef(null);
  const node = selected ?? engine?.getSelected?.();
  const pickIds = list => (Array.isArray(list) && list.length ? list : null);
  const engineIds = pickIds(selectedIds) ?? pickIds(engine?.getSelectedIds?.()) ?? pickIds(engine?.getSelectedNodes?.()?.map(n => n?.id).filter(Boolean));
  const ids = engineIds?.length ? engineIds : node ? [node.id] : [];
  const count = Math.max(ids.length, node ? 1 : 0);
  const selectionKey = ids.join(",");
  useEffect(() => {
    setAiInputOpen(false);
    setAiInputMode("agent");
    setAdjustOpen(false);
    setMoreOpen(false);
    setVectorizeOpen(false);
    setImageTo3dOpen(false);
    setTimelineExpanded(false);
    setTimelinePlaying(false);
  }, [selectionKey, hasSelection]);
  const transforming = Boolean(engine?.getSelectionTransform?.());
  const pen = [TOOL.PEN, TOOL.CURVATURE_PEN, TOOL.FREE_PEN].includes(tool) || Boolean(engine?.penEdit);
  const selectionTool = tool === TOOL.MARQUEE || tool === TOOL.LASSO;
  const active = Boolean(node || count || hasSelection || transforming || pen || selectionTool);
  const mobilePortal = useMobileQuickbarPortal(barRef, active, docked);
  const type = count > 1 ? "multi" : isSectionNode(node) ? "section" : node?.isFrame || ["frame", "artboard"].includes(node?.kind) || node?.type === "imageEditor" ? "frame" : node?.kind === "group" ? "group" : node?.kind === "image" ? "image" : node?.kind === "video" ? "video" : node?.kind === "model3d" ? "model3d" : node?.kind === "text" ? "text" : "shape";
  const { run: runUnlimitedSvg, running: unlimitedSvgBusy } = useUnlimitedSvgCommand(
    engine,
    type === "image" ? node?.id : null,
  );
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
      if (event.type === "pointerdown" && (barRef.current?.contains(event.target) || event.target.closest?.("[data-editor-adjustment-picker]"))) return;
      setAdjustOpen(false);
      setMoreOpen(false);
      setVectorizeOpen(false);
      setImageTo3dOpen(false);
      setTimelineExpanded(false);
      setTimelinePlaying(false);
      if (event.type === "keydown") webGenRequest.current?.abort();
      if (event.type === "keydown" || !webGenBusyRef.current) {
        setAiInputOpen(false);
        setAiInputMode("agent");
      }
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, []);

  const updateScrollState = () => {
    const el = actionsRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScroll > 2 && el.scrollLeft < maxScroll - 2);
  };

  useLayoutEffect(() => {
    updateScrollState();
  });

  const scrollByAmount = (delta) => {
    const el = actionsRef.current;
    if (el) {
      el.scrollLeft += delta;
      updateScrollState();
    }
  };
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
  const effectiveAiMode = hasSelection && typeof onRepaint === "function" ? "repaint" : aiInputMode;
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
    setAiInputMode("agent");
  };
  const isRepaintInput = effectiveAiMode === "repaint" && typeof onRepaint === "function";
  const webPlatforms = getSetting(LIGHTWEIGHT_WEB_PLATFORM_KEY);
  const isWebRedesign = effectiveAiMode === "image-redesign" && getSetting(ONBOARDING_MODE_KEY) === "lightweight" &&
    (webPlatforms === "gemini" || (Array.isArray(webPlatforms) && webPlatforms.includes("gemini")));
  const isWebAiInput = effectiveAiMode === "chatgpt-web" || effectiveAiMode === "gemini-web" || isWebRedesign;
  const closeAiInput = () => {
    setAiInputOpen(false);
    setAiInputMode("agent");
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
    setAdjustOpen(false);
    setVectorizeOpen(false);
    setImageTo3dOpen(false);
    setTimelineExpanded(false);
    setTimelinePlaying(false);
    setWebGenStatus(null);
    setHoverOpened(false);
    setAiInputMode(mode);
    setAiInputOpen(true);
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
  const extractSelectedReferenceImages = (limit = 4) => {
    const candidates = collectStoryboardCandidates();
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
    setVectorizeOpen(false);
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
    const platform = effectiveAiMode === "gemini-web" || isWebRedesign ? "gemini" : "chatgpt";
    const provider = platform === "gemini" ? "Gemini" : "ChatGPT";
    const htmlJob = (isWebRedesign || (platform === "gemini" && type === "image" && isEditableWebDesignPrompt(prompt)));
    const activeDocumentId = useDesignStore.getState().activeDocumentId;
    const images = extractSelectedReferenceImages().map((entry) => entry.dataUrl);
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
      if (htmlJob && !images.length) throw Object.assign(new Error("noReference"), { code: "noReference" });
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
        htmlJob ? [t("editor.taskbar.imageRedesignPrompt"), prompt].filter(Boolean).join("\n") : t("editor.taskbar.webImage.generateFromBrief", { prompt }),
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
  const webAiButtons = (
    <>
      {action("chatgpt-web", <WebAiBrandIcon providerId="chatgpt" size={14} />, () => {
        openWebAiPlatform("chatgpt");
      }, {
        label: t("editor.taskbar.chatgptWeb"),
        ai: true,
        active: aiInputOpen && effectiveAiMode === "chatgpt-web",
        onMouseEnter: () => openWebAiPlatform("chatgpt", { hover: true }),
      })}
      {action("gemini-web", <WebAiBrandIcon providerId="gemini" size={14} />, () => {
        openWebAiPlatform("gemini");
      }, {
        label: t("editor.taskbar.geminiWeb"),
        ai: true,
        active: aiInputOpen && effectiveAiMode === "gemini-web",
        onMouseEnter: () => openWebAiPlatform("gemini", { hover: true }),
      })}
      <Divider />
    </>
  );
  const moreButton = (
    <>
      <Divider />
      {action("more", <IconMore size={14} strokeWidth={1.5} />, () => {
        setMoreOpen(!moreOpen);
        setAdjustOpen(false);
        setVectorizeOpen(false);
        setImageTo3dOpen(false);
        closeAiInput();
      }, {
        label: label("more"),
        active: moreOpen,
        "aria-haspopup": "menu",
        "aria-expanded": moreOpen
      })}
    </>
  );
  const ai = <div data-testid="editor-taskbar-ai-group" className="flex items-center gap-0.5">{!hasSelection && type === "image" ? <>{action("ai-redesign", <LayoutTemplate size={14} strokeWidth={1.5} />, () => {
      openAiPromptMode("image-redesign");
    }, {
      label: t("editor.taskbar.imageRedesign"),
      ai: true,
      active: aiInputOpen && effectiveAiMode === "image-redesign",
    })}{action("ai-remove-bg", <IconMask size={14} strokeWidth={1.5} />, () => {
      void removeBackground?.();
    }, {
      label: label("matting"),
      ai: true,
      disabled: maskBusy || !removeBackground
    })}{onRepaint ? action("ai-repaint-btn", <IconPaint size={14} strokeWidth={1.5} />, () => {
      if (aiInputOpen && isRepaintInput) {
        closeAiInput();
        return;
      }
      setAiInputMode("repaint");
      setAiInputOpen(true);
      setMoreOpen(false);
      setAdjustOpen(false);
      setVectorizeOpen(false);
      setImageTo3dOpen(false);
    }, {
      label: label("repaint"),
      ai: true,
      disabled: repaintBusy,
      active: aiInputOpen && isRepaintInput,
    }) : null}{onOutpaint ? action("ai-outpaint", <IconExpand size={14} strokeWidth={1.5} />, () => {
      void onOutpaint();
    }, {
      label: label("outpaint"),
      ai: true,
      disabled: repaintBusy,
    }) : null}{onUpscale ? action("ai-upscale", <IconImageUpscale size={14} strokeWidth={1.5} />, () => {
      void onUpscale(2);
    }, {
      label: t("editor.upscale.2x"),
      ai: true,
      disabled: upscaleBusy,
    }) : null}{onAutoEnhance ? action("ai-enhance", <IconWand size={14} strokeWidth={1.5} />, () => {
      void onAutoEnhance();
    }, {
      label: label("autoEnhance"),
      ai: true,
    }) : null}{onVectorize ? action("ai-vectorize", <IconBend size={14} strokeWidth={1.5} />, () => {
      setVectorizeOpen((open) => !open);
      setMoreOpen(false);
      setAdjustOpen(false);
      closeAiInput();
    }, {
      label: label("vectorize"),
      ai: true,
      active: vectorizeOpen,
      "aria-haspopup": "menu",
      "aria-expanded": vectorizeOpen,
    }) : null}<Divider />{onImageTo3d ? action("ai-image-to-3d", <IconBox3 size={14} strokeWidth={1.5} />, () => {
      setImageTo3dOpen((open) => !open);
      setMoreOpen(false);
      setAdjustOpen(false);
      setVectorizeOpen(false);
      closeAiInput();
    }, {
      label: t("hy3d.action"),
      ai: true,
      active: imageTo3dOpen,
      "aria-haspopup": "dialog",
      "aria-expanded": imageTo3dOpen,
      disabled: imageTo3dBusy,
    }) : null}{action("image-to-video", <Film size={14} strokeWidth={1.5} />, () => {
      dispatchToAgent({
        prompt: t("editor.taskbar.imageToVideoPrompt"),
        intent: "image-to-video",
        context: extractNodeContext(node),
        autoSend: true,
        headless: true,
      });
    }, {
      label: t("editor.taskbar.imageToVideo"),
      ai: true,
    })}</> : null}{hasSelection && typeof onRepaint === "function" ? action("ai-sparkle", <QuickbarAiIcon />, () => {
      setAiInputMode("repaint");
      setAiInputOpen(open => !open);
      setMoreOpen(false);
      setAdjustOpen(false);
      setVectorizeOpen(false);
    }, {
      label: label("repaint"),
      ai: true,
      active: aiInputOpen && isRepaintInput,
      "aria-expanded": aiInputOpen
    }) : null}{!hasSelection && type === "image" ? moreButton : null}</div>;
  const islandDoc = timelineExpanded && type === "frame" ? engine?.getDocument?.() : null;
  const showEmbeddedTimeline = Boolean(timelineExpanded && type === "frame" && engine && islandDoc);
  const isIslandExpanded = aiInputOpen || showEmbeddedTimeline;
  const handleIslandMouseEnter = () => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };
  const handleIslandMouseLeave = () => {
    if (!isIslandExpanded) return;
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = setTimeout(() => {
      hoverCloseTimerRef.current = null;
      if (webGenBusyRef.current || repaintBusy || timelinePlayingRef.current) return;
      const fields = barRef.current?.querySelectorAll?.("input[type='text'], textarea");
      if (fields) {
        for (const field of fields) {
          if (field.value && field.value.trim().length > 0) return;
        }
      }
      setAiInputOpen(false);
      setAiInputMode("agent");
      setTimelineExpanded(false);
    }, 220);
  };
  const toolbar = <nav ref={barRef} data-testid="editor-contextual-taskbar" aria-label={label("ariaLabel")} onMouseEnter={handleIslandMouseEnter} onMouseLeave={handleIslandMouseLeave} style={docked ? {
    left: "50%",
    bottom: "3.25rem",
    maxWidth: "calc(100vw - 16px)"
  } : docRect ? {
    left: position?.left ?? docRect.x + docRect.width / 2,
    top: position?.top ?? docRect.y + docRect.height + EDITOR_PAGE_TOOLBAR_GAP,
    maxWidth: "calc(100vw - 16px)"
  } : {
    maxWidth: "calc(100vw - 16px)"
  }} className={`pointer-events-auto z-40 flex flex-col items-center rounded-xl border bg-neutral-900/95 shadow-pop backdrop-blur-xl text-[11px] text-neutral-200 select-none transition-[padding,border-color,box-shadow] duration-200 ease-out ${isIslandExpanded ? "border-white/[0.1] p-1.5" : "border-white/[0.06] px-1.5 py-1"} ${docked ? "absolute bottom-[3.25rem] left-1/2 -translate-x-1/2" : docRect ? "absolute -translate-x-1/2" : "relative"}`}>
    <div
      className={`grid w-full transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
        isIslandExpanded ? "mb-1.5 grid-rows-[1fr] opacity-100" : "mb-0 grid-rows-[0fr] opacity-0 pointer-events-none"
      }`}
    >
      <div className="overflow-hidden">
    {aiInputOpen ? (
      <div
        ref={aiPopoverRef}
        data-testid="editor-taskbar-ai-popover"
        className="flex w-full justify-center border-b border-white/[0.08] pb-1.5"
      >
        <EditorContextualAiInput
          embedded
          selectedNode={node}
          selectedCount={count}
          caretLeft={aiCaretLeft}
          autoFocus={!hoverOpened}
          busy={(isRepaintInput && repaintBusy) || (isWebAiInput && webGenBusy)}
          keepOpenOnSubmit={isWebAiInput}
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
          onClose={() => {
            webGenRequest.current?.abort();
            closeAiInput();
          }}
          onDispatch={(prompt, context) => {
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
            if (effectiveAiMode === "image-redesign") {
              const refEntries = extractSelectedReferenceImages();
              const attachments = refEntries.map((entry, idx) => ({
                kind: "image",
                name: idx === 0 ? (node?.name || entry.name || "Image") : entry.name || `Reference ${idx + 1}`,
                dataUrl: entry.dataUrl,
                mimeType: "image/png",
              }));
              const basePrompt = t("editor.taskbar.imageRedesignPrompt");
              const finalPrompt = prompt ? `${basePrompt}\n${prompt}` : basePrompt;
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
              const refEntries = extractSelectedReferenceImages(6);
              const attachments = refEntries.map((entry, idx) => ({
                kind: "image",
                name: entry.name || `Frame ${idx + 1}`,
                dataUrl: entry.dataUrl,
                mimeType: "image/png",
              }));
              const basePrompt = t(modeCfg.defaultPromptKey);
              const finalPrompt = prompt ? `${basePrompt}\n${prompt}` : basePrompt;
              dispatch(finalPrompt, extractSelectionBundleContext(context), modeCfg.intent, attachments);
              return;
            }
            dispatch(prompt, context, AI_PROMPT_MODES[effectiveAiMode]?.intent || null);
          }}
        />
      </div>
    ) : showEmbeddedTimeline ? (
      <div
        data-testid="editor-taskbar-timeline-panel"
        className="w-full border-b border-white/[0.08] pb-1.5"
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
    <div className="flex w-full items-center justify-center gap-0.5 whitespace-nowrap">
    {canScrollLeft ? (
      <button
        type="button"
        data-testid="editor-taskbar-scroll-left"
        aria-label="Scroll taskbar left"
        onClick={() => scrollByAmount(-180)}
        className="flex h-7 w-5 shrink-0 items-center justify-center rounded-l-full text-neutral-400 hover:bg-white/10 hover:text-white"
      >
        <IconChevronLeft size={13} strokeWidth={2} />
      </button>
    ) : null}
    <div ref={actionsRef} onScroll={updateScrollState} className="flex min-w-0 items-center gap-0.5 overflow-x-auto" data-testid={`editor-taskbar-${type}-actions`}>
    {transforming ? <>{action("applyTransform", <IconCheck size={14} strokeWidth={1.5} />, () => engine?.applySelectionTransform?.())}{action("cancelTransform", <IconClose size={14} strokeWidth={1.5} />, () => engine?.cancelSelectionTransform?.())}</> : pen ? <>{action("finishPath", <IconCheck size={14} strokeWidth={1.5} />, () => finishPenPathEditing(engine), { label: t("editor.pen.closeEdit") })}</> : hasSelection ? <>{action("transform", <IconCrop size={14} strokeWidth={1.5} />, () => engine?.beginSelectionTransform?.())}{action("invert", <IconSwap size={14} strokeWidth={1.5} />, () => engine?.invertPixelSelection?.())}{action("deselect", <IconClose size={14} strokeWidth={1.5} />, () => clearActivePixelSelection(engine))}{typeof onRepaint === "function" ? <><Divider />{ai}</> : null}</> : <>
      {!node && !count && selectionTool ? <>{action("marquee", <IconCrop size={14} strokeWidth={1.5} />, () => engine?.setTool?.(TOOL.MARQUEE))}{action("lasso", <IconUnlink size={14} strokeWidth={1.5} />, () => engine?.setTool?.(TOOL.LASSO))}</> : <>
      {webAiButtons}
      {type === "image" ? <>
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
        {ai}
      </> : <>
      {type === "text" && <>
        {action("ai-rewrite", <PenLine size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("text-rewrite");
            }, {
              label: t("editor.taskbar.aiRewrite"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "text-rewrite",
            })}
        {action("ai-polish", <IconWand size={14} strokeWidth={1.5} />, () => {
              dispatch(t("editor.taskbar.aiPolishPrompt"), extractNodeContext(node), "text-polish");
            }, {
              label: t("editor.taskbar.aiPolish"),
              ai: true,
            })}
        {action("ai-translate", <Languages size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("text-translate");
            }, {
              label: t("editor.taskbar.aiTranslate"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "text-translate",
            })}
      </>}
      {type === "frame" && <>
        {action("ai-redesign", <IconSparkles size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("frame-redesign");
            }, {
              label: t("editor.taskbar.aiRedesign"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "frame-redesign",
            })}
        {action("ai-layout", <LayoutTemplate size={14} strokeWidth={1.5} />, () => {
              dispatch(t("editor.taskbar.aiSmartLayoutPrompt"), extractNodeContext(node), "frame-layout");
            }, {
              label: t("editor.taskbar.aiSmartLayout"),
              ai: true,
            })}
        {action("ai-restyle", <Palette size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("frame-restyle");
            }, {
              label: t("editor.taskbar.aiRestyle"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "frame-restyle",
            })}
        <Divider />
        {action("frame-timeline", <Timer size={14} strokeWidth={1.5} />, () => {
              setMoreOpen(false);
              setAdjustOpen(false);
              setVectorizeOpen(false);
              setImageTo3dOpen(false);
              closeAiInput();
              setTimelineExpanded((open) => {
                if (open) setTimelinePlaying(false);
                return !open;
              });
            }, {
              label: t("editor.motion.timeline"),
              active: timelineExpanded,
            })}
        {action("frame-preview", <IconEye size={14} strokeWidth={1.5} />, () => {
              window.dispatchEvent(new CustomEvent("voo:open-frame-preview", {
                detail: { nodeId: node?.id },
              }));
            }, {
              label: t("toolbar.preview"),
            })}
      </>}
      {type === "shape" && <>
        {action("ai-edit-shape", <IconSparkles size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("shape-edit");
            }, {
              label: t("editor.taskbar.aiEditShape"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "shape-edit",
            })}
        {action("ai-restyle", <Palette size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("shape-restyle");
            }, {
              label: t("editor.taskbar.aiRestyle"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "shape-restyle",
            })}
        {action("ai-render-shape", <IconWand size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("shape-render");
            }, {
              label: t("editor.taskbar.aiRenderShape"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "shape-render",
            })}
      </>}
      {(type === "section" || type === "group" || type === "multi") && <>
        {action("ai-redesign", <IconSparkles size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("group-redesign");
            }, {
              label: t("editor.taskbar.aiRedesign"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "group-redesign",
            })}
        {action("ai-layout", <LayoutTemplate size={14} strokeWidth={1.5} />, () => {
              dispatch(t("editor.taskbar.aiSmartLayoutPrompt"), extractSelectionBundleContext(), "group-layout");
            }, {
              label: t("editor.taskbar.aiSmartLayout"),
              ai: true,
            })}
        {action("ai-restyle", <Palette size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("group-restyle");
            }, {
              label: t("editor.taskbar.aiRestyle"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "group-restyle",
            })}
        <Divider />
        {action("ai-gen-image", <IconImage size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("selection-to-image");
            }, {
              label: t("editor.taskbar.aiGenImage"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "selection-to-image",
            })}
        {action("ai-gen-video", <Film size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("selection-to-video");
            }, {
              label: t("editor.taskbar.aiGenVideo"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "selection-to-video",
            })}
        {action("ai-gen-html", <Code2 size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("selection-to-html");
            }, {
              label: t("editor.taskbar.aiGenHtml"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "selection-to-html",
            })}
        {action("ai-gen-3d", <IconBox3 size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("selection-to-3d");
            }, {
              label: t("editor.taskbar.aiGen3d"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "selection-to-3d",
            })}
      </>}
      {type === "video" && <>
        {action("video-to-video", <Sparkles size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("video-edit");
            }, {
              label: t("editor.taskbar.videoToVideo"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "video-edit",
            })}
        <Divider />
        {action("mute-video", node?.media?.muted ? <VolumeX size={14} strokeWidth={1.5} /> : <Volume2 size={14} strokeWidth={1.5} />, () => {
              edit({
                media: {
                  ...(node?.media ?? {}),
                  muted: !node?.media?.muted,
                },
              });
            }, {
              label: t("editor.taskbar.muteVideo"),
              active: Boolean(node?.media?.muted),
            })}
      </>}
      {type === "model3d" && <>
        {action("ai-edit-3d", <IconSparkles size={14} strokeWidth={1.5} />, () => {
              openAiPromptMode("model3d-edit");
            }, {
              label: t("editor.taskbar.aiEdit3d"),
              ai: true,
              active: aiInputOpen && effectiveAiMode === "model3d-edit",
            })}
        <Divider />
        {action("rotate-3d", <Rotate3d size={14} strokeWidth={1.5} />, () => {
              window.dispatchEvent(new CustomEvent("voo:toggle-model3d-orbit", {
                detail: { nodeId: node?.id }
              }));
            }, {
              label: t("hy3d.orbitOnCanvas"),
              active: model3dOrbitActive
            })}
        {action("snapshot-3d", <Camera size={14} strokeWidth={1.5} />, () => {
              void snapshotModel3dNodeToImage(engine, node);
            }, {
              label: t("hy3d.snapshotToImage")
            })}
        {action("export-glb", <Download size={14} strokeWidth={1.5} />, () => {
              void exportModel3dNodeGlb(node);
            }, {
              label: t("hy3d.exportGlb")
            })}
      </>}
      {moreButton}
      </>}
      </>}
    </>}
    </div>
    {canScrollRight ? (
      <button
        type="button"
        data-testid="editor-taskbar-scroll-right"
        aria-label="Scroll taskbar right"
        onClick={() => scrollByAmount(180)}
        className="flex h-7 w-5 shrink-0 items-center justify-center rounded-r-full text-neutral-400 hover:bg-white/10 hover:text-white"
      >
        <IconChevronRight size={13} strokeWidth={2} />
      </button>
    ) : null}
    </div>
    {adjustOpen && <div className="absolute bottom-full right-0 z-50 mb-2"><AddKindPicker isImage bitmap={getBitmap?.(node) ?? null} imageKey={node?.imageId ?? node?.src ?? null} adjustments={node?.adjustments ?? null} showEffects onPick={(kind, effect) => {
        onAddAdjustmentLayer?.(kind, effect);
        setAdjustOpen(false);
      }} onApplyPreset={preset => {
        onApplyPreset?.(preset);
        setAdjustOpen(false);
      }} onClose={() => setAdjustOpen(false)} side="top" /></div>}
    {vectorizeOpen && <div role="menu" data-testid="editor-taskbar-vectorize-menu" className="absolute bottom-full right-8 z-50 mb-2 w-56 rounded-xl bg-neutral-900 p-1.5 shadow-pop">
      <div className="flex flex-col gap-0.5">
        <MoreMenuItem
          id="vectorize-fast"
          label={t("editor.vectorize.fast")}
          shortcut="Rustorizer"
          disabled={vectorizeBusy}
          icon={<IconBend size={14} strokeWidth={1.5} className="text-accent-purple" />}
          onClick={() => {
            setVectorizeOpen(false);
            void onVectorize?.();
          }}
        />
        <MoreMenuItem
          id="vectorize-ai"
          label={unlimitedSvgBusy ? t("editor.unlimitedSvg.cancel") : t("editor.vectorize.ai")}
          shortcut="Unlimited-SVG"
          icon={<IconSparkles size={14} strokeWidth={1.5} className="text-accent-purple" />}
          onClick={() => {
            setVectorizeOpen(false);
            void runUnlimitedSvg();
          }}
        />
      </div>
    </div>}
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
    {moreOpen && <div role="menu" data-testid="editor-taskbar-more-menu" className="absolute bottom-full right-0 z-50 mb-2 max-h-[70vh] w-56 overflow-y-auto rounded-xl bg-neutral-900 p-2 shadow-pop">
      <div className="flex flex-col gap-0.5">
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
        <MoreMenuItem id={node?.locked ? "unlock" : "lock"} label={label(node?.locked ? "unlock" : "lock")} icon={node?.locked ? <IconUnlock size={14} strokeWidth={1.5} /> : <IconLock size={14} strokeWidth={1.5} />} onClick={() => { ids.forEach(id => engine?.toggleLockNode?.(id)); setMoreOpen(false); }} />
        <MoreMenuItem id={node?.visible === false ? "show" : "hide"} label={label(node?.visible === false ? "show" : "hide")} icon={node?.visible === false ? <IconEyeOff size={14} strokeWidth={1.5} /> : <IconEye size={14} strokeWidth={1.5} />} onClick={() => { editAll({ visible: node?.visible === false }); setMoreOpen(false); }} />
        <MoreMenuItem id="delete" label={label("delete")} shortcut="⌫" icon={<IconTrash size={14} strokeWidth={1.5} />} onClick={() => { engine?.deleteSelected?.(); setMoreOpen(false); }} />
        {node?.kind === "canvasInstance" && onDetachInstance ? <MoreMenuItem id="detach-instance" label={t("editor.component.detach")} icon={<IconUnlink size={14} strokeWidth={1.5} />} onClick={() => { onDetachInstance(node.id); setMoreOpen(false); }} /> : onCreateComponent ? <MoreMenuItem id="create-component" label={t("editor.component.create")} icon={<IconDiamond size={14} strokeWidth={1.5} />} onClick={() => { onCreateComponent(); setMoreOpen(false); }} /> : null}
      </div>
    </div>}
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
