import PropTypes from "prop-types";
import { useCallback, useEffect, useRef, useState } from "react";
import { Rotate3d, RotateCcw, Check } from "lucide-react";
import { docToScreenRect } from "../editor/scene_renderer.js";
import { useI18n } from "../use_i18n.js";
import EditorTooltip from "./editor_tooltip.jsx";

const DEFAULT_CAMERA = Object.freeze({
  azimuth: 32,
  elevation: 18,
  distance: 2.7,
  fov: 40,
});

const ORBIT_SENSITIVITY = 0.65;

/** Pure 3D orbit math: maps pointer drag delta (px) to updated camera angles. */
export function applyOrbitDragDelta(camera, dx, dy) {
  const base = camera ?? DEFAULT_CAMERA;
  const rawAz = (Number(base.azimuth) || 0) + dx * ORBIT_SENSITIVITY;
  const azimuth = Math.round((((rawAz + 180) % 360) + 360) % 360 - 180);
  const rawEl = (Number(base.elevation) || 0) + dy * ORBIT_SENSITIVITY;
  const elevation = Math.round(Math.max(-85, Math.min(85, rawEl)));
  return {
    ...DEFAULT_CAMERA,
    ...base,
    azimuth,
    elevation,
  };
}

/** Pure zoom math: maps wheel deltaY to clamped camera distance. */
export function applyOrbitZoomDelta(camera, deltaY) {
  const base = camera ?? DEFAULT_CAMERA;
  const current = Number(base.distance) || DEFAULT_CAMERA.distance;
  const next = Number(Math.max(1.2, Math.min(8, current * (1 + deltaY * 0.0012))).toFixed(2));
  return {
    ...DEFAULT_CAMERA,
    ...base,
    distance: next,
  };
}

/**
 * Direct on-canvas 3D free-rotation overlay for a selected `model3d` layer.
 * - Drag the compact orbit pill at the bottom of the model to freely rotate in 3D at any time.
 * - Click "Rotate 3D" in the contextual taskbar (or double-click the orbit pill) to enter
 *   full-frame free orbit mode where dragging anywhere on the model rotates and scrolling zooms.
 */
export default function EditorModel3dOrbitOverlay({ node, viewport, engine }) {
  const { t } = useI18n();
  const [orbitMode, setOrbitMode] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null);
  const wheelTimerRef = useRef(null);

  const publishOrbitState = useCallback(
    (active) => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent("voo:model3d-orbit-state", {
          detail: { nodeId: node.id, active },
        }),
      );
    },
    [node.id],
  );

  // Reset full-frame orbit mode when selection changes to another node
  useEffect(() => {
    setOrbitMode(false);
    publishOrbitState(false);
    return () => {
      clearTimeout(wheelTimerRef.current);
      publishOrbitState(false);
    };
  }, [node.id, publishOrbitState]);

  // Listen for taskbar toggle requests
  useEffect(() => {
    const onToggle = (event) => {
      if (event.detail?.nodeId && event.detail.nodeId !== node.id) return;
      setOrbitMode((prev) => {
        const next = typeof event.detail?.active === "boolean" ? event.detail.active : !prev;
        publishOrbitState(next);
        return next;
      });
    };
    window.addEventListener("voo:toggle-model3d-orbit", onToggle);
    return () => window.removeEventListener("voo:toggle-model3d-orbit", onToggle);
  }, [node.id, publishOrbitState]);

  // Exit orbit mode on Escape
  useEffect(() => {
    if (!orbitMode) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOrbitMode(false);
        publishOrbitState(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [orbitMode, publishOrbitState]);

  if (!node || node.kind !== "model3d" || !viewport) return null;

  const rect = docToScreenRect(node, viewport);
  if (!rect || rect.width < 24 || rect.height < 24) return null;

  const cam = { ...DEFAULT_CAMERA, ...(node.model?.camera ?? {}) };

  const updateCamera = (nextCamera, { commit = false } = {}) => {
    if (!engine?.updateNode) return;
    engine.updateNode(node.id, {
      model: {
        ...(node.model ?? {}),
        camera: nextCamera,
      },
    });
    if (commit) {
      engine.commit?.("editor.history.entry.rotate3d");
    }
  };

  const startOrbitDrag = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      baseCamera: { ...cam },
      moved: false,
    };
    setDragging(true);
  };

  const moveOrbitDrag = (event) => {
    const active = dragRef.current;
    if (!active) return;
    event.preventDefault();
    event.stopPropagation();
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) active.moved = true;
    const nextCamera = applyOrbitDragDelta(active.baseCamera, dx, dy);
    updateCamera(nextCamera);
  };

  const endOrbitDrag = (event) => {
    const active = dragRef.current;
    if (!active) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragRef.current = null;
    setDragging(false);
    if (active.moved) {
      engine?.commit?.("editor.history.entry.rotate3d");
    }
  };

  const handleWheelZoom = (event) => {
    if (!orbitMode) return;
    event.preventDefault();
    event.stopPropagation();
    const nextCamera = applyOrbitZoomDelta(cam, event.deltaY);
    updateCamera(nextCamera);
    clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = setTimeout(() => {
      engine?.commit?.("editor.history.entry.rotate3d");
    }, 220);
  };

  const resetView = (event) => {
    event.preventDefault();
    event.stopPropagation();
    updateCamera({ ...DEFAULT_CAMERA }, { commit: true });
  };

  const exitOrbitMode = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setOrbitMode(false);
    publishOrbitState(false);
  };

  return (
    <div
      data-testid="model3d-orbit-overlay"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
      }}
      className="pointer-events-none absolute z-30 select-none"
    >
      {/* Full-frame interactive 3D orbit surface when free orbit mode is active */}
      {orbitMode ? (
        <div
          data-testid="model3d-orbit-surface"
          role="application"
          aria-label={t("hy3d.orbitModeHint")}
          onPointerDown={startOrbitDrag}
          onPointerMove={moveOrbitDrag}
          onPointerUp={endOrbitDrag}
          onPointerCancel={endOrbitDrag}
          onWheel={handleWheelZoom}
          className={`pointer-events-auto absolute inset-0 rounded-lg border border-mint/60 ${
            dragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          <div className="pointer-events-auto absolute left-1/2 top-2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-neutral-950/90 px-2.5 py-1 text-[10px] text-neutral-200 shadow-pop backdrop-blur-md whitespace-nowrap">
            <Rotate3d size={12} strokeWidth={1.75} className="text-mint shrink-0" />
            <span className="font-mono tabular-nums text-neutral-300">
              {Math.round(cam.azimuth)}° · {Math.round(cam.elevation)}°
            </span>
            <EditorTooltip title={t("hy3d.resetView")}>
              <button
                type="button"
                data-testid="model3d-orbit-reset"
                title={t("hy3d.resetView")}
                aria-label={t("hy3d.resetView")}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={resetView}
                className="flex size-5 items-center justify-center rounded-full text-neutral-400 hover:bg-white/10 hover:text-white"
              >
                <RotateCcw size={11} strokeWidth={1.75} />
              </button>
            </EditorTooltip>
            <EditorTooltip title={t("hy3d.doneOrbit")}>
              <button
                type="button"
                data-testid="model3d-orbit-done"
                title={t("hy3d.doneOrbit")}
                aria-label={t("hy3d.doneOrbit")}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={exitOrbitMode}
                className="flex size-5 items-center justify-center rounded-full bg-mint/20 text-mint hover:bg-mint/30"
              >
                <Check size={11} strokeWidth={2} />
              </button>
            </EditorTooltip>
          </div>
        </div>
      ) : (
        /* Always-available compact 3D orbit handle at bottom-center of the selected 3D model */
        <button
          type="button"
          data-testid="model3d-orbit-handle"
          title={t("hy3d.orbitHandleHint")}
          aria-label={t("hy3d.orbitHandleHint")}
          onPointerDown={startOrbitDrag}
          onPointerMove={moveOrbitDrag}
          onPointerUp={endOrbitDrag}
          onPointerCancel={endOrbitDrag}
          onDoubleClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setOrbitMode(true);
            publishOrbitState(true);
          }}
          className={`pointer-events-auto absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-neutral-950/85 px-2.5 py-1 text-[10px] font-medium text-neutral-200 shadow-pop backdrop-blur-md transition-colors hover:border-mint/50 hover:text-white whitespace-nowrap ${
            dragging ? "cursor-grabbing border-mint/70 text-white" : "cursor-grab"
          }`}
        >
          <Rotate3d size={12} strokeWidth={1.75} className="text-mint shrink-0" />
          <span>
            {dragging
              ? `${Math.round(cam.azimuth)}° · ${Math.round(cam.elevation)}°`
              : t("hy3d.orbitHandleHint")}
          </span>
        </button>
      )}
    </div>
  );
}

EditorModel3dOrbitOverlay.propTypes = {
  node: PropTypes.object,
  viewport: PropTypes.object,
  engine: PropTypes.object,
};
