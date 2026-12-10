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

/** Beyond this the notice summarises instead of listing every reason. */
const MAX_REASONS = 10;

function show(warnings, fileName = "") {
  if (!warnings?.length) return;
  // Several imports may land before the notice expires: merge them, keeping
  // the first order, the source of each reason, and counting what does not fit.
  const seen = new Set();
  const merged = [];
  for (const item of [...(current?.items ?? []), ...warnings.map((reason) => ({ reason, fileName }))]) {
    const key = `${item.reason}|${item.fileName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  current = {
    items: merged.slice(0, MAX_REASONS),
    extra: Math.max(0, merged.length - MAX_REASONS),
  };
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
    window.addEventListener("voo:import-warnings", (event) => show(event.detail?.warnings, event.detail?.fileName));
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
