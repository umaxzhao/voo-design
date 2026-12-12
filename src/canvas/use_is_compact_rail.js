import { useEffect, useState } from "react";
import { MOBILE_LAYOUT_MAX_WIDTH } from "../shared/viewport_breakpoints.js";

/**
 * The in-between layout band: below desktop (1024px) but above the phone
 * layout (<= MOBILE_LAYOUT_MAX_WIDTH). Both side panels collapse to slim
 * rounded bars at the stage edges and expand on hover, so the artboard keeps
 * its width. The band must stay strictly above the phone cutoff: the image
 * editor applies the phone drawer and the rail classes together, and the rail
 * CSS would otherwise shrink the drawer into a 12px grabber pill.
 */

export const COMPACT_RAIL_QUERY =
  `(min-width: ${MOBILE_LAYOUT_MAX_WIDTH + 1}px) and (max-width: 1023px)`;

export function subscribeToCompactRail(onChange, media = window.matchMedia(COMPACT_RAIL_QUERY)) {
  const update = (event) => onChange(event.matches);
  onChange(media.matches);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

export default function useIsCompactRail() {
  const [isCompactRail, setIsCompactRail] = useState(() =>
    typeof window !== "undefined" && window.matchMedia(COMPACT_RAIL_QUERY).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(COMPACT_RAIL_QUERY);
    return subscribeToCompactRail(setIsCompactRail, media);
  }, []);

  return isCompactRail;
}
