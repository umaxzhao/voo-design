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

  const isPortrait = height > width * 1.05;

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
          className="absolute inset-0 overflow-hidden bg-neutral-900"
        >
          {/* Ambient dot-grid + drifting mint/purple aurora + vertical Stitch scan beam */}
          <div className="voo-stitch-grid pointer-events-none absolute inset-0" />
          <div className="voo-stitch-aurora pointer-events-none absolute -inset-12" />
          <div className="voo-stitch-scan pointer-events-none absolute inset-x-0 top-0 h-28" />

          {/* Aspect-aware breathing wireframe ghost blocks */}
          <div className="pointer-events-none absolute inset-0 flex flex-col gap-4 p-6">
            <div className="voo-stitch-block flex h-7 items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.04] px-3">
              <span className="h-2 w-16 rounded-full bg-white/[0.12]" />
              <div className="flex gap-2">
                <span className="h-2 w-8 rounded-full bg-white/[0.08]" />
                <span className="h-2 w-8 rounded-full bg-white/[0.08]" />
              </div>
            </div>
            <div className={`grid flex-1 gap-4 ${isPortrait ? "grid-cols-1" : "grid-cols-12"}`}>
              <div
                className={`voo-stitch-block flex flex-col justify-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] p-5 ${isPortrait ? "" : "col-span-7"}`}
                style={{ animationDelay: "180ms" }}
              >
                <span className="h-2.5 w-20 rounded-full bg-emerald-400/25" />
                <span className="h-5 w-4/5 rounded-md bg-white/[0.10]" />
                <span className="h-5 w-3/5 rounded-md bg-white/[0.08]" />
                <span className="mt-1 h-2.5 w-2/3 rounded-full bg-white/[0.06]" />
                <div className="mt-3 flex gap-2.5">
                  <span className="h-7 w-24 rounded-lg bg-emerald-400/20" />
                  <span className="h-7 w-20 rounded-lg border border-white/[0.08] bg-white/[0.03]" />
                </div>
              </div>
              <div
                className={`voo-stitch-block rounded-xl border border-white/[0.06] bg-white/[0.04] ${isPortrait ? "min-h-[34%]" : "col-span-5"}`}
                style={{ animationDelay: "360ms" }}
              />
            </div>
            <div className={`grid gap-3 ${isPortrait ? "grid-cols-2" : "grid-cols-3"}`}>
              {[0, 1, ...(isPortrait ? [] : [2])].map((idx) => (
                <div
                  key={idx}
                  className="voo-stitch-block flex h-16 flex-col justify-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5"
                  style={{ animationDelay: `${480 + idx * 140}ms` }}
                >
                  <span className="h-2.5 w-1/2 rounded-full bg-white/[0.10]" />
                  <span className="h-2 w-4/5 rounded-full bg-white/[0.06]" />
                </div>
              ))}
            </div>
          </div>

          {/* Centered active Design Bot drafting pill */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex items-center gap-2 rounded-full border border-white/[0.12] bg-neutral-900/95 px-3.5 py-1.5 backdrop-blur-md">
              <DesignBotAvatar bot={activeBot} size={22} mood="thinking" />
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 motion-safe:animate-pulse" />
              <span className="text-[12px] font-medium text-neutral-100">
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
