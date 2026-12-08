import { useCallback, useState } from "react";

/**
 * Screen-reader state for a panel that expands from a grabber pill.
 *
 * The expansion itself is CSS (`:hover` / `:focus-within`); this hook mirrors
 * it into `aria-expanded` and points `aria-controls` at the panel's content so
 * a reader announces whether the panel is open. Pointer and focus handlers
 * keep the two in step.
 */
export function useRailA11y(contentId) {
  const [expanded, setExpanded] = useState(false);
  const onMouseEnter = useCallback(() => setExpanded(true), []);
  const onMouseLeave = useCallback(() => setExpanded(false), []);
  const onFocus = useCallback(() => setExpanded(true), []);
  const onBlur = useCallback((event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
  }, []);
  return {
    expanded,
    railProps: {
      "aria-expanded": expanded,
      "aria-controls": contentId,
      onMouseEnter,
      onMouseLeave,
      onFocus,
      onBlur,
    },
  };
}
