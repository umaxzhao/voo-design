/**
 * APG radio-group keys: arrows move the selection (wrapping at the ends),
 * Home/End jump to the ends, and focus follows the selected radio.
 *
 * Pair it with roving tabindex on the radios (`tabIndex={active ? 0 : -1}`)
 * and `role="radiogroup"` on the container that carries the handler.
 */
export function handleRadioGroupKeyDown(event, values, activeValue, onSelect) {
  if (!values.length) return;
  const index = values.indexOf(activeValue);
  let next;
  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
      next = index === -1 ? 0 : (index + 1) % values.length;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      next = index === -1 ? values.length - 1 : (index - 1 + values.length) % values.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = values.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  onSelect?.(values[next]);
  event.currentTarget.querySelectorAll('[role="radio"]')[next]?.focus();
}
