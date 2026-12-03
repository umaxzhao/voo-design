import { useState, useEffect, useCallback } from "react";

function isNarrowScreen() {
  if (typeof window === "undefined") return false;
  return window.innerWidth <= 768;
}

export function useWelcomeSidebarState() {
  const [isNarrow, setIsNarrow] = useState(isNarrowScreen);
  const [expanded, setExpanded] = useState(() => !isNarrowScreen());

  useEffect(() => {
    const handleResize = () => {
      const narrow = isNarrowScreen();
      setIsNarrow(narrow);
      // Desktop keeps the sidebar open; narrow screens default to collapsed overlay.
      setExpanded(!narrow);
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const toggle = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  const close = useCallback(() => {
    setExpanded(false);
  }, []);

  return {
    expanded,
    isNarrow,
    toggle,
    close,
  };
}
