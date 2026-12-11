import { isComposingEvent } from "../../shared/ime.js";

export function handleLayerRenameKeyDown(event, cancelRenameRef) {
  if (isComposingEvent(event)) return false;
  if (event.key === "Enter") {
    event.currentTarget?.blur();
    return true;
  }
  if (event.key === "Escape") {
    if (cancelRenameRef) cancelRenameRef.current = true;
    event.currentTarget?.blur();
    return true;
  }
  return false;
}
