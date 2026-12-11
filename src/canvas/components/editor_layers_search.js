import { isComposingEvent } from "../../shared/ime.js";

/**
 * Key handling for the Layers/Assets search field.
 *
 * The field is a text input, so an IME owns its keys while a composition is
 * open: Enter confirms the candidate list and Escape cancels the composition.
 * Handling either one mid-composition would drop the half-composed query, so
 * a composing key is left unhandled.
 *
 * Returns true when the key was handled.
 */
export function handleLayersSearchKeyDown(
  event,
  { search, setSearch, setShowSearch, listRef, panelTab = "layers" },
) {
  if (isComposingEvent(event)) return false;
  if (event.key === "Escape") {
    event.preventDefault();
    if (search) {
      setSearch("");
    } else {
      setShowSearch(false);
      listRef.current?.focus?.();
    }
    return true;
  }
  if (event.key === "ArrowDown" || event.key === "Enter") {
    event.preventDefault();
    const target =
      panelTab === "assets"
        ? event.currentTarget?.closest?.("aside")?.querySelector?.(
            "button[data-resource-id]:not(:disabled)",
          )
        : listRef.current;
    target?.focus?.();
    return true;
  }
  return false;
}
