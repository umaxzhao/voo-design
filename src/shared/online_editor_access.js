// The hosted editor has a desktop-only entry. Native and extension entry points
// keep their own rules, and a narrow window with a mouse still works.
export function needsDesktopBrowser(browser) {
  const location = browser?.location;
  if (!location || !/^https?:$/.test(location.protocol) ||
      !/^\/editor(?:\/|$)/.test(location.pathname)) return false;
  if (browser.__TAURI_INTERNALS__ || browser.electronAPI?.isElectron) return false;

  const { userAgent = "", platform, maxTouchPoints = 0, userAgentData } = browser.navigator ?? {};
  if (userAgentData?.mobile || userAgentData?.formFactors?.includes("Tablet") ||
      /Android|iPad|iPhone|iPod|Mobile|Tablet|Silk/i.test(userAgent)) return true;

  // iPadOS Safari can report the same platform and user agent as a Mac.
  if ((platform === "MacIntel" || /Macintosh/i.test(userAgent)) && maxTouchPoints > 1) return true;

  return maxTouchPoints > 0 &&
    browser.matchMedia?.("(pointer: coarse) and (hover: none)")?.matches === true;
}
