import PropTypes from "prop-types";
import { Component, Suspense, lazy, useCallback, useMemo, useState } from "react";
import { useI18n } from "../use_i18n.js";
import { Button } from "./ui/button.jsx";

/**
 * Wrap a dynamic import loader so rejections are never cached: the next call
 * retries the import. A resolved module is cached and reused forever.
 *
 * React.lazy caches both resolutions and rejections, so a retry must build a
 * new lazy component from this loader instead of reusing the failed one.
 */
export function createResilientLoader(loader) {
  let settled = null;
  let pending = null;
  return () => {
    if (settled) return settled;
    if (!pending) {
      pending = Promise.resolve()
        .then(loader)
        .then(
          (module) => {
            settled = Promise.resolve(module);
            pending = null;
            return module;
          },
          (error) => {
            pending = null;
            throw error;
          },
        );
    }
    return pending;
  };
}

/** One cached load per attempt; kept for callers that build their own lazy. */
export function moduleForAttempt(load, cache, attempt) {
  if (!cache.has(attempt)) cache.set(attempt, load());
  return cache.get(attempt);
}

class LazyModuleBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    this.props.onError?.(error);
  }

  render() {
    if (this.state.failed) return this.props.errorFallback;
    return this.props.children;
  }
}

LazyModuleBoundary.propTypes = {
  children: PropTypes.node,
  errorFallback: PropTypes.node,
  onError: PropTypes.func,
};

/**
 * Shared Suspense + error boundary for React.lazy modules.
 *
 * Accepts both historical call shapes: `loader` + `componentProps` and
 * `load` + spread component props. `loader`/`load` must be stable (hoist the
 * arrow to module scope). A failed chunk shows an inline retry that remounts
 * only this subtree, so the user's document is never cleared.
 */
export function LazyModule({
  loader,
  load,
  fallback = null,
  componentProps = undefined,
  onError = undefined,
  errorText = undefined,
  retryText = undefined,
  ...componentRest
}) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const loadModule = loader ?? load;
  const resilientLoader = useMemo(() => createResilientLoader(loadModule), [loadModule]);
  const LazyComponent = useMemo(() => lazy(resilientLoader), [resilientLoader, attempt]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const errorFallback = (
    <div
      role="alert"
      data-testid="lazy-module-error"
      className="flex flex-col gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-3 text-xs text-rose-300"
    >
      <p>{errorText ?? t("lazyModule.loadFailed")}</p>
      <div>
        <Button size="md" variant="secondary" onClick={retry}>
          {retryText ?? t("error.retry")}
        </Button>
      </div>
    </div>
  );

  return (
    <LazyModuleBoundary key={attempt} onError={onError} errorFallback={errorFallback}>
      <Suspense fallback={fallback}>
        <LazyComponent {...(componentProps ?? {})} {...componentRest} />
      </Suspense>
    </LazyModuleBoundary>
  );
}

LazyModule.propTypes = {
  loader: PropTypes.func,
  load: PropTypes.func,
  fallback: PropTypes.node,
  componentProps: PropTypes.object,
  onError: PropTypes.func,
  errorText: PropTypes.node,
  retryText: PropTypes.node,
};

export default LazyModule;
