import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getImageBlob } from "../store/db.js";
import { parseGlbMesh, renderGlbMeshToCanvas, decodeGlbTextures } from "../editor/glb_preview.js";
import { blobToBase64, saveHy3dGlb } from "../../shared/hy3d_swift_client.js";
import { IconBox3, IconClose } from "../icons.jsx";
import { useI18n } from "../use_i18n.js";
import { useModalFocus } from "./use_modal_focus.js";
import { Button } from "./ui/button.jsx";

export default function Model3dPreviewModal({
  open = false,
  target = null,
  engine = null,
  onClose,
}) {
  const { t } = useI18n();
  const dialogRef = useRef(null);
  const canvasRef = useRef(null);
  const meshRef = useRef(null);
  const dragRef = useRef(null);

  const [azimuth, setAzimuth] = useState(32);
  const [elevation, setElevation] = useState(18);
  const [distance, setDistance] = useState(3.3);
  const [wireframe, setWireframe] = useState(false);
  const [stats, setStats] = useState(null);

  useModalFocus({ open, dialogRef, onClose });

  useEffect(() => {
    if (!open || !target?.assetId) return undefined;
    const cam = target.model?.camera ?? {};
    setAzimuth(cam.azimuth ?? 32);
    setElevation(cam.elevation ?? 18);
    setDistance(cam.distance ?? 3.3);
    setWireframe(Boolean(target.model?.wireframe));
    let cancelled = false;
    meshRef.current = null;
    void getImageBlob(target.assetId)
      .then((blob) => blob?.arrayBuffer())
      .then(async (buf) => {
        if (cancelled || !buf) return;
        const parsed = parseGlbMesh(buf);
        await decodeGlbTextures(parsed);
        if (cancelled) return;
        meshRef.current = parsed;
        setStats({ vertices: parsed.vertexCount, faces: parsed.faceCount });
        if (canvasRef.current) {
          renderGlbMeshToCanvas(parsed, canvasRef.current, {
            ...(target.model ?? {}),
            camera: { azimuth: cam.azimuth ?? 32, elevation: cam.elevation ?? 18, distance: cam.distance ?? 3.3, fov: cam.fov ?? 40 },
            wireframe: Boolean(target.model?.wireframe),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, target]);

  useEffect(() => {
    if (!open || !meshRef.current || !canvasRef.current) return;
    renderGlbMeshToCanvas(meshRef.current, canvasRef.current, {
      ...(target?.model ?? {}),
      camera: {
        ...(target?.model?.camera ?? {}),
        azimuth,
        elevation,
        distance,
      },
      wireframe,
    });
  }, [open, target, azimuth, elevation, distance, wireframe, stats]);

  if (!open || !target) return null;

  return createPortal(
    <div
      role="presentation"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-label={t("hy3d.previewTitle")}
        data-testid="model3d-preview-modal"
        className="flex w-full max-w-[640px] flex-col overflow-hidden rounded-3xl bg-neutral-950 text-neutral-200 shadow-panel"
      >
        <header className="flex items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <IconBox3 size={15} className="shrink-0 text-accent-purple" />
            <span className="truncate text-xs font-medium text-neutral-100">
              {target.name || t("hy3d.previewTitle")}
            </span>
            {stats ? (
              <span className="text-[11px] font-mono text-neutral-400">
                {t("hy3d.meshStats", stats)}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex size-8 items-center justify-center rounded-lg bg-white/[0.04] text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-200"
          >
            <IconClose size={14} />
          </button>
        </header>

        <div className="px-5">
          <canvas
            ref={canvasRef}
            width={560}
            height={420}
            data-testid="model3d-preview-canvas"
            className="h-[360px] w-full cursor-grab rounded-2xl bg-neutral-900 active:cursor-grabbing"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture?.(event.pointerId);
              dragRef.current = { x: event.clientX, y: event.clientY, az: azimuth, el: elevation };
            }}
            onPointerMove={(event) => {
              if (!dragRef.current) return;
              const dx = event.clientX - dragRef.current.x;
              const dy = event.clientY - dragRef.current.y;
              setAzimuth(Math.round(dragRef.current.az - dx * 0.6));
              setElevation(Math.max(-85, Math.min(85, Math.round(dragRef.current.el + dy * 0.5))));
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onWheel={(event) => {
              event.preventDefault();
              setDistance((d) => Math.max(0.8, Math.min(10, Number((d + event.deltaY * 0.003).toFixed(2)))));
            }}
          />
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <span className="text-[11px] text-neutral-400">{t("hy3d.previewDragHint")}</span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={wireframe ? "primary" : "default"}
              onClick={() => setWireframe((w) => !w)}
            >
              {t("hy3d.wireframe")}
            </Button>
            {engine && target.nodeId ? (
              <Button
                type="button"
                onClick={() => {
                  engine.updateNode?.(target.nodeId, {
                    model: {
                      ...(target.model ?? {}),
                      camera: { ...(target.model?.camera ?? {}), azimuth, elevation, distance },
                      wireframe,
                    },
                  });
                  onClose?.();
                }}
              >
                {t("hy3d.applyCamera")}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="primary"
              onClick={async () => {
                const blob = await getImageBlob(target.assetId);
                if (!blob) return;
                const glbBase64 = await blobToBase64(blob);
                await saveHy3dGlb({
                  glbBase64,
                  defaultName: `${(target.name || "model").replace(/\.glb$/i, "")}.glb`,
                });
              }}
            >
              {t("hy3d.exportGlb")}
            </Button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

Model3dPreviewModal.propTypes = {
  open: PropTypes.bool,
  target: PropTypes.object,
  engine: PropTypes.object,
  onClose: PropTypes.func.isRequired,
};
