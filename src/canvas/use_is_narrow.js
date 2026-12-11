import { useEffect, useState } from "react";
import { MOBILE_LAYOUT_QUERY } from "../shared/viewport_breakpoints.js";

const NARROW_VIEWPORT_QUERY = MOBILE_LAYOUT_QUERY;

export function subscribeToNarrowViewport(onChange, media = window.matchMedia(NARROW_VIEWPORT_QUERY)) {
  const update = (event) => onChange(event.matches);
  onChange(media.matches);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

export default function useIsNarrow() {
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== "undefined" && window.matchMedia(NARROW_VIEWPORT_QUERY).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(NARROW_VIEWPORT_QUERY);
    return subscribeToNarrowViewport(setIsNarrow, media);
  }, []);

  return isNarrow;
}
