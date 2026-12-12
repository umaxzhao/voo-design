import { isTextEditingTarget, shortcutBlockedByTarget } from '../shared/dom_targets.js';
import { TOOL } from './editor/tool_ids.js';
import { layerDragOwnsEscape } from './editor/layer_drag_keyboard.js';

/** A pointer-opened menu can leave focus on its trigger outside the portal. */
function hasVisibleEscapeSurface(event) {
  if (event.key !== "Escape") return false;
  const ownerDocument = event.target?.ownerDocument;
  if (!ownerDocument?.querySelectorAll) return false;
  // The persistent Layers listbox is document navigation, not a dismissible overlay.
  return [...ownerDocument.querySelectorAll('[role="menu"], [role="listbox"]:not([data-layers-list]), [role="dialog"]')]
    .some((surface) => surface.getClientRects().length > 0 &&
      ownerDocument.defaultView.getComputedStyle(surface).visibility !== "hidden");
}

export function handleOverlayShortcut(event, context) {
  const { onSaveAndExit, onToggleCommandPalette, onToggleShortcuts, onOpenFindReplace, modalOpen } = context;
  // Require three modifiers so saving and exiting cannot happen by accident.
  if (
    event.code === "KeyE" &&
    event.ctrlKey &&
    event.altKey &&
    event.shiftKey &&
    !event.metaKey &&
    !event.isComposing &&
    onSaveAndExit
  ) {
    event.preventDefault();
    event.stopImmediatePropagation();
    onSaveAndExit();
    return true;
  }
  // Editor-owned overlays are handled before the modal guard: ⌘K/⌘F must
  // never reach the browser's own find dialog while the user is typing in
  // the find bar, and ⌘K has to toggle the palette even though the palette
  // itself counts as a modal. Other single-key shortcuts stay paused.
  if (
    !event.altKey &&
    !event.shiftKey &&
    !event.isComposing &&
    (event.metaKey || event.ctrlKey)
  ) {
    if (event.code === "KeyK" && onToggleCommandPalette) {
      event.preventDefault();
      event.stopImmediatePropagation();
      // Toggle even while the palette is open: ⌘K is its own close key.
      // Other modals do not block it, because the palette floats above
      // them and Esc returns to whatever was underneath.
      onToggleCommandPalette();
      return true;
    }
    if (event.code === "Slash" && onToggleShortcuts) {
      event.preventDefault();
      event.stopImmediatePropagation();
      onToggleShortcuts();
      return true;
    }
    if (event.code === "KeyF" && onOpenFindReplace) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!modalOpen) onOpenFindReplace();
      return true;
    }
  }


  return false;
}

/**
 * Single-character keys that switch tools or update layer opacity on the canvas.
 * These must never fire while the user is typing in a sidebar / inspector panel.
 * The list covers all entries in TOOL_KEYS + TOOL_SHIFT_KEYS + digit opacity +
 * color swap X. Keep in sync with editor-shortcut-tools.js.
 */
const SINGLE_CHAR_CANVAS_KEYS = new Set([
  // Tool keys (from editor_constants TOOL_KEYS / TOOL_SHIFT_KEYS)
  "KeyA", "KeyB", "KeyC", "KeyE", "KeyF", "KeyG", "KeyH", "KeyI",
  "KeyJ", "KeyK", "KeyL", "KeyM", "KeyN", "KeyO", "KeyP", "KeyQ",
  "KeyR", "KeyS", "KeyT", "KeyU", "KeyV", "KeyW", "KeyX", "KeyY",
  "KeyZ",
  // Digit opacity shortcuts (0–9)
  "Digit0", "Digit1", "Digit2", "Digit3", "Digit4",
  "Digit5", "Digit6", "Digit7", "Digit8", "Digit9",
  "Numpad0", "Numpad1", "Numpad2", "Numpad3", "Numpad4",
  "Numpad5", "Numpad6", "Numpad7", "Numpad8", "Numpad9",
  // Other single-key canvas shortcuts
  "Backslash", "BracketLeft", "BracketRight", "Comma", "Period",
  "Semicolon", "Quote", "Backquote", "Minus", "Equal",
  "Space",
]);

/**
 * Selector for non-canvas UI regions whose controls must retain all keystrokes.
 * A keydown that lands inside any of these containers must not trigger single-
 * character canvas shortcuts (tool switches, digit opacity, color swap).
 * Ctrl/Meta combos (undo, copy, paste) pass through regardless.
 */
const SIDEBAR_REGION_SELECTOR =
  "[data-testid='editor-layers-panel'], " +
  "[data-testid='editor-properties-panel'], " +
  "aside, " +
  "[data-inspector-control], " +
  "[data-inspector-part], " +
  "[data-layers-list], " +
  "[data-testid='web-sidebar'], " +
  "[data-testid='agent-panel'], " +
  "[data-settings-drawer]";

/**
 * True when a keydown event originates inside a sidebar / inspector panel AND
 * carries no Ctrl/Meta modifier.  In that case single-character canvas shortcuts
 * must be suppressed so the user can type freely without tool changes firing.
 */
function isSidebarSingleKeyEvent(event) {
  if (event.ctrlKey || event.metaKey) return false;
  if (!SINGLE_CHAR_CANVAS_KEYS.has(event.code)) return false;
  return Boolean(event.target?.closest?.(SIDEBAR_REGION_SELECTOR));
}

/** Navigation keys the Layers tree consumes while it has focus. */
const LAYERS_TREE_NAV_KEYS = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Home", "End", "PageUp", "PageDown",
]);

/** Action Keys the layers tree consumes while it has focus. */
const LAYERS_TREE_ACTION_KEYS = new Set([
  "Delete", "Backspace", "Enter", "F2",
]);

/**
 * True when a key belongs to the Layers tree while it has focus.
 *
 * The editor's shortcut listener is a capture listener on window, so it runs
 * before the tree's React handler: without this guard a plain arrow in the
 * panel would nudge the canvas selection (and Shift+Arrow, ten px) before the
 * tree moved its own row focus, plain Delete would delete here and again in
 * the tree, Enter would enter a group instead of renaming the row, and
 * Escape would unwind the editor selection before the tree could collapse a
 * multi-selection back to the focused row. Modified chords keep their editor
 * meaning (⌘/Ctrl+↑↓ reorders the stack, ⌘/Ctrl+⌫ fills with the background
 * colour, ⌘Enter ends a canvas edit), matching the tree's own modifier split.
 */
function layersTreeOwnsKey(event, engine) {
  const list = event.target?.closest?.("[data-layers-list]");
  if (!list) return false;
  if (LAYERS_TREE_NAV_KEYS.has(event.key)) {
    return !event.metaKey && !event.ctrlKey;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (LAYERS_TREE_ACTION_KEYS.has(event.key)) return true;
  if (event.key === "Escape") {
    // The tree collapses a multi-selection onto a layer row only. When the
    // active row is a canvas parent or the background row there is no layer
    // to collapse onto, so Escape stays with the editor unwind instead of
    // being swallowed by a handler that then selects an undefined id. When
    // the list does not say which row is active, keep the old claim.
    const descendant = list.getAttribute?.("aria-activedescendant");
    if (
      descendant === "layer-row-canvas-background" ||
      descendant?.startsWith("canvas-row-")
    ) {
      return false;
    }
    return (engine?.getSelectedIds?.()?.length ?? 0) > 1;
  }
  return false;
}

/** Navigation keys an ARIA composite (tablist, radiogroup) consumes. */
const COMPOSITE_NAV_KEYS = new Set([
  "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End",
]);

/** Resolve keyboard ownership before running gesture or canvas commands. */
export function shortcutTargetContext(event, context) {
  const { engine, toolRef, modalOpen, currentCanvasType, onTool } = context;
  // A live layer drag owns Escape: it cancels the drag and keeps the selection
  // it started from. The drag's listener is registered later than this one, so
  // it cannot stop the key itself.
  if (layerDragOwnsEscape(event)) return null;
  // A capture listener sees events before a dialog's DOM handlers. Pause
  // editor actions explicitly so export controls, dialogs, drawers, and menus retain their native keys.
  if (
    modalOpen || hasVisibleEscapeSurface(event) ||
    event.target.closest?.(
      "[data-presentation-overlay], [data-modal-overlay], [data-floating-surface], [role='dialog'], [role='menu'], [data-settings-drawer]",
    )
  )
    return null;

  // Suppress single-character canvas shortcuts when the event originates inside
  // a sidebar panel or inspector control.  This catches the timing window where
  // the user clicks an inspector field and starts typing before the browser has
  // moved activeElement: the keydown target is still a panel div, not an input,
  // so the text-editing guard above misses it and tool shortcuts fire instead.
  if (isSidebarSingleKeyEvent(event)) return null;
  // Keys the layers tree owns (navigation, Delete/Enter/F2 rename, and
  // Escape with a multi-selection) run in the tree only; the canvas stages
  // would otherwise act on the same keydown first.
  if (layersTreeOwnsKey(event, engine)) return null;
  // A focused ARIA tab or radio owns its plain navigation keys (arrows wrap,
  // Home/End jump); without this the drawing stage nudged the artwork for the
  // same keydown and one press both moved the control and the selection.
  // Modified chords keep their editor meaning, matching the tree split.
  if (
    COMPOSITE_NAV_KEYS.has(event.key) &&
    !event.metaKey &&
    !event.ctrlKey &&
    event.target?.closest?.('[role="tablist"], [role="radiogroup"]')
  )
    return null;

  const is3DTarget = Boolean(
    event.target.closest?.(
      '[data-testid="editor-3d-canvas"], [data-testid="three-scene-canvas"], [data-testid="three-scene-viewport"], [data-surface="three-scene"]',
    ),
  );
  const isThreeD = currentCanvasType === "3d" || is3DTarget;

  // Allow 3D viewport gizmo and camera shortcuts to pass through to ThreeSceneViewport
  if (
    is3DTarget &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    ["KeyW", "KeyE", "KeyR", "KeyS", "KeyG", "KeyF"].includes(event.code)
  ) {
    return null;
  }

  // Let the timeline handle navigation before canvas shortcuts can nudge
  // or delete the selected artwork. Modified history keys still pass.
  const isTimelineTarget = Boolean(
    event.target.closest?.('[data-testid="editor-motion-timeline"]'),
  );
  if (
    isTimelineTarget &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    [
      " ",
      "Delete",
      "Backspace",
      "Escape",
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
      "s",
      "S",
    ].includes(event.key)
  )
    return null;

  // Tablists own their plain navigation keys (APG tabs pattern): without
  // this, ArrowRight on the focused Design tab nudged the selected artwork
  // instead of reaching Prototype, because this capture handler runs before
  // the strip's own keydown. Modified combos (undo over the inspector)
  // still pass, matching the timeline rule above.
  const isTablistTarget = Boolean(event.target.closest?.('[role="tablist"]'));
  if (
    isTablistTarget &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)
  )
    return null;
  const activeTool = engine?.getTool?.() ?? toolRef.current;
  const isCropArmed = activeTool === TOOL.CROP;

  if (isTextEditingTarget(event.target)) {
    if (event.key === "Enter" && isCropArmed && engine.getCropRect?.()) {
      event.preventDefault();
      event.target.blur?.();
      engine.applyCrop?.();
      onTool(TOOL.SELECT);
      return null;
    }
    return null;
  }
  // Non-text controls (range/number/checkbox) never accept text: plain
  // keys stay muted, but ⌘/Ctrl combos pass — undo right after a slider.
  if (shortcutBlockedByTarget(event.target, event)) return null;


  return { ...context, activeTool, isCropArmed, isThreeD, isTimelineTarget };
}
