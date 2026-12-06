import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { ArrowUp, Check, Plus, Scan } from "lucide-react";
import {
  getDesignBotRole,
  getDesignBots,
  setActiveDesignBot,
} from "../../../shared/agent_persona.js";
import { useI18n } from "../../use_i18n.js";
import {
  computeInitialAgentCursorPoint,
  setAgentCursor,
  setAgentFocusNode,
  setBotSelectionAccent,
} from "../../editor/chrome-agent-feedback.js";
import { dispatchToAgent } from "../dispatch_to_agent.js";
import { extractNodeContext } from "../editor_contextual_ai_input.jsx";
import DesignBotAvatar from "./design_bot_avatar.jsx";
import DesignBotCanvasDrop, {
  clientToDocPoint,
  hitTestBotDropTarget,
} from "./design_bot_canvas_drop.jsx";
import { useDockDesignBots } from "./use_active_design_bot.js";
import { CommentLauncherHost } from "../comment_launcher_host.jsx";

const DRAG_THRESHOLD_PX = 6;

/** Compute a doc-space launch point near the bottom-right corner of the viewport. */
function computeDockLaunchPoint(editor, targetPoint) {
  try {
    const w = typeof window !== "undefined" ? window.innerWidth : 1200;
    const h = typeof window !== "undefined" ? window.innerHeight : 800;
    if (typeof editor?.toDocPoint === "function") {
      const pt = editor.toDocPoint(w - 48, h - 48);
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        return pt;
      }
    }
    const vp = editor?.getViewport?.();
    const canvas = editor?.canvas || editor?.getCanvas?.();
    const cw = canvas?.clientWidth || w;
    const ch = canvas?.clientHeight || h;
    if (vp && Number.isFinite(vp.zoom) && vp.zoom > 0) {
      return {
        x: (cw - 48 - (vp.panX || 0)) / vp.zoom,
        y: (ch - 48 - (vp.panY || 0)) / vp.zoom,
      };
    }
  } catch {
    // fallback below
  }
  return { x: targetPoint.x + 260, y: targetPoint.y + 220 };
}

/**
 * Playful bottom-right Design Bot squad dock.
 * - Click (or hover) any Bot to type a prompt directly above it.
 * - Drag any Bot onto the canvas (pointer becomes Bot pointer + avatar) to place it
 *   at a specific spot, or draw a work-area rectangle to define its exact bounds.
 * - Submitting launches the Bot onto the canvas without opening the side panel;
 *   once drawing finishes, the Bot returns to the bottom-right corner.
 */
export default function DesignBotDock({
  activeBot,
  agentGenerating = false,
  onOpenPanel,
  onBotClick = undefined,
  initialHoveredBotId = null,
}) {
  const { t } = useI18n();
  const [dockBots, toggleDockBot] = useDockDesignBots();
  const [hoveredBotId, setHoveredBotId] = useState(initialHoveredBotId);
  const [pinnedPromptBotId, setPinnedPromptBotId] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const [returnedBotId, setReturnedBotId] = useState(null);
  const [canvasSession, setCanvasSession] = useState(null);
  const prevGeneratingRef = useRef(agentGenerating);
  const suppressNextClickRef = useRef(false);
  const leaveTimerRef = useRef(null);
  const dockRef = useRef(null);
  const inputRef = useRef(null);

  const allBots = getDesignBots("menu");
  const pinnedIds = new Set(dockBots.map((b) => b.id));
  const promptBotId = pinnedPromptBotId ?? hoveredBotId;
  const promptBot = dockBots.find((b) => b.id === promptBotId) ?? null;

  const cancelLeaveTimer = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const scheduleCloseHover = () => {
    cancelLeaveTimer();
    if (pinnedPromptBotId || inputFocused || draft.trim()) return;
    leaveTimerRef.current = setTimeout(() => {
      setHoveredBotId(null);
    }, 180);
  };

  useEffect(() => () => cancelLeaveTimer(), []);

  // Celebrate briefly when the Bot returns from drawing on the canvas
  useEffect(() => {
    const wasGenerating = prevGeneratingRef.current;
    prevGeneratingRef.current = agentGenerating;
    if (wasGenerating && !agentGenerating && activeBot?.id) {
      setReturnedBotId(activeBot.id);
      const timer = setTimeout(() => setReturnedBotId(null), 2200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [agentGenerating, activeBot?.id]);

  // Focus input when user clicks a Bot to open its prompt pill
  useEffect(() => {
    if (pinnedPromptBotId) {
      inputRef.current?.focus();
    }
  }, [pinnedPromptBotId]);

  useEffect(() => {
    if (!promptBotId && !pickerOpen) return undefined;
    const onPointerDown = (event) => {
      if (dockRef.current?.contains(event.target)) return;
      setPickerOpen(false);
      setHoveredBotId(null);
      setPinnedPromptBotId(null);
      setInputFocused(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setPickerOpen(false);
      setHoveredBotId(null);
      setPinnedPromptBotId(null);
      setInputFocused(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [promptBotId, pickerOpen]);

  const sendWithBot = (bot, promptText, workArea = null) => {
    const text = String(promptText ?? "").trim();
    if (!text || !bot) return;
    setActiveDesignBot(bot.id);
    const editor = typeof window !== "undefined" ? window.__vooEditor : null;
    const selectedNode =
      canvasSession?.targetNode ?? editor?.getSelected?.() ?? null;
    const baseContext = selectedNode ? extractNodeContext(selectedNode) : null;
    const context = workArea
      ? { ...(baseContext || {}), workArea }
      : baseContext;

    // Launch the Bot onto the canvas immediately (from drop spot or bottom-right dock)
    if (editor) {
      const hasWorkRect =
        workArea &&
        Number.isFinite(workArea.width) &&
        workArea.width > 0 &&
        Number.isFinite(workArea.height) &&
        workArea.height > 0;
      if (hasWorkRect) {
        setAgentFocusNode({
          x: workArea.x,
          y: workArea.y,
          width: workArea.width,
          height: workArea.height,
          bot,
          status: t("agent.canvas.thinking"),
          editor,
          durationMs: 30000,
        });
        setAgentCursor({
          x: workArea.x + workArea.width / 2,
          y: workArea.y + Math.min(workArea.height / 2, 48),
          bot,
          status: t("agent.canvas.thinking"),
          mood: "thinking",
          editor,
          durationMs: 30000,
          travelMs: 120,
        });
      } else if (workArea && Number.isFinite(workArea.x) && Number.isFinite(workArea.y)) {
        setAgentCursor({
          x: workArea.x,
          y: workArea.y,
          bot,
          status: t("agent.canvas.thinking"),
          mood: "thinking",
          editor,
          durationMs: 30000,
          travelMs: 0,
        });
      } else {
        const target = computeInitialAgentCursorPoint(editor);
        const launch = computeDockLaunchPoint(editor, target);
        setAgentCursor({
          x: launch.x,
          y: launch.y,
          bot,
          status: t("agent.canvas.thinking"),
          mood: "thinking",
          editor,
          durationMs: 30000,
          travelMs: 0,
        });
        setAgentCursor({
          x: target.x,
          y: target.y,
          bot,
          status: t("agent.canvas.thinking"),
          mood: "thinking",
          editor,
          durationMs: 30000,
          travelMs: 420,
        });
      }
    }

    // Dispatch headlessly so the Bot draws on canvas without opening the side rail
    dispatchToAgent({ prompt: text, context, autoSend: true, headless: true });
    setDraft("");
    setHoveredBotId(null);
    setPinnedPromptBotId(null);
    setInputFocused(false);
    setPickerOpen(false);
    setCanvasSession(null);
  };

  const handleClickBot = (bot) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    cancelLeaveTimer();
    setActiveDesignBot(bot.id);
    setPickerOpen(false);
    if (onBotClick) {
      setPinnedPromptBotId(null);
      setHoveredBotId(null);
      setInputFocused(false);
      onBotClick(bot);
      return;
    }
    if (pinnedPromptBotId === bot.id) {
      setPinnedPromptBotId(null);
      setHoveredBotId(null);
      setInputFocused(false);
      return;
    }
    setPinnedPromptBotId(bot.id);
    setHoveredBotId(bot.id);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  /** Start dragging a Bot from the dock onto the canvas. */
  const handlePointerDownBot = (bot, event) => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;

    const onMove = (moveEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        dragging = true;
        suppressNextClickRef.current = true;
        setActiveDesignBot(bot.id);
        setHoveredBotId(null);
        setPinnedPromptBotId(null);
        setPickerOpen(false);
      }
      if (dragging) {
        const editor = typeof window !== "undefined" ? window.__vooEditor : null;
        const hoverTarget = hitTestBotDropTarget(
          moveEvent.clientX,
          moveEvent.clientY,
          editor,
        );
        setCanvasSession({
          bot,
          phase: "dragging",
          pointer: { x: moveEvent.clientX, y: moveEvent.clientY },
          hoverTarget,
        });
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancelDrag);
    };

    const onCancelDrag = () => {
      cleanup();
      if (dragging) setCanvasSession(null);
    };

    const onUp = (upEvent) => {
      cleanup();
      if (!dragging) return;
      const dropInsideDock = Boolean(
        dockRef.current?.contains(upEvent.target),
      );
      if (dropInsideDock) {
        setCanvasSession(null);
        return;
      }
      const editor = typeof window !== "undefined" ? window.__vooEditor : null;
      const target = hitTestBotDropTarget(
        upEvent.clientX,
        upEvent.clientY,
        editor,
      );
      if (target?.kind === "node" && target.node) {
        if (typeof editor?.selectExactly === "function") {
          editor.selectExactly([target.node.id]);
        } else {
          editor?.select?.(target.node.id);
        }
        setBotSelectionAccent({
          nodeId: target.node.id,
          color: bot?.bot?.color,
          bot,
          editor,
        });
        setCanvasSession({
          bot,
          phase: "placed",
          pointer: { x: upEvent.clientX, y: upEvent.clientY },
          anchor: { x: upEvent.clientX, y: upEvent.clientY },
          workArea: {
            ...target.docRect,
            nodeId: target.node.id,
            nodeName: target.name,
          },
          targetNode: target.node,
          targetKind: "node",
          screenRect: null,
        });
        return;
      }
      if (target?.kind === "canvas") {
        setCanvasSession({
          bot,
          phase: "placed",
          pointer: { x: upEvent.clientX, y: upEvent.clientY },
          anchor: { x: upEvent.clientX, y: upEvent.clientY },
          workArea: { ...target.docRect, canvasId: target.id },
          targetNode: null,
          targetKind: "canvas",
          screenRect: target.screenRect,
        });
        return;
      }
      const docPt = clientToDocPoint(upEvent.clientX, upEvent.clientY, editor);
      setCanvasSession({
        bot,
        phase: "placed",
        pointer: { x: upEvent.clientX, y: upEvent.clientY },
        anchor: { x: upEvent.clientX, y: upEvent.clientY },
        workArea: { x: docPt.x, y: docPt.y },
        targetNode: null,
        targetKind: null,
        screenRect: null,
      });
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancelDrag);
  };

  const handleStartDrawArea = (bot, startPointer = null) => {
    setActiveDesignBot(bot.id);
    setHoveredBotId(null);
    setPinnedPromptBotId(null);
    setPickerOpen(false);
    setCanvasSession({
      bot,
      phase: "drawing-area",
      pointer:
        startPointer ||
        canvasSession?.anchor ||
        canvasSession?.pointer || {
          x: typeof window !== "undefined" ? window.innerWidth / 2 : 400,
          y: typeof window !== "undefined" ? window.innerHeight / 2 : 300,
        },
    });
  };

  return (
    <>
      <div
        ref={dockRef}
        data-testid="design-bot-dock"
        onMouseEnter={cancelLeaveTimer}
        onMouseLeave={scheduleCloseHover}
        className="absolute bottom-4 right-4 z-[60] flex flex-col items-end gap-2 select-none"
      >
        {/* Compact borderless squad picker matching VOO's floating popovers */}
        {pickerOpen && (
          <div
            data-testid="design-bot-dock-picker"
            role="dialog"
            aria-label={t("agent.bot.dock.manage")}
            className="w-[228px] rounded-2xl bg-neutral-900/95 p-1.5 shadow-pop backdrop-blur-md"
          >
            <div className="flex flex-col gap-0.5">
              {allBots.map((bot) => {
                const pinned = pinnedIds.has(bot.id);
                const onlyOne = pinned && dockBots.length <= 1;
                return (
                  <button
                    key={bot.id}
                    type="button"
                    data-testid={`design-bot-dock-toggle-${bot.id}`}
                    aria-pressed={pinned}
                    disabled={onlyOne}
                    onClick={() => toggleDockBot(bot.id)}
                    className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors ${
                      pinned
                        ? "bg-white/[0.08] text-white"
                        : "text-neutral-300 hover:bg-white/[0.06]"
                    } ${onlyOne ? "cursor-default" : "cursor-pointer"}`}
                  >
                    <DesignBotAvatar bot={bot} size={22} />
                    <span className="text-[11px] font-medium">
                      {bot.bot.codename}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[10px] text-neutral-400">
                      {getDesignBotRole(bot, t)}
                    </span>
                    {pinned && (
                      <Check
                        size={13}
                        strokeWidth={1.75}
                        className="shrink-0 text-neutral-200"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Minimal borderless quick-prompt pill matching VOO's floating quickbar */}
        {promptBot &&
          !pickerOpen &&
          !canvasSession &&
          !(agentGenerating && promptBot.id === activeBot?.id) && (
            <form
              data-testid="design-bot-quick-prompt"
              data-bot-id={promptBot.id}
              onMouseEnter={cancelLeaveTimer}
              onSubmit={(event) => {
                event.preventDefault();
                sendWithBot(promptBot, draft);
              }}
              className="flex h-9 w-[280px] items-center gap-1.5 rounded-full bg-neutral-900/95 pl-3.5 pr-1.5 shadow-pop backdrop-blur-md"
            >
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onFocus={() => setInputFocused(true)}
                onBlur={() => setInputFocused(false)}
                onKeyDown={(event) => event.stopPropagation()}
                data-testid="design-bot-quick-input"
                placeholder={t("agent.bot.dock.quickPlaceholder", {
                  name: promptBot.bot.codename,
                  role: getDesignBotRole(promptBot, t),
                })}
                aria-label={t("agent.bot.dock.quickPlaceholder", {
                  name: promptBot.bot.codename,
                  role: getDesignBotRole(promptBot, t),
                })}
                className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400"
              />
              <button
                type="button"
                data-testid="design-bot-dock-draw-area"
                title={t("agent.bot.canvas.drawArea")}
                aria-label={t("agent.bot.canvas.drawArea")}
                onClick={(event) =>
                  handleStartDrawArea(promptBot, {
                    x: event.clientX,
                    y: event.clientY,
                  })
                }
                className="flex size-6 shrink-0 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
              >
                <Scan size={12} strokeWidth={1.75} />
              </button>
              <button
                type="submit"
                disabled={!draft.trim()}
                data-testid="design-bot-quick-submit"
                aria-label={t("agent.bot.dock.send", {
                  name: promptBot.bot.codename,
                })}
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#E5B2FF] text-black transition-opacity hover:bg-[#eed0ff] disabled:opacity-30"
              >
                <ArrowUp size={12} strokeWidth={2} />
              </button>
            </form>
          )}

        {/* Bottom-right squad lineup */}
        <div className="flex items-center gap-1">
          {dockBots.map((bot, index) => {
            const isOutOnCanvas =
              (agentGenerating && bot.id === activeBot?.id) ||
              canvasSession?.bot?.id === bot.id;
            const isPromptOpen = promptBotId === bot.id && !isOutOnCanvas;
            const justReturned = returnedBotId === bot.id && !isOutOnCanvas;
            return (
              <div
                key={bot.id}
                className="relative flex size-12 items-center justify-center"
              >
                {agentGenerating && bot.id === activeBot?.id ? (
                  <button
                    type="button"
                    data-testid="design-bot-deployed-slot"
                    data-bot-id={bot.id}
                    onClick={() => onOpenPanel?.()}
                    aria-label={`${bot.bot.codename} · ${t("agent.panel.open")}`}
                    title={`${bot.bot.codename} · ${t("agent.panel.open")}`}
                    className="flex size-9 items-center justify-center rounded-full bg-neutral-900/70 shadow-pop backdrop-blur-md transition-transform hover:scale-105"
                  >
                    <span
                      className="size-2.5 rounded-full animate-pulse"
                      style={{ backgroundColor: bot.bot.color }}
                    />
                  </button>
                ) : null}

                <button
                  type="button"
                  onMouseEnter={() => {
                    cancelLeaveTimer();
                    if (!pickerOpen && !isOutOnCanvas) setHoveredBotId(bot.id);
                  }}
                  onPointerDown={(event) => handlePointerDownBot(bot, event)}
                  onClick={() => handleClickBot(bot)}
                  aria-label={`${bot.bot.codename} · ${t("agent.panel.open")}`}
                  title={`${bot.bot.codename} · ${getDesignBotRole(bot, t)}`}
                  data-testid={
                    index === 0
                      ? "design-bot-fab"
                      : `design-bot-dock-item-${bot.id}`
                  }
                  data-bot-id={bot.id}
                  data-deployed={isOutOnCanvas ? "true" : "false"}
                  aria-hidden={isOutOnCanvas || undefined}
                  tabIndex={isOutOnCanvas ? -1 : 0}
                  className={`voo-ai-fab absolute inset-0 flex size-12 cursor-grab items-center justify-center rounded-2xl bg-transparent transition-all duration-300 active:cursor-grabbing ${
                    isOutOnCanvas
                      ? "pointer-events-none -translate-x-8 -translate-y-8 scale-50 opacity-0"
                      : isPromptOpen
                        ? "-translate-y-1.5 scale-110 opacity-100"
                        : "translate-x-0 translate-y-0 scale-100 opacity-100"
                  }`}
                >
                  <span
                    className="voo-ai-fab-icon flex items-center justify-center"
                    style={{ animationDelay: `${index * -0.55}s` }}
                  >
                    <DesignBotAvatar
                      bot={bot}
                      size={44}
                      mood={justReturned ? "happy" : "idle"}
                      animated
                    />
                  </span>
                </button>
              </div>
            );
          })}

          <button
            type="button"
            data-testid="design-bot-dock-add"
            aria-label={t("agent.bot.dock.manage")}
            title={t("agent.bot.dock.manage")}
            aria-expanded={pickerOpen}
            onClick={() => {
              setPickerOpen((prev) => !prev);
              setHoveredBotId(null);
              setPinnedPromptBotId(null);
            }}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900/95 shadow-menu backdrop-blur-2xl outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${
              pickerOpen
                ? "text-white"
                : "text-neutral-300 hover:text-white"
            }`}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
          <CommentLauncherHost />
        </div>
      </div>

      <DesignBotCanvasDrop
        session={canvasSession}
        onStartDrawArea={() =>
          canvasSession?.bot && handleStartDrawArea(canvasSession.bot)
        }
        onCompleteDrawArea={(screenRect, docWorkArea, fallbackAnchor) => {
          setCanvasSession((prev) =>
            prev
              ? {
                  ...prev,
                  phase: "placed",
                  screenRect,
                  anchor: screenRect
                    ? { x: screenRect.x, y: screenRect.y }
                    : fallbackAnchor ?? prev.anchor,
                  workArea: docWorkArea,
                }
              : null,
          );
        }}
        onSubmit={(text) => {
          if (!canvasSession?.bot) return;
          sendWithBot(canvasSession.bot, text, canvasSession.workArea ?? null);
        }}
        onCancel={() => setCanvasSession(null)}
      />
    </>
  );
}

DesignBotDock.propTypes = {
  activeBot: PropTypes.object,
  agentGenerating: PropTypes.bool,
  onOpenPanel: PropTypes.func,
  onBotClick: PropTypes.func,
  initialHoveredBotId: PropTypes.string,
};
