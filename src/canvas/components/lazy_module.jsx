import PropTypes from "prop-types";
import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useMemo,
  useState,
} from "react";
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

/**
 * One cached load per attempt. A rejected attempt stays rejected (React.lazy
 * never retries), so the retry button moves to a new attempt instead of
 * clearing the user's document.
 */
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
 * `loader` must be stable (hoist `() => import("./x.jsx")` to module scope).
 * A failed chunk load shows an inline error with a retry button that remounts
 * only this subtree, so the user's document is never cleared.
 */
export function LazyModule({
  loader,
  fallback = null,
  componentProps = undefined,
  onError = undefined,
}) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const resilientLoader = useMemo(() => createResilientLoader(loader), [loader]);
  const LazyComponent = useMemo(
    () => lazy(resilientLoader),
    [resilientLoader, attempt],
  );
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const errorFallback = (
    <div
      role="alert"
      data-testid="lazy-module-error"
      className="flex flex-col gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-3 text-xs text-rose-300"
    >
      <p>{t("lazyModule.loadFailed")}</p>
      <div>
        <Button size="md" variant="secondary" onClick={retry}>
          {t("error.retry")}
        </Button>
      </div>
    </div>
  );

  return (
    <LazyModuleBoundary
      key={attempt}
      onError={onError}
      errorFallback={errorFallback}
    >
      <Suspense fallback={fallback}>
        <LazyComponent {...(componentProps ?? {})} />
      </Suspense>
    </LazyModuleBoundary>
  );
}

LazyModule.propTypes = {
  loader: PropTypes.func.isRequired,
  fallback: PropTypes.node,
  componentProps: PropTypes.object,
  onError: PropTypes.func,
};

export default LazyModule;
