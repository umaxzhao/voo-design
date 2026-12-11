/**
 * Figma's ⇧⌘H visibility toggle for a selection.
 *
 * The whole selection flips together: it hides only when everything is
 * visible, so a mixed selection comes back in one press instead of hiding
 * the visible half and showing the hidden half.
 *
 * Returns the patch to apply to every target, or null with nothing to toggle.
 */
export function visibilityTogglePatch(nodes) {
  const list = (nodes ?? []).filter(Boolean);
  if (list.length === 0) return null;
  return { visible: list.some((node) => node.visible === false) };
}
