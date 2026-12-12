import React, { useSyncExternalStore } from "react";
import PropTypes from "prop-types";
import { visibleCanvasFrameLabels } from "../editor/frame-canvas-labels.js";
import {
  getBotSelectionAccent,
  getBotSelectionAccentVersion,
  subscribeBotSelectionAccent,
} from "../editor/chrome-agent-feedback.js";
import { canvasFrameTitleStyle } from "./editor_panel_layout.js";
import { FRAME_TITLE_HIT_AREA } from "./editor_page_title.jsx";
import { TOOL } from "../editor/editor_constants.js";
import { isSectionNode } from "../editor/frame-selection-unit.js";
import { IconDiamond, IconFrame, IconSection } from "../icons.jsx";
import { componentTitle, isComponentSheet } from "./editor_layer_labels.js";

export default function EditorPageFrameLabels({ page }) {
  const { doc, viewport, canvasFrameLabelRefs, selectedIds = [], t } = page;
  useSyncExternalStore(
    subscribeBotSelectionAccent,
    getBotSelectionAccentVersion,
    () => 0,
  );
  const canvasFrameLabels = visibleCanvasFrameLabels(doc);
  // The name label is Select-tool chrome. While a drawing tool is armed it
  // must not swallow the first press over the Frame's top edge: the engine
  // owns that point (pen anchor, new Frame, marquee).
  const chromeTool = page.sharedTool ?? page.tool ?? page.engine?.getTool?.() ?? TOOL.SELECT;
  const interactive = chromeTool === TOOL.SELECT;
  return canvasFrameLabels.map((frame) => {
    const isSection = isSectionNode(frame);
    const isSelected = selectedIds.includes(frame.id);
    const botAccent = isSelected ? getBotSelectionAccent(frame.id) : null;
    const labelStyle = botAccent?.color
      ? { ...canvasFrameTitleStyle(frame, viewport), color: botAccent.color }
      : canvasFrameTitleStyle(frame, viewport);
    const master = isComponentSheet(frame);
    const labelColorClass = master
      ? "text-[#e5b2ff]"
      : isSelected && !botAccent?.color
      ? "text-[#a7ffd4]"
      : "text-neutral-400";
    return (
      <button
        type="button"
        key={frame.id}
        ref={(element) => {
          if (element) canvasFrameLabelRefs.current.set(frame.id, element);
          else canvasFrameLabelRefs.current.delete(frame.id);
        }}
        data-testid={isSection ? "editor-canvas-section-label" : "editor-canvas-frame-label"}
        data-frame-id={frame.id}
        aria-pressed={isSelected}
        tabIndex={interactive ? 0 : -1}
        className={`${interactive ? "pointer-events-auto cursor-default" : "pointer-events-none cursor-default"} absolute z-40 origin-top-left [transform-box:content-box] ${FRAME_TITLE_HIT_AREA} [@media(pointer:coarse)]:-my-4 [@media(pointer:coarse)]:py-4 flex overflow-hidden touch-none items-center gap-1.5 text-left text-[11px] font-mono leading-none ${labelColorClass}`}
        onPointerDown={(event) => {
          if (!interactive) return;
          const liveTool = page.engine?.getTool?.() ?? chromeTool;
          if (liveTool !== TOOL.SELECT) return;
          event.stopPropagation();
          if (event.button !== 0) return;
          if (!page.engine?.isSelected?.(frame.id)) page.engine?.selectExactly?.([frame.id]);
          if (!page.readOnly) page.engine?.beginFrameMove?.(frame.id, event);
        }}
        onClick={(event) => {
          if (!interactive) return;
          event.stopPropagation();
          if (!page.engine?.isSelected?.(frame.id)) page.engine?.selectExactly?.([frame.id]);
        }}
        style={labelStyle}
      >
        {master ? (
          <IconDiamond size={12} fill="currentColor" className="shrink-0" aria-hidden="true" />
        ) : isSection ? (
          <IconSection
            data-testid="editor-canvas-section-icon"
            size={12}
            strokeWidth={1.5}
            className="shrink-0"
            aria-hidden="true"
          />
        ) : (
          <IconFrame
            data-testid="editor-canvas-frame-icon"
            size={12}
            strokeWidth={1.5}
            className="shrink-0"
            aria-hidden="true"
          />
        )}
        <span className="min-w-0 truncate">
          {(master ? componentTitle(frame.name) : frame.name) || (isSection ? t("editor.tool.section") : t("editor.prototype.untitledFrame"))}
        </span>
      </button>
    );
  });
}
EditorPageFrameLabels.propTypes = { page: PropTypes.object.isRequired };
