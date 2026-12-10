import { EDITOR_BETA_ENABLED } from "../editor-beta-features.js";
import PropTypes from "prop-types";
import { NODE_KIND } from "../editor/scene_doc_factory.js";
import { isShapeFillPaintTarget } from "../editor/editor_paint_target.js";
import {
  IconEraser,
  IconHand,
  IconText,
} from "../icons.jsx";
import EditorFrameMenu from "./editor_frame_menu.jsx";
import EditorBrushMenu from "./editor_brush_menu.jsx";
import EditorSelectMenu from "./editor_select_menu.jsx";
import ShapeToolsMenu from "./editor_shape_menu.jsx";
import EditorMarqueeMenu from "./editor_marquee_menu.jsx";
import EditorHealingMenu from "./editor_healing_menu.jsx";
import EditorObject3dMenu from "./editor_object3d_menu.jsx";
import EditorPenMenu from "./editor_pen_menu.jsx";
import EditorEraserMenu from "./editor_eraser_menu.jsx";
import EditorFillMenu from "./editor_fill_menu.jsx";
import { CommentLauncherHost } from "./comment_launcher_host.jsx";
import { TOOL } from "../editor/editor_constants.js";
import { TOOL_SHORTCUTS } from "../editor/editor_shortcuts.js";
import { useI18n } from "../use_i18n.js";
import EditorTooltip from "./editor_tooltip.jsx";
import { AlignIcon, DistributeIcon } from "./alignment_icon.jsx";

/**
 * Pixel tools. They edit an existing image and do nothing on an empty
 * canvas, so the toolbar only shows them while an image (including a paint
 * layer) is selected. The brush stays out of this set: a stroke creates
 * its own layer.
 */
export const IMAGE_EDITING_TOOLS = new Set([
  TOOL.MARQUEE,
  TOOL.LASSO,
  TOOL.WAND,
  TOOL.REGION,
  TOOL.AI_SELECT,
  TOOL.SELECT_REGION,
  TOOL.CROP,
  TOOL.ERASER,
  TOOL.HEALING,
  TOOL.BLUR,
  TOOL.SHARPEN,
  TOOL.SMUDGE,
  TOOL.DODGE,
  TOOL.BURN,
  TOOL.SPONGE,
]);

export const RETOUCH_BRUSH_MODES = new Set([
  "smudge",
  "blur",
  "sharpen",
  "dodge",
  "burn",
  "sponge",
]);

function selectedObjects(selectedNode, selectedNodes) {
  return [
    ...(Array.isArray(selectedNodes) ? selectedNodes : []),
    ...(selectedNode ? [selectedNode] : []),
  ];
}

/** A real picture layer: marquee, crop and repair edit its pixels. */
export function imageEditingAvailable(selectedNode, selectedNodes) {
  return selectedObjects(selectedNode, selectedNodes).some(
    (node) => node?.kind === NODE_KIND.IMAGE,
  );
}

/**
 * A vector the pixel tools can paint. A picture is just the top fill of a
 * rectangle, so marquee, eraser, crop and repair apply to one as to an image.
 */
export function shapePaintEditingAvailable(selectedNode, selectedNodes) {
  return selectedObjects(selectedNode, selectedNodes).some(isShapeFillPaintTarget);
}

/** Shared by every mode's top toolbar so the active tool reads the same. */
export const toolButtonClass = (active) =>
  `flex h-8 w-8 shrink-0 items-center justify-center rounded-full p-0 transition-all focus-visible:ring-2 focus-visible:ring-[#a7ffd4] focus-visible:ring-offset-1 focus-visible:ring-offset-neutral-900 ${
    active
      ? "bg-white text-black font-medium"
      : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
  }`;

/**
 * Floating toolbar at the top-centre of the editor stage.
 */
export default function EditorToolbar({
  tool,
  onTool,
  regionMode,
  onRegionMode,
  healingMode,
  onHealingMode,
  marqueeMode,
  onMarqueeMode,
  brushMode = "normal",
  onBrushMode,
  /**
   * "design" is the full pixel + vector row. "motion" drops the destructive
   * pixel tools: a motion page still composes/animate layers, and painting or
   * cropping a frame belongs in the design surface where the layer keeps its
   * data across the switch.
   */
  variant = "design",
  /** The live selection. Image tools appear only when one of these is a picture. */
  selectedNode = null,
  selectedNodes = null,
  /** Inserts a 3D object ("box" | "sphere" | "plane") into the frame. */
  onAddObject3d = null,
  /** Cuts the background out of the selected layer (Eraser menu). */
  onRemoveBackground = null,
  removeBackgroundBusy = false,
  /** Opens the native Swift Hunyuan3D Image-to-3D modal. */
  onImageTo3d = null,
  /** Shape menu: place a picture or video as its own image object. */
  onPlaceMedia = null,
  /** False when the comments entry is hosted by the mobile tools row. */
  commentsEnabled = true,
  onAlign = null,
  onDistribute = null,
}) {
  const { t } = useI18n();
  const motionVariant = variant === "motion";
  const imageEditing = imageEditingAvailable(selectedNode, selectedNodes);
  const pixelPaint =
    imageEditing || shapePaintEditingAvailable(selectedNode, selectedNodes);

  const renderTool = (entry) => {
    const isActive = tool === entry.id;
    const shortcut = TOOL_SHORTCUTS[entry.id] || "";
    return (
      <EditorTooltip
        key={entry.id}
        title={entry.label}
        shortcut={shortcut}
        side="top"
      >
        <button
          type="button"
          onClick={() => onTool(entry.id)}
          aria-label={entry.label}
          aria-pressed={isActive}
          className={`relative ${toolButtonClass(isActive)}`}
        >
          {entry.icon}
        </button>
      </EditorTooltip>
    );
  };

  return (
    <div
      data-testid="editor-toolbar"
      data-mode={variant}
      role="toolbar"
      aria-label={t("editor.toolbar.label")}
      className="absolute top-[14px] left-1/2 z-30 -translate-x-1/2 max-w-[calc(100%-16px)]"
    >
      <div className="flex items-center gap-0.5 rounded-2xl bg-black/90 px-1 pt-1 pb-1.5 shadow-pop backdrop-blur-md font-mono max-w-full overflow-x-auto no-scrollbar">
        {/* 1. 选择工具（select）：统一入口 —— 光标选择 + 透视 / 扭曲 / 操控变形（下拉菜单） */}
        <div className="relative flex items-center">
          <EditorSelectMenu tool={tool} onTool={onTool} imageEditing={pixelPaint} cropAvailable={imageEditing} />
        </div>

        {/* 2. 抓手工具（H）：拖动画布，快速平移视图 */}
        {renderTool({
          id: TOOL.HAND,
          icon: <IconHand size={16} />,
          label: t("editor.tool.hand"),
        })}

        <div className="mx-0.5 h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />

        {!motionVariant ? (
          <>
            <div className="relative flex items-center">
              <EditorFrameMenu tool={tool} onTool={onTool} />
            </div>

            {/* Pixel selection only edits a picture, so it stays hidden until one is selected. */}
            {pixelPaint ? (
              <div className="relative flex items-center">
                <EditorMarqueeMenu
                  tool={tool}
                  onTool={onTool}
                  marqueeMode={marqueeMode}
                  onMarqueeMode={onMarqueeMode}
                  regionMode={regionMode}
                  onRegionMode={onRegionMode}
                />
              </div>
            ) : null}

            {/* The brush always stays: a stroke on empty canvas creates a paint layer. */}
            <div className="relative flex items-center">
              <EditorBrushMenu
                tool={tool}
                onTool={onTool}
                brushMode={brushMode}
                onBrushMode={onBrushMode}
                imageEditing={pixelPaint}
              />
            </div>

            {pixelPaint ? (
              imageEditing && onRemoveBackground ? (
                <div className="relative flex items-center">
                  <EditorEraserMenu
                    tool={tool}
                    onTool={onTool}
                    onRemoveBackground={onRemoveBackground}
                    removeBackgroundBusy={removeBackgroundBusy}
                  />
                </div>
              ) : (
                renderTool({
                  id: TOOL.ERASER,
                  icon: <IconEraser size={16} />,
                  label: t("editor.tool.eraser"),
                })
              )
            ) : null}

            <div className="mx-0.5 h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />
          </>
        ) : null}

        {/* 6. 文字工具 */}
        {renderTool({
          id: TOOL.TEXT,
          icon: <IconText size={16} />,
          label: t("editor.tool.text"),
        })}

        <div className="mx-0.5 h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />

        {/* 7. 钢笔 & 形状工具组 (shown in every variant) */}
        <div className="relative flex items-center">
          <EditorPenMenu tool={tool} onTool={onTool} />
        </div>
        <div className="relative flex items-center">
          <ShapeToolsMenu tool={tool} onTool={onTool} onPlaceMedia={onPlaceMedia} />
        </div>

        {!motionVariant ? (
          <>
            <div className="mx-0.5 h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />

            {onAlign && (selectedNodes?.length ?? 0) >= 2 ? (
              <>
                {["left", "center", "right", "top", "middle", "bottom"].map((type) => (
                  <EditorTooltip key={type} title={t(`editor.props.alignShapes.${type}`)} side="top">
                    <button type="button" onClick={() => onAlign(type)} aria-label={t(`editor.props.alignShapes.${type}`)} className={toolButtonClass(false)}>
                      <AlignIcon type={type} />
                    </button>
                  </EditorTooltip>
                ))}
                {["horizontal", "vertical"].map((axis) => {
                  const available = (selectedNodes?.length ?? 0) >= 3;
                  return (
                    <EditorTooltip key={axis} title={available ? t(`editor.props.distribute.${axis}`) : t("editor.props.distribute.requiresThree")} side="top">
                      <button type="button" aria-disabled={!available} aria-label={t(`editor.props.distribute.${axis}`)} onClick={() => { if (available) onDistribute?.(axis); }} className={`${toolButtonClass(false)} aria-disabled:cursor-not-allowed aria-disabled:opacity-30`}>
                        <DistributeIcon axis={axis} />
                      </button>
                    </EditorTooltip>
                  );
                })}
                <div className="mx-0.5 h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />
              </>
            ) : null}

            <div className="relative flex items-center">
              <EditorFillMenu tool={tool} onTool={onTool} />
            </div>

            {pixelPaint ? (
              <div className="relative flex items-center">
                <EditorHealingMenu
                  tool={tool}
                  onTool={onTool}
                  healingMode={healingMode}
                  onHealingMode={onHealingMode}
                />
              </div>
            ) : null}
          </>
        ) : null}
        {EDITOR_BETA_ENABLED && onAddObject3d ? (
          <EditorObject3dMenu onAdd={onAddObject3d} />
        ) : null}
        <CommentLauncherHost enabled={commentsEnabled} />
      </div>
    </div>
  );
}

EditorToolbar.propTypes = {
  tool: PropTypes.string.isRequired,
  onTool: PropTypes.func.isRequired,
  regionMode: PropTypes.string,
  onRegionMode: PropTypes.func,
  healingMode: PropTypes.oneOf(["spot", "aiRepair", "patch", "clone"]),
  onHealingMode: PropTypes.func,
  marqueeMode: PropTypes.string,
  onMarqueeMode: PropTypes.func,
  brushMode: PropTypes.string,
  onBrushMode: PropTypes.func,
  variant: PropTypes.oneOf(["design", "motion"]),
  selectedNode: PropTypes.object,
  selectedNodes: PropTypes.array,
  onAddObject3d: PropTypes.func,
  onRemoveBackground: PropTypes.func,
  removeBackgroundBusy: PropTypes.bool,
  onImageTo3d: PropTypes.func,
  onPlaceMedia: PropTypes.func,
  commentsEnabled: PropTypes.bool,
  onAlign: PropTypes.func,
  onDistribute: PropTypes.func,
};

export { EditorActions } from "./editor_actions.jsx";
export { EditorZoom } from "./editor_zoom.jsx";
