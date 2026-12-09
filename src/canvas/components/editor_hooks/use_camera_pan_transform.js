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
