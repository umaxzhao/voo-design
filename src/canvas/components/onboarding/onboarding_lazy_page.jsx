import PropTypes from "prop-types";
import LazyModule from "../lazy_module.jsx";

/**
 * Onboarding overlays load on first open. Keep the loaders at module scope so
 * LazyModule can key its retry boundary to a stable dynamic import.
 */
export const ONBOARDING_LAZY_PAGES = {
  "first-run": () => import("../first_run_onboarding.jsx"),
  guide: () => import("./OnboardingGuide.jsx"),
};

export const ONBOARDING_LAZY_PAGE_IDS = Object.keys(ONBOARDING_LAZY_PAGES);

/** The chunk for an overlay, or null while the overlay is closed. */
export function onboardingLazyLoader(open, pageId) {
  if (!open) return null;
  return ONBOARDING_LAZY_PAGES[pageId] ?? null;
}

/** Mount an onboarding chunk only while its overlay is open. */
export default function OnboardingLazyPage({
  open = false,
  pageId,
  componentProps = undefined,
}) {
  const loader = onboardingLazyLoader(open, pageId);
  if (!loader) return null;
  return (
    <LazyModule
      loader={loader}
      fallback={null}
      componentProps={componentProps}
    />
  );
}

OnboardingLazyPage.propTypes = {
  open: PropTypes.bool,
  pageId: PropTypes.string,
  componentProps: PropTypes.object,
};
