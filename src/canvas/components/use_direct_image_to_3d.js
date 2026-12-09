import { useCallback, useEffect, useRef, useState } from "react";
import { HY3D_MODE } from "../../shared/hy3d_swift_contract.js";
import {
  cancelHy3dJob,
  getHy3dSwiftStatus,
  glbBase64ToBlob,
  onHy3dProgress,
  runHy3dImageTo3D,
} from "../../shared/hy3d_swift_client.js";
import { importEditorModel3dFile } from "./editor_media_import.js";
import {
  bitmapToPngDataUrl,
  isHy3dReadyForPreferences,
  loadHy3dPreferences,
} from "./hy3d_preferences.js";
import {
  clearAgentCursor,
  clearAgentFocusNode,
  setAgentFocusNode,
  updateAgentCursorStatus,
} from "../editor/chrome-agent-feedback.js";
import { t } from "../../shared/i18n.js";
import { resolveModel3dInsertion } from "../editor/model3d_insertion.js";

/**
 * Direct 1-click Image-to-3D conversion for a selected canvas image.
 * Runs immediately without opening a modal when local Hunyuan3D-Swift is ready;
 * falls back to opening the settings/setup modal when weights or runtime are missing.
 */
export function useDirectImageTo3d({
  engine,
  selected,
  getBitmap,
  onOpenSettingsModal,
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const activeJobIdRef = useRef(null);

  useEffect(() => {
    if (!busy) return undefined;
    const unsub = onHy3dProgress((event) => {
      if (activeJobIdRef.current && event?.jobId && event.jobId !== activeJobIdRef.current) {
        return;
      }
      setProgress(event);
    });
    return () => unsub?.();
  }, [busy]);

  const cancel = useCallback(async () => {
    if (activeJobIdRef.current) {
      await cancelHy3dJob(activeJobIdRef.current);
    }
  }, []);

  const runDirectImageTo3d = useCallback(async () => {
    if (busy) return false;
    const target = selected ?? engine?.getSelected?.();
    if (!target) {
      onOpenSettingsModal?.();
      return false;
    }
    const dataUrl =
      bitmapToPngDataUrl(getBitmap?.(target)) ||
      (target.id ? engine?.exportNodePng?.(target.id) : null) ||
      target.dataUrl ||
      target.src ||
      null;
    if (!dataUrl) {
      onOpenSettingsModal?.();
      return false;
    }

    const prefs = loadHy3dPreferences();
    const status = await getHy3dSwiftStatus();
    if (!isHy3dReadyForPreferences(status, prefs)) {
      onOpenSettingsModal?.();
      return false;
    }

    const jobId = `hy3d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const presenceOwner = Symbol("image-to-3d");
    activeJobIdRef.current = jobId;
    setBusy(true);
    setProgress({ jobId, phase: "starting", percent: 0, stage: "starting" });
    setAgentFocusNode(target, t("hy3d.generating"), {
      editor: engine,
      owner: presenceOwner,
      mood: "working",
      durationMs: 60000,
    });
    const unsubCursorProgress = onHy3dProgress((event) => {
      if (event?.jobId && event.jobId !== jobId) return;
      const pct = Number.isFinite(event?.percent) ? Math.round(event.percent) : null;
      updateAgentCursorStatus(
        pct !== null && pct > 0 ? `${t("hy3d.generating")} ${pct}%` : t("hy3d.generating"),
        { mood: "working", editor: engine, owner: presenceOwner, durationMs: 60000 },
      );
    });

    try {
      const res = await runHy3dImageTo3D({
        jobId,
        mode: prefs.mode,
        imageDataUrl: dataUrl,
        shapeSlot: prefs.shapeSlot,
        paintSlot: prefs.mode === HY3D_MODE.GENERATE ? prefs.paintSlot : undefined,
        steps: prefs.steps,
        octree: prefs.octree,
        quantize: prefs.quantize || undefined,
        noSuperres: prefs.mode === HY3D_MODE.GENERATE ? prefs.noSuperres : false,
      });

      if (!res?.ok) {
        if (res?.code !== "hy3d.cancelled") {
          onOpenSettingsModal?.();
        }
        return false;
      }

      if (engine && res.glbBase64) {
        const blob = glbBase64ToBlob(res.glbBase64);
        const baseName = (target.name || "Model").replace(/\.[a-z0-9]+$/i, "");
        const insertion = resolveModel3dInsertion(target) ?? {};
        await importEditorModel3dFile(engine, blob, {
          name: `${baseName}-3d.glb`,
          ...insertion,
          modelMeta: {
            vertices: res.vertices,
            faces: res.faces,
            mode: res.mode,
            modelSlot: res.shapeSlot,
          },
        });
      }
      return true;
    } catch {
      onOpenSettingsModal?.();
      return false;
    } finally {
      unsubCursorProgress?.();
      clearAgentCursor(presenceOwner);
      clearAgentFocusNode(presenceOwner);
      activeJobIdRef.current = null;
      setBusy(false);
      setProgress(null);
    }
  }, [busy, selected, engine, getBitmap, onOpenSettingsModal]);

  return {
    runDirectImageTo3d,
    imageTo3dBusy: busy,
    imageTo3dProgress: progress,
    cancelDirectImageTo3d: cancel,
  };
}
