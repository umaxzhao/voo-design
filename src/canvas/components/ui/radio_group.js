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

/**
 * Next enabled radio for an APG radio group. Disabled radios are skipped so
 * an arrow key never selects or focuses something the user cannot use, and a
 * move that would land on the current radio is a no-op (-1).
 */
export function nextEnabledRadioIndex(options, currentIndex, key) {
  const enabled = [];
  options.forEach((option, index) => {
    if (!option.disabled) enabled.push(index);
  });
  if (!enabled.length) return -1;
  const position = enabled.indexOf(currentIndex);
  let next;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      next = position === -1 ? 0 : (position + 1) % enabled.length;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      next = position === -1 ? enabled.length - 1 : (position - 1 + enabled.length) % enabled.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = enabled.length - 1;
      break;
    default:
      return -1;
  }
  const target = enabled[next];
  return target === currentIndex ? -1 : target;
}

/** The one radio that owns the Tab stop: the checked one, or the first enabled. */
export function rovingRadioTabStop(options, activeIndex) {
  if (options[activeIndex] && !options[activeIndex].disabled) return activeIndex;
  return options.findIndex((option) => !option.disabled);
}
