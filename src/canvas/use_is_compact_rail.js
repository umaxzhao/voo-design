import { useEffect, useState } from "react";

/**
 * The in-between layout band: below desktop (1024px) but above the phone
 * layout (640px). Both side panels collapse to slim rounded bars at the stage
 * edges and expand on hover, so the artboard keeps its width.
 */

export const COMPACT_RAIL_QUERY =
  "(min-width: 641px) and (max-width: 1023px)";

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
