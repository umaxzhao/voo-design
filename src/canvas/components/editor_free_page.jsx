import React from "react";
import PropTypes from "prop-types";
import EditorCanvasPresets from "./editor_canvas_presets.jsx";
import EditorPageTitle, { FRAME_TITLE_HIT_AREA } from "./editor_page_title.jsx";
import EditorContextualTaskBarSlot from "./editor_contextual_taskbar_slot.jsx";
import { EDITOR_PAGE_HEADER_INSET, EDITOR_PAGE_TOOLBAR_GAP } from "./editor_panel_layout.js";
import { TOOL } from "../editor/editor_constants.js";
import { IconAdd, IconFrame } from "../icons.jsx";
import EditorTooltip from "./editor_tooltip.jsx";

/** Shared-camera artboard DOM; artwork remains owned by the workspace renderer. */
export default function EditorFreePage({ page }) {
  const {
    rootRef, nodeId, onFocus, onBodyPointerDown,
    focused, rect, stageRef, releaseNestedPointerFocus,
    finishAdjustmentOutside, handleAdjustmentKey, openInstanceAtPoint, doc,
    free, workspaceRendererReady, canvases, streamingContent, generating,
    overlays, active, frameLabels, titleRef,
    pageTitleActions, titlePanHandlers, startRename, t,
    iconTone, renaming, setRenaming, title,
    onRenamePage, componentUses, ready, engine,
    contextualTaskBarProps, onAddCanvas, isLast,
    sharedTool, tool,
  } = page;
  // Page chrome follows the one toolbar tool, even before this page's own
  // engine has heard about a tool chosen on another page.
  const chromeTool = sharedTool ?? engine?.getTool?.() ?? tool ?? TOOL.SELECT;
  const titleInteractive =
    chromeTool === TOOL.SELECT || chromeTool === TOOL.HAND;
    // An artboard on the shared free canvas. The outer div carries the camera
    // transform and the (thin, focused-only) frame; the inner stage owns the
    // canvas and the engine's pointer surface. The name label floats above the
    // board, outside the clipping stage.
    return (
      <div
        ref={rootRef}
        data-editor-artboard
        data-testid="editor-page"
        data-node-id={nodeId}
        onPointerDownCapture={(event) => {
          // A canvas press focuses what is already visible: it must not restore
          // a page camera or fit the page before the engine hit-tests the point.
          onFocus(nodeId, { preserveCamera: true });
          onBodyPointerDown?.(event);
        }}
        // isolate: the frame's own z-index ladder (header, tool row, add
        // button) stays inside the frame, so floating panels (z-30) always
        // cover it. The focused frame sits above its neighbours so its menus
        // are not hidden by the next frame.
        className={`group/artboard isolate absolute pointer-events-auto ${focused ? "z-10" : "z-0"}`}
        style={{
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
        }}
      >
        <div data-ui-guide="artwork"
          ref={stageRef}
          onPointerDownCapture={releaseNestedPointerFocus}
          onClickCapture={finishAdjustmentOutside}
          onKeyDownCapture={handleAdjustmentKey}
          onDoubleClickCapture={openInstanceAtPoint}
          className={`absolute inset-0 touch-none ${doc?.isCanvasRoot ? "overflow-visible" : "overflow-hidden"} transition-colors ${
            doc?.isCanvasRoot
              ? ""
              : generating || streamingContent
                ? ""
                : free && workspaceRendererReady
                  ? focused
                    ? ""
                    : "ring-1 ring-white/10"
                  : focused
                    ? "ring-1 ring-[#b2ffd6]/60"
                    : "ring-1 ring-white/10"
          }`}
          style={{
            borderRadius: doc?.cornerRadius ? `${doc.cornerRadius}px` : undefined,
            outline: !doc?.isCanvasRoot && doc?.stroke && doc?.strokeWidth
              ? `${doc.strokeWidth}px solid ${doc.stroke}`
              : undefined,
          }}
        >
          {canvases}
          {streamingContent ? (
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              {streamingContent}
            </div>
          ) : null}
          {generating && !streamingContent && !doc?.isCanvasRoot ? (
            <div
              data-testid="generating-card-border"
              aria-hidden="true"
              className="voo-generating-border pointer-events-none absolute inset-0 z-20"
            />
          ) : null}
          {focused ? (
            <div aria-hidden className="pointer-events-none absolute inset-0" />
          ) : null}
          {overlays}
                    {!active ? (
            <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-neutral-500">
              …
            </div>
          ) : null}
        </div>
        {frameLabels}
        <div
          ref={titleRef}
          data-testid="editor-page-title"
          data-editor-artboard-title
          hidden={doc?.isCanvasRoot}
          style={{
            top: -EDITOR_PAGE_HEADER_INSET,
            display: doc?.isCanvasRoot ? "none" : undefined,
            // Drawing tools own the canvas, including the band above the
            // Frame that the title occupies. Only Select (and Hand) keep the
            // title as a pointer target.
            pointerEvents: titleInteractive ? undefined : "none",
          }}
          // A full-width bar over the frame: name at the left, the canvas-type
          // switch at the right. The focused frame's bar is tinted with its
          // type colour; the others show just the name.
          className={`absolute left-0 ${FRAME_TITLE_HIT_AREA} ${pageTitleActions ? "z-40" : ""} flex max-w-full items-center gap-1.5 text-[11px] font-mono leading-none transition-colors ${
            focused ? "text-[#a7ffd4]" : "text-neutral-400 hover:text-neutral-200"
          } ${titlePanHandlers ? "cursor-grab touch-none" : "cursor-pointer"}`}
          {...titlePanHandlers}
          onDoubleClick={startRename}
        >
          <span
            data-testid="editor-frame-header-icon"
            aria-label={t(iconTone.label)}
            className={`flex shrink-0 items-center transition-colors ${
              focused ? "text-neutral-200" : iconTone.text
            }`}
          >
            <IconFrame size={12} strokeWidth={1.5} />
          </span>
          <EditorPageTitle
            editing={renaming}
            onEditingChange={setRenaming}
            title={title}
            onRename={
              onRenamePage ? (name) => onRenamePage(nodeId, name) : null
            }
          />
          {componentUses > 0 ? (
            <span
              data-testid="editor-component-uses"
              className={`shrink-0 ${focused ? "text-neutral-400" : "text-neutral-500"}`}
            >
              {t("editor.component.uses", { count: componentUses })}
            </span>
          ) : null}
                              {pageTitleActions}
        </div>
        {focused && ready && !doc?.isCanvasRoot ? (
          <div
            data-testid="editor-page-size"
            className="absolute left-1/2 z-40 flex -translate-x-1/2 -translate-y-full items-center pb-px text-[10px] font-mono"
            style={{
              top: -EDITOR_PAGE_HEADER_INSET - EDITOR_PAGE_TOOLBAR_GAP,
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <EditorCanvasPresets engine={engine} doc={doc} />
          </div>
        ) : null}
        {doc?.isCanvasRoot ? (
          <EditorContextualTaskBarSlot {...contextualTaskBarProps} focused={focused} floating />
        ) : (
          <div
            data-testid="editor-page-toolbar"
            className="absolute left-1/2 z-40 flex -translate-x-1/2 items-center gap-1"
            style={{ top: "calc(100% + 8px)" }}
          >
            <EditorContextualTaskBarSlot {...contextualTaskBarProps} focused={focused} />
          </div>
        )}
        {/* Add Canvas Button in Free Mode - only on the right of the last canvas */}
        {onAddCanvas && isLast && !doc?.isCanvasRoot ? (
          <EditorTooltip title={t("editor.addCanvas")}>
            <button
              type="button"
              data-testid="editor-add-canvas-btn"
              onClick={(e) => {
                e.stopPropagation();
                onAddCanvas(nodeId);
              }}
              title={t("editor.addCanvas")}
              className="group/add-canvas absolute -right-12 top-1/2 z-40 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#2a2a2a]/80 text-white/80 backdrop-blur-md transition-colors hover:bg-white hover:text-black"
            >
              <IconAdd size={18} />
            </button>
          </EditorTooltip>
        ) : null}
      </div>
    );}
EditorFreePage.propTypes = { page: PropTypes.object.isRequired };
