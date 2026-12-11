/**
 * Trailing-edge debounce with explicit cancel/flush, used by the community
 * search so typing does not re-filter the catalog on every keystroke.
 */
export const SEARCH_DEBOUNCE_MS = 150;

export function debounce(fn, delay = SEARCH_DEBOUNCE_MS) {
  let timer = null;
  let lastArgs = null;

  const invoke = () => {
    timer = null;
    const args = lastArgs;
    lastArgs = null;
    if (args) fn(...args);
  };

  const debounced = (...args) => {
    lastArgs = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(invoke, delay);
  };

  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastArgs = null;
  };

  debounced.flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    invoke();
  };

  debounced.pending = () => timer !== null;

  return debounced;
}
