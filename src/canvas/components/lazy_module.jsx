import { Component, Suspense, lazy, useMemo, useState } from "react";
import { useI18n } from "../use_i18n.js";

/**
 * One cached load per attempt. A rejected attempt stays rejected (React.lazy
 * never retries), so the retry button moves to a new attempt instead of
 * clearing the user's document.
 */
export function moduleForAttempt(load, cache, attempt) {
  if (!cache.has(attempt)) cache.set(attempt, load());
  return cache.get(attempt);
}

class LazyErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        data-testid="lazy-module-error"
        className="flex flex-col items-start gap-2 rounded-xl bg-neutral-900 p-3 font-mono text-[11px] text-neutral-300"
      >
        <span>{this.props.errorText}</span>
        <button
          type="button"
          onClick={this.props.onRetry}
          className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-[11px] text-neutral-100 outline-none transition-colors hover:bg-white/[0.16] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
        >
          {this.props.retryText}
        </button>
      </div>
    );
  }
}

/**
 * React.lazy with a user-visible failure state and a retry.
 *
 * `load` must be stable (a module-level function); an inline arrow would
 * rebuild the lazy component on every render. `fallback` keeps the existing
 * loading skeleton.
 */
export default function LazyModule({ load, fallback = null, errorText, retryText, ...props }) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const cache = useMemo(() => new Map(), [load]);
  const Component = useMemo(
    () => lazy(() => moduleForAttempt(load, cache, attempt)),
    [load, cache, attempt],
  );
  return (
    <LazyErrorBoundary
      key={attempt}
      errorText={errorText ?? t("lazy.loadFailed")}
      retryText={retryText ?? t("error.retry")}
      onRetry={() => setAttempt((value) => value + 1)}
    >
      <Suspense fallback={fallback}>
        <Component {...props} />
      </Suspense>
    </LazyErrorBoundary>
  );
}
