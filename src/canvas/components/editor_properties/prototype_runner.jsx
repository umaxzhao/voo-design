/**
 * Prototype runner (MVP): plays frame-to-frame interactions in a fullscreen
 * overlay. Frames are rasterised through the existing export pipeline, so the
 * preview is exactly what Present/Export would show; interactions become
 * clickable hotspots on top, positioned in frame-relative percentages.
 *
 * Actions: navigate, back, open overlay, close overlay. Page changes play the
 * declared transition (dissolve / move-*), overlays fade in above the page.
 */

import PropTypes from "prop-types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../use_i18n.js";
import { documentToHtml } from "../../editor/editor_html_export.js";
import {
  frameSubtreeIds,
  hotspotRect,
  interactionsInFrame,
  prototypeFrames,
} from "../../editor/prototype_model.js";
import { IconClose, IconChevronLeft, IconRefresh } from "../../icons.jsx";
import EditorTooltip from "../editor_tooltip.jsx";

const BAR_CLASS = "flex items-center gap-2 px-3 py-2";
const OVERLAY_WIDTH = 0.62;

function frameImage(engine, doc, frameId, resolveCanvas) {
  if (!frameId || !engine?.exportSelectionPng) return null;
  const ids = frameSubtreeIds(doc, frameId);
  try {
    const result = engine.exportSelectionPng(ids, {
      scale: 1,
      transparent: false,
      resolveCanvas,
    });
    return typeof result === "string" ? result : result?.dataUrl ?? null;
  } catch (error) {
    // A broken reference must not unmount the editor or discard active edits.
    console.warn("Frame preview unavailable", frameId, error);
    return null;
  }
}

/**
 * Live HTML for a frame: CSS animations run, muted videos autoplay and canvas
 * instances resolve to their source documents. Null falls back to the raster.
 */
function frameHtml(engine, doc, frameId, resolveCanvas) {
  if (!frameId) return null;
  try {
    const ids = frameSubtreeIds(doc, frameId);
    const fontFaces = [];
    if (typeof document !== "undefined") {
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.type === 5) fontFaces.push(rule.cssText);
          }
        } catch {
          // Cross-origin stylesheets cannot be read; their fonts are not ours.
        }
      }
    }
    const html = documentToHtml(doc, {
      selectedIds: ids,
      imageSourceOf: (node) => engine?.getNodeBitmap?.(node)?.src ?? node.src,
      imageSizeOf: (node) => {
        const bitmap = engine?.getNodeBitmap?.(node);
        const width = bitmap?.naturalWidth || bitmap?.width;
        const height = bitmap?.naturalHeight || bitmap?.height;
        return width > 0 && height > 0 ? { width, height } : null;
      },
      videoSourceOf: (node) => node.src,
      resolveCanvas,
      scope: `preview-${String(frameId).replace(/[^a-z\d-]/gi, "")}`,
    });
    return `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaces.join("\n")}html,body{margin:0;padding:0;background:transparent;overflow:hidden}video{display:block}</style></head><body>${html}</body></html>`;
  } catch {
    return null;
  }
}

/** Fit a frame into the preview area; small frames grow to use the space. */
export function frameDisplayScale(frame, viewport) {
  const maxWidth = Math.max(320, viewport.width * 0.92);
  const maxHeight = Math.max(240, viewport.height * 0.8);
  return Math.min(
    maxWidth / Math.max(1, frame.width),
    maxHeight / Math.max(1, frame.height),
  );
}

function enterTransform(transition) {
  switch (transition) {
    case "move-left":
      return "translateX(8%)";
    case "move-right":
      return "translateX(-8%)";
    case "move-up":
      return "translateY(8%)";
    case "move-down":
      return "translateY(-8%)";
    default:
      return "none";
  }
}

// Only self-contained source in an explicitly opened preview gets script execution.
// Keep it on an opaque origin with no editor storage, forms, popups or network APIs.
function interactivePage(source) {
  return `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'">
    <style>html,body{scrollbar-width:none}::-webkit-scrollbar{display:none}</style>
    <script>addEventListener('keydown',e=>{if(e.key==='Escape')parent.postMessage('voo:preview-escape','*')})</script>
    ${source}`;
}

function FrameSurface({ preview, name, style, emptyLabel, onExit }) {
  const surface = useRef(null);
  useEffect(() => {
    if (!preview?.interactive || !onExit) return undefined;
    const escape = (event) => {
      if (event.source === surface.current?.contentWindow && event.data === "voo:preview-escape") onExit();
    };
    window.addEventListener("message", escape);
    return () => window.removeEventListener("message", escape);
  }, [preview, onExit]);
  if (preview?.html) {
    return (
      <iframe
        ref={surface}
        title={name || ""}
        srcDoc={preview.html}
        sandbox={preview.interactive ? "allow-scripts" : "allow-same-origin"}
        referrerPolicy="no-referrer"
        allow="autoplay"
        className={`block h-full w-full border-0 bg-transparent ${preview.interactive ? "" : "pointer-events-none"}`}
        style={style}
      />
    );
  }
  if (preview?.image) {
    return (
      <img
        src={preview.image}
        alt={name || ""}
        className="h-full w-full select-none object-contain"
        draggable={false}
        style={style}
      />
    );
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-neutral-900 text-[11px] font-mono text-neutral-400">
      {emptyLabel}
    </div>
  );
}

FrameSurface.propTypes = {
  onExit: PropTypes.func,
  preview: PropTypes.object,
  name: PropTypes.string,
  style: PropTypes.object,
  emptyLabel: PropTypes.string,
};

function Hotspots({ doc, frameId, onAction }) {
  const { t } = useI18n();
  const interactions = interactionsInFrame(doc, frameId)
    .map((interaction) => ({ interaction, rect: hotspotRect(doc, interaction) }))
    .filter((entry) => entry.rect && entry.rect.width > 0 && entry.rect.height > 0);
  // Frame-level hotspots sit below layer hotspots so a child can win the click.
  interactions.sort((a, b) => {
    const aFrame = a.interaction.sourceId === frameId ? 1 : 0;
    const bFrame = b.interaction.sourceId === frameId ? 1 : 0;
    return aFrame - bFrame;
  });
  return interactions.map(({ interaction, rect }) => (
    <EditorTooltip title={t(
        interaction.action === "back"
          ? "editor.prototype.runner.back"
          : "editor.prototype.runner.go",
      )} key={interaction.id}>
  <button
        key={interaction.id}
        type="button"
        onClick={() => onAction(interaction)}
        title={t(
          interaction.action === "back"
            ? "editor.prototype.runner.back"
            : "editor.prototype.runner.go",
        )}
        aria-label={t("editor.prototype.runner.hotspot")}
        className="absolute cursor-pointer rounded-lg bg-transparent transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a7ffd4]"
        style={{
          left: `${rect.x * 100}%`,
          top: `${rect.y * 100}%`,
          width: `${rect.width * 100}%`,
          height: `${rect.height * 100}%`,
        }}
      />
    </EditorTooltip>
  ));
}

Hotspots.propTypes = {
  doc: PropTypes.object.isRequired,
  frameId: PropTypes.string.isRequired,
  onAction: PropTypes.func.isRequired,
};

export default function PrototypeRunner({ doc, engine, startFrameId, onClose, inline = false, resolveCanvas = null }) {
  const { t } = useI18n();
  const frames = useMemo(() => prototypeFrames(doc), [doc]);
  const initial =
    (startFrameId && frames.some((frame) => frame.id === startFrameId)
      ? startFrameId
      : null) ??
    doc?.prototype?.startFrameId ??
    frames[0]?.id ??
    null;
  const [currentId, setCurrentId] = useState(initial);
  const [history, setHistory] = useState([]);
  const [overlays, setOverlays] = useState([]);
  const [transition, setTransition] = useState(null);
  const [transitionKey, setTransitionKey] = useState(0);
  const [entering, setEntering] = useState(false);
  const containerRef = useRef(null);
  const [viewport, setViewport] = useState(() => ({
    width: globalThis.window?.innerWidth ?? 1280,
    height: globalThis.window?.innerHeight ?? 800,
  }));
  const rafRef = useRef(0);

  useEffect(() => {
    const measure = () => {
      const element = containerRef.current;
      if (inline && element) {
        setViewport({ width: element.clientWidth, height: element.clientHeight });
      } else {
        setViewport({ width: window.innerWidth, height: window.innerHeight });
      }
    };
    measure();
    const element = inline ? containerRef.current : null;
    const observer =
      element && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    if (element) observer?.observe(element);
    window.addEventListener?.("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener?.("resize", measure);
    };
  }, [inline]);

  const frame = frames.find((entry) => entry.id === currentId) ?? null;
  const previews = useMemo(() => {
    const map = new Map();
    for (const id of [currentId, ...overlays.map((overlay) => overlay.frameId)]) {
      if (!id || map.has(id)) continue;
      const source = id === currentId && doc.nodes.find(node => node.id === id)?.previewHtml;
      if (typeof source === "string" && source.trim()) {
        map.set(id, { html: interactivePage(source), interactive: true });
        continue;
      }
      const html = frameHtml(engine, doc, id, resolveCanvas);
      map.set(id, { html, image: html ? null : frameImage(engine, doc, id, resolveCanvas) });
    }
    return map;
  }, [currentId, doc, engine, overlays, resolveCanvas]);

  const goBack = useCallback(() => {
    setHistory((stack) => {
      if (stack.length === 0) return stack;
      const next = [...stack];
      setCurrentId(next.pop());
      setTransition({ transition: "instant", duration: 0, easing: "ease-out" });
      setTransitionKey((key) => key + 1);
      return next;
    });
  }, []);

  const act = useCallback(
    (interaction) => {
      if (interaction.action === "back") {
        goBack();
        return;
      }
      if (interaction.action === "closeOverlay") {
        setOverlays((stack) => stack.slice(0, -1));
        return;
      }
      if (interaction.action === "openLink") {
        const url = typeof interaction.url === "string" ? interaction.url.trim() : "";
        if (url) window.open?.(url, "_blank", "noopener,noreferrer");
        return;
      }
      if (!interaction.targetId) return;
      if (interaction.action === "overlay") {
        setOverlays((stack) => [...stack, { frameId: interaction.targetId }]);
        return;
      }
      setHistory((stack) => [...stack, currentId]);
      setTransition({
        transition: interaction.transition ?? "instant",
        duration: interaction.duration ?? 300,
        easing: interaction.easing ?? "ease-out",
      });
      setCurrentId(interaction.targetId);
      setTransitionKey((key) => key + 1);
    },
    [currentId, goBack],
  );

  // Play the transition for the incoming page (enter from opacity/offset).
  useEffect(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (!transition || transition.transition === "instant") {
      setEntering(false);
      return undefined;
    }
    setEntering(true);
    rafRef.current = requestAnimationFrame(() => setEntering(false));
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [transition, transitionKey]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (overlays.length) setOverlays((stack) => stack.slice(0, -1));
        else onClose?.();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goBack();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [goBack, onClose, overlays.length]);

  if (!frame) return null;

  // Preserve device-frame fitting. Desktop-width long pages scroll at reading size.
  const interactive = previews.get(currentId)?.interactive;
  const scrollPage = !interactive && frame.width >= 768 && frame.height > frame.width;
  const scale = interactive ? 1 : scrollPage
    ? Math.min(1, viewport.width * 0.92 / frame.width)
    : frameDisplayScale(frame, viewport);
  const displayWidth = interactive ? Math.min(frame.width, viewport.width) : Math.round(frame.width * scale);
  const displayHeight = interactive ? Math.min(frame.height, Math.max(1, viewport.height - 80)) : Math.round(frame.height * scale);
  const duration = transition?.duration ?? 0;
  const pageStyle =
    transition && transition.transition !== "instant"
      ? {
          opacity: entering ? 0 : 1,
          transform: entering ? enterTransform(transition.transition) : "none",
          transition: entering
            ? "none"
            : `opacity ${duration}ms ${transition.easing}, transform ${duration}ms ${transition.easing}`,
        }
      : undefined;

  const runner = (
    <div
      ref={containerRef}
      data-testid="frame-preview"
      className={`${inline ? "absolute inset-0 z-[80]" : "fixed inset-0 z-[9999]"} flex flex-col bg-neutral-950`}
    >
      <div className="flex items-center justify-between text-neutral-200">
        <div className={BAR_CLASS}>
          <span className="text-[11px] font-mono uppercase tracking-wide text-neutral-400">
            {t("editor.prototype.runner.title")}
          </span>
          <span className="text-[11px] font-mono text-neutral-100">
            {frame.name || t("editor.prototype.runner.frame")}
          </span>
          {overlays.length ? (
            <span className="text-[10px] font-mono text-neutral-400">
              +{overlays.length} overlay
            </span>
          ) : null}
          {history.length ? (
            <button
              type="button"
              onClick={goBack}
              className="flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-mono text-neutral-300 hover:bg-white/10"
            >
              <IconChevronLeft size={12} />
              {t("editor.prototype.runner.back")}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setHistory([]);
              setOverlays([]);
              setCurrentId(initial);
            }}
            className="flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-mono text-neutral-300 hover:bg-white/10"
          >
            <IconRefresh size={12} />
            {t("editor.prototype.runner.restart")}
          </button>
        </div>
        <button
          type="button"
          aria-label={t("editor.prototype.runner.close")}
          onClick={onClose}
          className="mr-3 flex h-8 w-8 items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10 hover:text-white"
        >
          <IconClose size={14} />
        </button>
      </div>
      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        <div
          key={currentId}
          className={scrollPage
            ? "no-scrollbar relative max-h-full shrink-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-md"
            : "relative shrink-0 overflow-hidden rounded-md"}
          style={{ width: displayWidth, height: displayHeight }}
        >
          <div className="relative overflow-hidden" style={{ width: displayWidth, height: displayHeight }}>
            <div
              className="relative"
              style={{
                width: interactive ? displayWidth : frame.width,
                height: interactive ? displayHeight : frame.height,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
              }}
            >
              <FrameSurface
                key={`${currentId}-${transitionKey}`}
                preview={previews.get(currentId)}
                onExit={onClose}
                name={frame.name}
                style={pageStyle}
                emptyLabel={t("editor.prototype.runner.empty")}
              />
              <Hotspots doc={doc} frameId={currentId} onAction={act} />
            </div>
          </div>
        </div>

        {overlays.map((overlay, index) => {
          const overlayFrame = frames.find((entry) => entry.id === overlay.frameId);
          if (!overlayFrame) return null;
          const overlayWidth = Math.round(displayWidth * OVERLAY_WIDTH);
          const overlayHeight = Math.round(
            (overlayFrame.height / Math.max(1, overlayFrame.width)) * overlayWidth,
          );
          const overlayScale = overlayWidth / Math.max(1, overlayFrame.width);
          return (
            <div
              key={`${overlay.frameId}-${index}`}
              className="absolute inset-0 z-10 flex items-center justify-center bg-black/40"
              onClick={() => setOverlays((stack) => stack.slice(0, -1))}
            >
              <div
                role="dialog"
                aria-label={overlayFrame.name || t("editor.prototype.action.overlay")}
                className="relative shrink-0 overflow-hidden rounded-lg"
                style={{ width: overlayWidth, height: overlayHeight }}
                onClick={(event) => event.stopPropagation()}
              >
                <div
                  className="relative"
                  style={{
                    width: overlayFrame.width,
                    height: overlayFrame.height,
                    transform: `scale(${overlayScale})`,
                    transformOrigin: "top left",
                  }}
                >
                  {previews.get(overlay.frameId) ? (
                    <FrameSurface
                      preview={previews.get(overlay.frameId)}
                      name={overlayFrame.name}
                      emptyLabel={t("editor.prototype.runner.empty")}
                    />
                  ) : null}
                  <Hotspots doc={doc} frameId={overlay.frameId} onAction={act} />
                </div>
                <button
                  type="button"
                  aria-label={t("editor.prototype.action.closeOverlay")}
                  onClick={() => setOverlays((stack) => stack.slice(0, -1))}
                  className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-lg bg-black/40 text-neutral-200 hover:bg-black/70"
                >
                  <IconClose size={12} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-center py-2 text-[10px] font-mono text-neutral-500">
        {t("editor.prototype.runner.hint")}
      </div>
    </div>
  );
  return inline ? runner : createPortal(runner, document.body);
}

PrototypeRunner.propTypes = {
  doc: PropTypes.object.isRequired,
  engine: PropTypes.object,
  startFrameId: PropTypes.string,
  onClose: PropTypes.func,
  inline: PropTypes.bool,
  resolveCanvas: PropTypes.func,
};
