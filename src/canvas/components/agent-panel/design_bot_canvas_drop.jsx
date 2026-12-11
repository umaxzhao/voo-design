import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { createPortal } from "react-dom";
import { ArrowUp, Scan, X } from "lucide-react";
import { useI18n } from "../../use_i18n.js";
import DesignBotAvatar from "./design_bot_avatar.jsx";
import EditorTooltip from "../editor_tooltip.jsx";

/** Convert viewport client coordinates to canvas document coordinates. */
export function clientToDocPoint(clientX, clientY, editor) {
  try {
    if (typeof editor?.toDocPoint === "function") {
      const pt = editor.toDocPoint(clientX, clientY);
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        return { x: pt.x, y: pt.y };
      }
    }
    const canvasEl =
      editor?.canvas ||
      editor?.getCanvas?.() ||
      (typeof document !== "undefined"
        ? document.querySelector(".canvas-stage canvas") ||
          document.querySelector("canvas")
        : null);
    const rect = canvasEl?.getBoundingClientRect?.();
    const vp = editor?.getViewport?.();
    if (rect && vp && Number.isFinite(vp.zoom) && vp.zoom > 0) {
      return {
        x: Math.round((clientX - rect.left - (vp.panX || 0)) / vp.zoom),
        y: Math.round((clientY - rect.top - (vp.panY || 0)) / vp.zoom),
      };
    }
  } catch {
    // fallback below
  }
  return { x: Math.round(clientX), y: Math.round(clientY) };
}

/** Convert a document-space rectangle to viewport screen coordinates. */
export function docRectToScreenRect(docRect, editor) {
  if (!docRect) return null;
  const dx = docRect.x || 0;
  const dy = docRect.y || 0;
  const dw = docRect.width || 0;
  const dh = docRect.height || 0;
  try {
    if (typeof editor?.toScreenPoint === "function") {
      const topLeft = editor.toScreenPoint(dx, dy);
      const bottomRight = editor.toScreenPoint(dx + dw, dy + dh);
      if (
        topLeft &&
        bottomRight &&
        Number.isFinite(topLeft.x) &&
        Number.isFinite(topLeft.y) &&
        Number.isFinite(bottomRight.x) &&
        Number.isFinite(bottomRight.y)
      ) {
        return {
          x: topLeft.x,
          y: topLeft.y,
          width: Math.max(1, bottomRight.x - topLeft.x),
          height: Math.max(1, bottomRight.y - topLeft.y),
        };
      }
    }
    if (typeof editor?.toDocPoint === "function") {
      const originDoc = editor.toDocPoint(0, 0);
      const sampleDoc = editor.toDocPoint(100, 100);
      const spanX = sampleDoc.x - originDoc.x;
      const spanY = sampleDoc.y - originDoc.y;
      if (
        Number.isFinite(spanX) &&
        Number.isFinite(spanY) &&
        Math.abs(spanX) > 1e-6 &&
        Math.abs(spanY) > 1e-6
      ) {
        const scaleX = 100 / spanX;
        const scaleY = 100 / spanY;
        return {
          x: (dx - originDoc.x) * scaleX,
          y: (dy - originDoc.y) * scaleY,
          width: Math.max(1, dw * scaleX),
          height: Math.max(1, dh * scaleY),
        };
      }
    }
    const canvasEl =
      editor?.canvas ||
      editor?.getCanvas?.() ||
      (typeof document !== "undefined"
        ? document.querySelector(".canvas-stage canvas") ||
          document.querySelector("canvas")
        : null);
    const rect = canvasEl?.getBoundingClientRect?.();
    const vp = editor?.getViewport?.();
    if (rect && vp && Number.isFinite(vp.zoom) && vp.zoom > 0) {
      return {
        x: rect.left + (vp.panX || 0) + dx * vp.zoom,
        y: rect.top + (vp.panY || 0) + dy * vp.zoom,
        width: Math.max(1, dw * vp.zoom),
        height: Math.max(1, dh * vp.zoom),
      };
    }
  } catch {
    // fallback null
  }
  return null;
}

/** Hit-test the Frame, object, or page canvas directly under the dragged Bot cursor. */
export function hitTestBotDropTarget(clientX, clientY, editor) {
  if (!editor) return null;
  const docPt = clientToDocPoint(clientX, clientY, editor);
  const hit = editor?.nodeAtPoint?.(docPt) ?? null;
  if (hit && Number.isFinite(hit.width) && Number.isFinite(hit.height)) {
    const docRect = {
      x: hit.x || 0,
      y: hit.y || 0,
      width: Math.max(1, hit.width || 1),
      height: Math.max(1, hit.height || 1),
    };
    const isFrame = Boolean(hit.isFrame || hit.frame || hit.kind === "frame");
    return {
      kind: "node",
      id: hit.id,
      node: hit,
      name: hit.name || (isFrame ? "Frame" : hit.kind || "Layer"),
      docRect,
      screenRect: docRectToScreenRect(docRect, editor),
    };
  }
  const doc = editor?.getDocument?.() ?? editor?.getDoc?.() ?? null;
  if (
    doc &&
    !doc.isCanvasRoot &&
    Number.isFinite(doc.width) &&
    Number.isFinite(doc.height) &&
    docPt.x >= 0 &&
    docPt.y >= 0 &&
    docPt.x <= doc.width &&
    docPt.y <= doc.height
  ) {
    const docRect = { x: 0, y: 0, width: doc.width, height: doc.height };
    return {
      kind: "canvas",
      id: doc.canvasId || "canvas",
      node: null,
      name: doc.name || "Canvas",
      docRect,
      screenRect: docRectToScreenRect(docRect, editor),
    };
  }
  return null;
}

/** Convert a viewport screen rectangle to a document-space workArea rectangle. */
export function screenRectToDocWorkArea(screenRect, editor) {
  const topLeft = clientToDocPoint(screenRect.x, screenRect.y, editor);
  const bottomRight = clientToDocPoint(
    screenRect.x + screenRect.width,
    screenRect.y + screenRect.height,
    editor,
  );
  return {
    x: Math.min(topLeft.x, bottomRight.x),
    y: Math.min(topLeft.y, bottomRight.y),
    width: Math.max(1, Math.abs(bottomRight.x - topLeft.x)),
    height: Math.max(1, Math.abs(bottomRight.y - topLeft.y)),
  };
}

/** Custom pointer cursor: colored pointer arrow + live Design Bot avatar + hint pill. */
function BotPointerCursor({ bot, x, y, hint }) {
  const color = bot?.bot?.color || "#E5B2FF";
  return (
    <div
      data-testid="design-bot-drag-cursor"
      className="pointer-events-none fixed left-0 top-0 z-[110] select-none"
      style={{ transform: `translate3d(${x}px, ${y}px, 0)` }}
    >
      {/* Pointer arrow in the Bot's signature color */}
      <svg
        width="16"
        height="20"
        viewBox="0 0 16 20"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M1 1L1 15.8L5.1 12.2L8.6 18.6L11.4 17.1L7.9 10.7L13.5 9.6L1 1Z"
          fill={color}
          stroke="#141416"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>

      {/* Carried Bot avatar + compact status pill */}
      <div className="ml-3.5 -mt-1.5 flex items-center gap-1.5 rounded-full bg-neutral-900/95 pl-1 pr-2.5 py-1 shadow-pop backdrop-blur-md">
        <DesignBotAvatar bot={bot} size={22} mood="working" animated />
        <span className="text-[11px] font-medium text-neutral-100">
          {bot?.bot?.codename || "Voo"}
        </span>
        {hint ? (
          <span className="text-[10px] text-neutral-400">· {hint}</span>
        ) : null}
      </div>
    </div>
  );
}

BotPointerCursor.propTypes = {
  bot: PropTypes.object.isRequired,
  x: PropTypes.number.isRequired,
  y: PropTypes.number.isRequired,
  hint: PropTypes.string,
};

/**
 * Full-viewport overlay for dragging a Design Bot onto the canvas,
 * drawing its working area rectangle, and typing a prompt right at the spot.
 */
export default function DesignBotCanvasDrop({
  session,
  onStartDrawArea,
  onCompleteDrawArea,
  onSubmit,
  onCancel,
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const [pointer, setPointer] = useState(
    () => session?.pointer ?? { x: 0, y: 0 },
  );
  const [drawStart, setDrawStart] = useState(null);
  const [drawCurrent, setDrawCurrent] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (session?.pointer) {
      setPointer(session.pointer);
    }
  }, [session?.pointer?.x, session?.pointer?.y]);

  useEffect(() => {
    if (session?.phase === "placed") {
      setDraft("");
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [session?.phase, session?.anchor?.x, session?.anchor?.y]);

  useEffect(() => {
    if (!session) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [session, onCancel]);

  if (!session || typeof document === "undefined") return null;

  const { bot, phase } = session;
  const accent = bot?.bot?.color || "#E5B2FF";

  // Phase 1: Actively dragging Bot from bottom-right dock
  if (phase === "dragging") {
    const hoverTarget = session.hoverTarget ?? null;
    const hoverRect = hoverTarget?.screenRect ?? null;
    const dragHint = hoverTarget?.name
      ? t("agent.bot.canvas.dropSelectHint", { name: hoverTarget.name })
      : t("agent.bot.canvas.dropHint");
    return createPortal(
      <div
        data-testid="design-bot-drag-overlay"
        className="fixed inset-0 z-[105] cursor-none select-none"
      >
        {hoverRect ? (
          <div
            data-testid="design-bot-hover-target"
            className="pointer-events-none fixed border-2"
            style={{
              left: hoverRect.x,
              top: hoverRect.y,
              width: hoverRect.width,
              height: hoverRect.height,
              borderColor: accent,
              backgroundColor: `${accent}12`,
            }}
          >
            <span
              className="absolute -top-5 left-0 whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium text-black"
              style={{ backgroundColor: accent }}
            >
              {hoverTarget.name}
            </span>
          </div>
        ) : null}
        <BotPointerCursor
          bot={bot}
          x={pointer.x}
          y={pointer.y}
          hint={dragHint}
        />
      </div>,
      document.body,
    );
  }

  // Phase 2: Drawing a work-area rectangle on the canvas with the Bot pointer
  if (phase === "drawing-area") {
    const liveRect =
      drawStart && drawCurrent
        ? {
            x: Math.min(drawStart.x, drawCurrent.x),
            y: Math.min(drawStart.y, drawCurrent.y),
            width: Math.abs(drawCurrent.x - drawStart.x),
            height: Math.abs(drawCurrent.y - drawStart.y),
          }
        : null;
    const editor = typeof window !== "undefined" ? window.__vooEditor : null;
    const liveDocRect =
      liveRect && liveRect.width > 4 && liveRect.height > 4
        ? screenRectToDocWorkArea(liveRect, editor)
        : null;

    return createPortal(
      <div
        data-testid="design-bot-draw-area-overlay"
        className="fixed inset-0 z-[105] cursor-none select-none"
        onPointerMove={(event) => {
          const next = { x: event.clientX, y: event.clientY };
          setPointer(next);
          if (drawStart) setDrawCurrent(next);
        }}
        onPointerDown={(event) => {
          event.preventDefault();
          const start = { x: event.clientX, y: event.clientY };
          setPointer(start);
          setDrawStart(start);
          setDrawCurrent(start);
        }}
        onPointerUp={(event) => {
          if (!drawStart) return;
          const end = { x: event.clientX, y: event.clientY };
          const screenRect = {
            x: Math.min(drawStart.x, end.x),
            y: Math.min(drawStart.y, end.y),
            width: Math.abs(end.x - drawStart.x),
            height: Math.abs(end.y - drawStart.y),
          };
          setDrawStart(null);
          setDrawCurrent(null);
          if (screenRect.width >= 20 && screenRect.height >= 20) {
            onCompleteDrawArea?.(
              screenRect,
              screenRectToDocWorkArea(screenRect, editor),
            );
          } else {
            // Treated as placing at a single point
            onCompleteDrawArea?.(null, clientToDocPoint(end.x, end.y, editor), end);
          }
        }}
      >
        {liveRect && liveRect.width > 4 && liveRect.height > 4 ? (
          <div
            data-testid="design-bot-work-area-box"
            className="pointer-events-none fixed rounded-xl border-2 border-dashed"
            style={{
              left: liveRect.x,
              top: liveRect.y,
              width: liveRect.width,
              height: liveRect.height,
              borderColor: accent,
              backgroundColor: `${accent}18`,
            }}
          >
            {liveDocRect ? (
              <span
                className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium text-black"
                style={{ backgroundColor: accent }}
              >
                {liveDocRect.width} × {liveDocRect.height}
              </span>
            ) : null}
          </div>
        ) : null}

        <BotPointerCursor
          bot={bot}
          x={pointer.x}
          y={pointer.y}
          hint={t("agent.bot.canvas.drawAreaHint")}
        />
      </div>,
      document.body,
    );
  }

  // Phase 3: Placed on canvas (either at a point or with a defined work area)
  const screenRect = session.screenRect ?? null;
  const anchor = screenRect
    ? { x: screenRect.x, y: screenRect.y }
    : session.anchor ?? { x: 240, y: 240 };

  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const pillW = 308;
  const pillLeft = Math.max(12, Math.min(anchor.x + 16, vw - pillW - 12));
  const pillTop = Math.max(12, Math.min(anchor.y + 8, vh - 64));
  const hasArea = Boolean(
    session.workArea?.width > 0 && session.workArea?.height > 0,
  );

  return createPortal(
    <div
      data-testid="design-bot-placed-overlay"
      className="fixed inset-0 z-[105] select-none"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel?.();
        }
      }}
    >
      {/* Glowing work-area rectangle if drawn */}
      {screenRect ? (
        <div
          data-testid="design-bot-work-area-box"
          className="pointer-events-none fixed rounded-xl border-2 border-dashed"
          style={{
            left: screenRect.x,
            top: screenRect.y,
            width: screenRect.width,
            height: screenRect.height,
            borderColor: accent,
            backgroundColor: `${accent}14`,
          }}
        >
          {hasArea ? (
            <span
              className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium text-black"
              style={{ backgroundColor: accent }}
            >
              {Math.round(session.workArea.width)} ×{" "}
              {Math.round(session.workArea.height)}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Bot pointer pin anchored at the drop / work-area corner */}
      <div
        className="pointer-events-none fixed left-0 top-0"
        style={{
          transform: `translate3d(${anchor.x - 16}px, ${anchor.y - 16}px, 0)`,
        }}
      >
        <DesignBotAvatar bot={bot} size={32} mood="idle" animated />
      </div>

      {/* Floating borderless prompt pill right beside the placed Bot */}
      <form
        data-testid="design-bot-canvas-prompt"
        style={{ left: pillLeft, top: pillTop, width: pillW }}
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          if (!text) return;
          onSubmit?.(text);
        }}
        className="fixed flex h-10 items-center gap-1.5 rounded-full bg-neutral-900/95 pl-3 pr-1.5 shadow-pop backdrop-blur-md"
      >
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
          data-testid="design-bot-canvas-input"
          placeholder={t(
            hasArea
              ? "agent.bot.canvas.areaPlaceholder"
              : "agent.bot.canvas.herePlaceholder",
            { name: bot?.bot?.codename || "Voo" },
          )}
          aria-label={t(
            hasArea
              ? "agent.bot.canvas.areaPlaceholder"
              : "agent.bot.canvas.herePlaceholder",
            { name: bot?.bot?.codename || "Voo" },
          )}
          className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-400"
        />

        <EditorTooltip title={t("agent.bot.canvas.drawArea")} className="shrink-0">

          <button
            type="button"
            data-testid="design-bot-draw-area-btn"
            title={t("agent.bot.canvas.drawArea")}
            aria-label={t("agent.bot.canvas.drawArea")}
            onClick={() => onStartDrawArea?.()}
            className={`flex size-7 shrink-0 items-center justify-center rounded-full transition-colors ${
              hasArea
                ? "bg-white/[0.14] text-neutral-100"
                : "text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-100"
            }`}
          >
            <Scan size={13} strokeWidth={1.75} />
          </button>
        </EditorTooltip>

        <button
          type="submit"
          disabled={!draft.trim()}
          data-testid="design-bot-canvas-submit"
          aria-label={t("agent.bot.dock.send", {
            name: bot?.bot?.codename || "Voo",
          })}
          style={{ backgroundColor: accent }}
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-black transition-opacity hover:opacity-90 disabled:opacity-30"
        >
          <ArrowUp size={13} strokeWidth={2} />
        </button>

        <button
          type="button"
          onClick={() => onCancel?.()}
          aria-label={t("common.close")}
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-neutral-100"
        >
          <X size={12} strokeWidth={1.75} />
        </button>
      </form>
    </div>,
    document.body,
  );
}

DesignBotCanvasDrop.propTypes = {
  session: PropTypes.object,
  onStartDrawArea: PropTypes.func,
  onCompleteDrawArea: PropTypes.func,
  onSubmit: PropTypes.func,
  onCancel: PropTypes.func,
};
