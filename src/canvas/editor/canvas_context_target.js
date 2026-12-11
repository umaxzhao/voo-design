/**
 * Subtrees that own their context menus even though they render above the
 * canvas: the canvas `contextmenu` handler is on their ancestor, so a
 * right-click on an inspector control would otherwise open the object menu
 * over the panel.
 */
export const CANVAS_CONTEXT_MENU_EXCLUSIONS = [
  "input",
  "textarea",
  "[contenteditable]",
  "[data-testid=editor-properties-panel]",
  "[data-testid=editor-layers-panel]",
  "[data-testid=page-switcher]",
  "[data-testid=agent-panel]",
  "[data-testid=editor-contextual-taskbar]",
].join(", ");

/** True when a contextmenu event belongs to the canvas, not to a panel control. */
export function isCanvasContextMenuTarget(target) {
  if (!target || typeof target.closest !== "function") return true;
  return target.closest(CANVAS_CONTEXT_MENU_EXCLUSIONS) === null;
}
