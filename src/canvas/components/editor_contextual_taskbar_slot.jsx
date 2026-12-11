import PropTypes from "prop-types";
import EditorContextualTaskBar from "./editor_contextual_taskbar.jsx";

/**
 * Wires the focused page's selection and AI handlers into the one docked
 * contextual taskbar. The bar is mounted once by the editor shell, above the
 * zoom controls, instead of once per artboard, so every page shares the same
 * stable dock.
 */
export default function EditorContextualTaskBarSlot({
  focused = true,
  doc,
  engine,
  selectedIds,
  tool,
  selected,
  onRepaintNode,
  onRepaintSelection,
  repaintBusy = false,
  onOutpaintSubmit,
  onAutoMask,
  autoMaskBusy,
  onAddAdjustmentLayer,
  onApplyPreset,
  getBitmap,
  onUpscale,
  upscaleBusy,
  onAutoEnhance,
  onPortraitRetouch,
  portraitRetouchBusy,
  onSplitLayers,
  splitLayersBusy,
  onVectorize,
  vectorizeBusy,
  onImageTo3d,
  onImageTo3dSettings,
  imageTo3dBusy,
}) {
  if (!doc || !focused) return null;

  // A pixel selection repaints the selected region; otherwise an image layer
  // repaints itself. Any other selection has no repaint target.
  const hasPixelSelection = Boolean(engine?.getPixelSelection?.()?.contours?.length);
  const onRepaint = hasPixelSelection
    ? onRepaintSelection
    : selected?.kind === "image"
      ? (prompt) => onRepaintNode?.(selected, prompt)
      : null;

  // Expand in the More menu asks the editor to open the grow-frame overlay for
  // the selected image through its window listener, the same path the
  // properties panel uses.
  const onOutpaint =
    onOutpaintSubmit && selected?.kind === "image"
      ? () =>
          window.dispatchEvent(
            new CustomEvent("editor:request-outpaint", {
              detail: { nodeId: selected.id },
            }),
          )
      : null;

  return (
    <EditorContextualTaskBar
      engine={engine}
      selectedIds={selectedIds}
      tool={tool}
      selected={selected}
      hasSelection={hasPixelSelection}
      removeBackground={onAutoMask}
      maskBusy={autoMaskBusy}
      onRepaint={onRepaint}
      repaintBusy={repaintBusy}
      onOutpaint={onOutpaint}
      onUpscale={onUpscale}
      upscaleBusy={upscaleBusy}
      onAutoEnhance={onAutoEnhance}
      onPortraitRetouch={onPortraitRetouch}
      portraitRetouchBusy={portraitRetouchBusy}
      onSplitLayers={onSplitLayers}
      splitLayersBusy={splitLayersBusy}
      onVectorize={onVectorize}
      vectorizeBusy={vectorizeBusy}
      onImageTo3d={onImageTo3d}
      onImageTo3dSettings={onImageTo3dSettings}
      imageTo3dBusy={imageTo3dBusy}
      onAddAdjustmentLayer={onAddAdjustmentLayer}
      onApplyPreset={onApplyPreset}
      getBitmap={getBitmap}
      docked
    />
  );
}

EditorContextualTaskBarSlot.propTypes = {
  focused: PropTypes.bool,
  doc: PropTypes.object,
  engine: PropTypes.object,
  selectedIds: PropTypes.arrayOf(PropTypes.string),
  tool: PropTypes.string,
  selected: PropTypes.object,
  onRepaintNode: PropTypes.func,
  onRepaintSelection: PropTypes.func,
  repaintBusy: PropTypes.bool,
  onOutpaintSubmit: PropTypes.func,
  onAutoMask: PropTypes.func,
  autoMaskBusy: PropTypes.bool,
  onAddAdjustmentLayer: PropTypes.func,
  onApplyPreset: PropTypes.func,
  getBitmap: PropTypes.func,
  onUpscale: PropTypes.func,
  upscaleBusy: PropTypes.bool,
  onAutoEnhance: PropTypes.func,
  onPortraitRetouch: PropTypes.func,
  portraitRetouchBusy: PropTypes.bool,
  onSplitLayers: PropTypes.func,
  splitLayersBusy: PropTypes.bool,
  onVectorize: PropTypes.func,
  vectorizeBusy: PropTypes.bool,
  onImageTo3d: PropTypes.func,
  onImageTo3dSettings: PropTypes.func,
  imageTo3dBusy: PropTypes.bool,
};
