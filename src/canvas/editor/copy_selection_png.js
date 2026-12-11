/**
 * Copy the selected layers as one transparent PNG to the system clipboard.
 *
 * The editor already renders a selection to PNG for export; this is the
 * clipboard entry point Figma offers from its context menu. Returns false when
 * there is nothing renderable to copy, and lets clipboard errors reject so the
 * caller can tell the user.
 */
export async function copySelectionAsPng(engine, copyImage) {
  const ids =
    engine?.getSelectedIds?.() ??
    (engine?.getSelected?.() ? [engine.getSelected().id] : []);
  if (!ids.length) return false;
  const rendered = engine?.exportSelectionPng?.(ids);
  if (!rendered?.dataUrl) return false;
  await copyImage(rendered.dataUrl);
  return true;
}
