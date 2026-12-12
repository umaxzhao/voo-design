/**
 * Yields once to the event loop so painting and input can run between chunks.
 *
 * `scheduler.yield` keeps the work at the front of the queue when the browser
 * offers it; the timer is the portable fallback (and what tests use).
 */
export function yieldToMain() {
  if (typeof globalThis.scheduler?.yield === "function")
    return globalThis.scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}
