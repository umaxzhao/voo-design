import { nextTabIndex } from "./tab_roving.js";

/** The Layers panel header switches between two views; order is the tab order. */
export const LAYERS_PANEL_TABS = Object.freeze(["layers", "assets"]);

/** The tab a navigation key moves to, or null when the key belongs elsewhere. */
export function layersTabForKey(activeTab, key, tabs = LAYERS_PANEL_TABS) {
  const index = Math.max(0, tabs.indexOf(activeTab));
  const next = nextTabIndex(key, index, tabs.length);
  return next === null ? null : tabs[next];
}

/**
 * Runs the ARIA tabs keyboard model for the panel switch: arrows move the
 * selection (wrapping), Home and End jump to the ends, and focus follows the
 * selected tab because only it is in the tab order.
 */
export function handleLayersTabKeyDown(
  event,
  { activeTab, onSelect, tabs = LAYERS_PANEL_TABS } = {},
) {
  // Modified chords are not tab navigation: ⌘/Ctrl+Arrow belongs to the
  // editor stage and Alt+Arrow keeps its browser meaning, matching the
  // layers tree's modifier split.
  if (event?.metaKey || event?.ctrlKey || event?.altKey) return false;
  const next = layersTabForKey(activeTab, event?.key, tabs);
  if (!next) return false;
  event.preventDefault();
  onSelect?.(next);
  const index = tabs.indexOf(next);
  event.currentTarget?.querySelectorAll?.('[role="tab"]')?.[index]?.focus?.();
  return true;
}
