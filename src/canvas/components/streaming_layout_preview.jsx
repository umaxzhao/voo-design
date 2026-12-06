import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { incrementalHtmlToDocument } from "../editor/html_import.js";
import { draw } from "../editor/scene_renderer.js";
import {
  streamingCursorScreenPoint,
  streamingCursorTarget,
} from "../editor/streaming_cursor_target.js";
import DesignBotAvatar from "./agent-panel/design_bot_avatar.jsx";
import { getActiveDesignBot } from "../../shared/agent_persona.js";

const PREVIEW_MAX_EDGE = 2048;
const PREVIEW_INTERVAL_MS = 100;

/** Render the partial layout with the same scene painter used by final layers. */
export default function StreamingLayoutPreview({
  previewHtml,
  width,
  height,
  t,
}) {
  const activeBot = getActiveDesignBot();
  const botColor = activeBot?.bot?.color || "var(--voo-accent-purple, #9B5CFF)";
  const [ready, setReady] = useState(false);
  const canvasRef = useRef(null);
  const canvasWrapRef = useRef(null);
  const cursorRef = useRef(null);
  const scratchRef = useRef(null);
  const latestRef = useRef({ previewHtml, width, height });
  latestRef.current = { previewHtml, width, height };

  useEffect(() => {
    let painted = null;
    let disposed = false;
    let imageRevision = 0;
    const images = new Map();
    const revealed = new Map();
    let revealingUntil = 0;
    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const bitmapOf = (node) => {
      if (!node.src) return null;
      let entry = images.get(node.src);
      if (!entry) {
        const image = new Image();
        entry = { image, loadedAt: null };
        images.set(node.src, entry);
        image.onload = () => {
          if (disposed) return;
          entry.loadedAt = performance.now();
          imageRevision += 1;
        };
        image.src = node.src;
      }
      return entry.loadedAt === null ? null : entry.image;
    };
    let signatures = [];
    const paint = () => {
      const { previewHtml, width, height } = latestRef.current;
      if (
        !previewHtml ||
        (painted?.html === previewHtml &&
          painted.width === width &&
          painted.height === height &&
          painted.revision === imageRevision &&
          !painted.animating)
      )
        return;
      const visible = canvasRef.current;
      if (!visible) return;
      const scratch = scratchRef.current ?? document.createElement("canvas");
      scratchRef.current = scratch;
      try {
        const { doc } = incrementalHtmlToDocument(previewHtml, {
          width,
          height,
        });
        if (!doc.nodes?.length) return;
        // Preserve paint order (parents/backgrounds must precede their children).
        // The tolerant parser exposes each complete streamed element immediately.
        for (const node of doc.nodes) {
          if (node.kind !== "image") continue;
          bitmapOf(node);
          const entry = images.get(node.src);
          if (entry?.loadedAt != null) {
            node.opacity = (node.opacity ?? 1) * (reducedMotion
              ? 1 : Math.min(1, (performance.now() - entry.loadedAt) / 300));
          } else {
            node.kind = "rect";
            node.fill = "#e8e9ed";
          }
        }
        const now = performance.now();
        const newcomers = doc.nodes
          .map((node, index) => ({ node, key: `${index}:${node.kind}:${node.x}:${node.y}` }))
          .filter(({ key }) => !revealed.has(key)).sort((a, b) => a.node.y - b.node.y);
        newcomers.forEach(({ key }, index) => {
          const start = now + (reducedMotion ? 0 : Math.min(index * 35, 350));
          revealed.set(key, start);
          revealingUntil = Math.max(revealingUntil, start + (reducedMotion ? 0 : 180));
        });
        doc.nodes.forEach((node, index) => {
          const start = revealed.get(`${index}:${node.kind}:${node.x}:${node.y}`) ?? now;
          node.opacity = (node.opacity ?? 1) * (reducedMotion
            ? 1 : Math.max(0, Math.min(1, (now - start) / 180)));
        });
        const scale = Math.min(
          1,
          PREVIEW_MAX_EDGE / Math.max(doc.width, doc.height),
        );
        scratch.width = Math.max(1, Math.round(doc.width * scale));
        scratch.height = Math.max(1, Math.round(doc.height * scale));
        const scratchContext = scratch.getContext("2d");
        if (!scratchContext) return;
        draw(scratchContext, {
          artworkOnly: true,
          doc,
          viewport: { panX: 0, panY: 0, zoom: scale },
          dpr: 1,
          selectionRect: null,
          cropRect: null,
          includeRegions: false,
          pageBackground: true,
          bypassAdjustments: true,
          bitmapOf,
          maskOf: () => null,
        });
        visible.width = scratch.width;
        visible.height = scratch.height;
        visible.getContext("2d")?.drawImage(scratch, 0, 0);
        const next = streamingCursorTarget(doc, signatures);
        signatures = next.signatures;
        const wrapper = canvasWrapRef.current;
        const cursor = cursorRef.current;
        if (next.target && wrapper && cursor) {
          const point = streamingCursorScreenPoint({
            target: next.target,
            doc,
            canvas: visible.getBoundingClientRect(),
            wrapper: wrapper.getBoundingClientRect(),
          });
          cursor.style.left = `${point.x}px`;
          cursor.style.top = `${point.y}px`;
          cursor.style.opacity = "1";
        }
        if (doc.nodes.some((node) => node.kind !== "group" && (node.opacity ?? 1) > 0)) {
          setReady(true);
        }
        painted = {
          html: previewHtml, width, height, revision: imageRevision,
          animating: !reducedMotion && (now < revealingUntil || [...images.values()].some(
            (entry) => entry.loadedAt !== null && now - entry.loadedAt < 300,
          )),
        };
      } catch {
        // Partial tags and styles are expected while the model is writing.
        // Keep the last good frame; final parsing reports persistent errors.
      }
    };
    paint();
    const interval = setInterval(paint, PREVIEW_INTERVAL_MS);
    return () => {
      disposed = true;
      clearInterval(interval);
      for (const { image } of images.values()) {
        image.onload = null;
        image.onerror = null;
        image.src = "";
      }
      images.clear();
    };
  }, []);

  return (
    <div
      ref={canvasWrapRef}
      data-testid="streaming-layout-frame-preview"
      className="relative h-full w-full overflow-hidden bg-neutral-900"
    >
      {!ready && (
        <div
          data-testid="streaming-layout-skeleton"
          role="status"
          aria-label={t("agent.panel.busy")}
          className="absolute inset-0 overflow-hidden bg-neutral-950"
        >
          {/* Minimal Google Stitch-style breathing liquid aurora + silky diagonal light sheen */}
          <div className="voo-stitch-blob-mint pointer-events-none absolute -left-1/4 -top-1/4 h-[85%] w-[85%] rounded-full" />
          <div className="voo-stitch-blob-violet pointer-events-none absolute -bottom-1/4 -right-1/4 h-[85%] w-[85%] rounded-full" />
          <div className="voo-stitch-sheen pointer-events-none absolute inset-y-0 left-0 w-1/2" />
          <div className="pointer-events-none absolute inset-0 border border-white/[0.06]" />

          {/* Whisper-quiet centered status capsule */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-neutral-900/75 px-3.5 py-1.5 backdrop-blur-md motion-safe:animate-pulse">
              <DesignBotAvatar bot={activeBot} size={20} mood="thinking" />
              <span className="text-[12px] font-medium tracking-[-0.01em] text-neutral-200">
                {t("agent.authoring.generation")}
              </span>
            </div>
          </div>
        </div>
      )}
      <canvas
        ref={canvasRef}
        data-testid="streaming-layout-preview"
        role="img"
        aria-label={t("node.layout.preview")}
        className={`h-full w-full object-contain ${ready ? "opacity-100" : "opacity-0"}`}
      />
      <div
        ref={cursorRef}
        data-testid="streaming-agent-cursor"
        aria-hidden="true"
        className="pointer-events-none absolute z-30 opacity-0 transition-[left,top,opacity] duration-300 ease-out motion-reduce:transition-none"
      >
        <svg
          width="14"
          height="17"
          viewBox="0 0 14 17"
          fill="none"
          aria-hidden="true"
          className="block"
        >
          <path
            d="M1 1L1 15.5L5.4 11.6L12.4 10.4Z"
            fill={botColor}
            stroke="#111113"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
        <div className="ml-3.5 -mt-1 flex w-max items-center gap-1">
          <DesignBotAvatar bot={activeBot} size={28} mood="thinking" />
          <span className="flex h-[26px] items-center rounded-full bg-neutral-900/95 px-2.5 text-[11px] font-medium text-neutral-100">
            {t("agent.authoring.generation")}
          </span>
        </div>
      </div>
    </div>
  );
}

StreamingLayoutPreview.propTypes = {
  previewHtml: PropTypes.string.isRequired,
  width: PropTypes.number.isRequired,
  height: PropTypes.number.isRequired,
  t: PropTypes.func.isRequired,
};
