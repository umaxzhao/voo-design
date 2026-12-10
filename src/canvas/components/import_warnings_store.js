/**
 * One import-warning notice for the whole app.
 *
 * The welcome page and the editor can both be mounted (or one at a time); a
 * single external store means the notice appears once and expires once, no
 * matter which surface is listening.
 */
let current = null;
let timer = null;
let installed = false;
const listeners = new Set();

const emit = () => {
  for (const listener of listeners) listener();
};

function show(warnings) {
  current = warnings?.length ? warnings : null;
  if (timer) clearTimeout(timer);
  timer = null;
  if (current) {
    timer = setTimeout(() => {
      current = null;
      timer = null;
      emit();
    }, 8000);
  }
  emit();
}

/** Starts listening on the first subscriber and feeds the shared notice. */
export function subscribeImportWarnings(listener) {
  if (!installed && typeof window !== "undefined") {
    installed = true;
    window.addEventListener("voo:import-warnings", (event) => show(event.detail?.warnings));
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getImportWarnings() {
  return current;
}

/** Test seam: forget the notice and the listener. */
export function resetImportWarnings() {
  if (timer) clearTimeout(timer);
  timer = null;
  current = null;
  installed = false;
  listeners.clear();
}
