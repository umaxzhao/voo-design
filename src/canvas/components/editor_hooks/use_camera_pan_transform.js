import { useEffect, useLayoutEffect } from "react";
import { useDesignStore } from "../../../store/design_store.js";

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Keeps a DOM layer aligned with the editor camera without re-rendering React.
 *
 * Pan is a continuous gesture: writing the wrapper's transform straight from
 * the store subscription keeps overlays glued to the canvas at pointer speed.
 * Children only re-render for discrete camera changes (zoom, fit, restore),
 * which still flow through ordinary React state.
 */
export function useCameraPanTransform(ref, enabled = true) {
  useIsomorphicLayoutEffect(() => {
    if (!enabled) return undefined;
    const apply = (camera) => {
      const element = ref.current;
      if (!element) return;
      element.style.transform = `translate3d(${camera?.panX || 0}px, ${camera?.panY || 0}px, 0)`;
    };
    apply(useDesignStore.getState().editorCamera);
    let lastCamera = useDesignStore.getState().editorCamera;
    return useDesignStore.subscribe((state) => {
      if (state.editorCamera === lastCamera) return;
      lastCamera = state.editorCamera;
      apply(lastCamera);
    });
  }, [ref, enabled]);
}

/**
 * Applies only the pan that happened after `basePanX/basePanY` were rendered.
 *
 * The child keeps laying out against the camera snapshot it rendered with, so
 * pointer maths inside it stay correct, while this wrapper moves the finished
 * DOM with the live camera. A zoom change re-renders with a new base and the
 * delta returns to zero.
 */
export function useCameraPanDelta(ref, basePanX = 0, basePanY = 0, enabled = true) {
  useIsomorphicLayoutEffect(() => {
    if (!enabled) return undefined;
    const apply = (camera) => {
      const element = ref.current;
      if (!element) return;
      const x = (camera?.panX || 0) - basePanX;
      const y = (camera?.panY || 0) - basePanY;
      element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };
    apply(useDesignStore.getState().editorCamera);
    let lastCamera = useDesignStore.getState().editorCamera;
    return useDesignStore.subscribe((state) => {
      if (state.editorCamera === lastCamera) return;
      lastCamera = state.editorCamera;
      apply(lastCamera);
    });
  }, [ref, basePanX, basePanY, enabled]);
}
